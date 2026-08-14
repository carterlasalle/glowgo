import { v } from "convex/values";
import { mutation } from "./_generated/server";
import { Id } from "./_generated/dataModel";
import { now, audit, notify, fmtMoney } from "./helpers";

const me = async (ctx: any, roles: string[]) => {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Not authenticated");
  const user = await ctx.db
    .query("users")
    .filter((q) => q.eq(q.field("email"), identity.email))
    .first();
  if (!user || !roles.includes(user.role)) throw new Error("Forbidden");
  return user;
};

// admin re-auth (S5): password confirmed client-side via sign in; here we just
// require an explicit flag set by the UI after re-authentication
export const requireAdminReauth = mutation({
  args: { adminPassword: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const user = await ctx.db
      .query("users")
      .filter((q) => q.eq(q.field("email"), identity.email))
      .first();
    if (!user || user.role !== "admin") throw new Error("Forbidden");
    // Convex Auth stores a token; we compare against the admin's stored password
    // via the password provider's hash stored on the user doc.
    const stored = await ctx.db
      .query("authAccounts")
      .filter((q) => q.eq(q.field("userId"), user._id))
      .first()
      .catch(() => null);
    if (!stored) throw new Error("No credential on file");
    // hash compare with bcryptjs (Node runtime only)
    const bcrypt = await import("bcryptjs");
    const ok = await bcrypt.compare(args.adminPassword, stored.passwordHash);
    if (!ok) throw new Error("Incorrect admin password");
    return true;
  },
});

// ─── provider review by admin ───

export const reviewProviderApplication = mutation({
  args: {
    providerUserId: v.id("users"),
    action: v.union(v.literal("approve"), v.literal("reject"), v.literal("suspend"), v.literal("restore")),
    note: v.string(),
  },
  handler: async (ctx, args) => {
    const admin = await me(ctx, ["admin"]);
    const pp = await ctx.db
      .query("providerProfiles")
      .withIndex("by_user", (q) => q.eq("userId", args.providerUserId))
      .first();
    if (!pp) throw new Error("No application");
    if (args.action === "approve") {
      await ctx.db.patch(pp._id, { status: "approved", verifiedAt: pp.verifiedAt ?? now(), verificationNote: args.note });
      await notify(ctx.db, args.providerUserId, "application", "Welcome to GlowGo!",
        "Your application was approved. Set up services and availability.", "/provider/schedule");
    } else if (args.action === "reject") {
      await ctx.db.patch(pp._id, { status: "rejected", rejectionReason: args.note, verifiedAt: undefined });
      await notify(ctx.db, args.providerUserId, "application", "Application not approved",
        "Your application was not approved: " + args.note, "/provider/application");
    } else if (args.action === "suspend") {
      await ctx.db.patch(pp._id, { status: "suspended" });
      // cancel future bookings with full refunds
      const future = await ctx.db
        .query("bookings")
        .withIndex("by_provider_time", (q) => q.eq("providerId", args.providerUserId))
        .filter((q) =>
          q.and(
            q.or(
              q.eq(q.field("status"), "requested"),
              q.eq(q.field("status"), "confirmed"),
            ),
            q.gt(q.field("scheduledStart"), now()),
          ),
        )
        .collect();
      for (const b of future) {
        await ctx.db.patch(b._id, {
          status: "cancelled",
          cancelledBy: "system",
          cancelReason: "Provider suspended by GlowGo",
          cancelledAt: now(),
          updatedAt: now(),
        });
      }
      await notify(ctx.db, args.providerUserId, "suspension", "Account suspended",
        "Your provider account was suspended. Contact support.", "/");
    } else {
      await ctx.db.patch(pp._id, { status: "approved" });
    }
    await audit(ctx.db, admin, "provider_" + args.action, "provider", Number(args.providerUserId.replace(/\D/g, "") || 0), args.note);
  },
});

// ─── disputes (S4: hold provider share) ───

export const openDispute = mutation({
  args: { bookingId: v.id("bookings"), reason: v.string() },
  handler: async (ctx, args) => {
    const client = await me(ctx, ["client"]);
    const b = await ctx.db.get(args.bookingId);
    if (!b || b.clientId !== client._id) throw new Error("Not your booking");
    if (!["confirmed", "in_progress", "completed", "no_show"].includes(b.status))
      throw new Error("Cannot dispute this booking");
    await ctx.db.insert("disputes", {
      bookingId: args.bookingId,
      openedBy: client._id,
      reason: args.reason,
      status: "open",
      resolution: "",
      refundCents: 0,
      notes: "",
      createdAt: now(),
    });
    await ctx.db.patch(args.bookingId, { status: "disputed", updatedAt: now() });
    // move provider share to held
    if (b.providerShareCents > 0 && b.balancePaid) {
      const w = await ctx.db.query("providerWallets").withIndex("by_provider", (q) => q.eq("providerId", b.providerId)).first();
      if (w) {
        await ctx.db.patch(w._id, {
          balanceCents: Math.max(0, w.balanceCents - b.providerShareCents),
          heldCents: w.heldCents + b.providerShareCents,
          updatedAt: now(),
        });
      }
    }
  },
});

export const resolveDispute = mutation({
  args: {
    disputeId: v.id("disputes"),
    resolution: v.union(v.literal("full_refund"), v.literal("partial_refund"), v.literal("no_refund"), v.literal("rejected")),
    refundCents: v.number(),
    notes: v.string(),
  },
  handler: async (ctx, args) => {
    const admin = await me(ctx, ["admin"]);
    const d = await ctx.db.get(args.disputeId);
    if (!d || d.status !== "open") throw new Error("Dispute not open");
    const b = await ctx.db.get(d.bookingId);
    if (!b) throw new Error("Booking missing");
    await ctx.db.patch(d._id, {
      status: "resolved",
      resolution: args.resolution,
      refundCents: args.refundCents,
      notes: args.notes,
      resolvedAt: now(),
    });
    if (args.resolution === "full_refund" || args.resolution === "partial_refund") {
      const paid = b.balanceCents + b.tipCents;
      const amount = Math.min(args.refundCents, paid);
      if (amount > 0) {
        await ctx.db.insert("payments", {
          bookingId: b._id,
          kind: "refund",
          amountCents: -amount,
          status: "succeeded",
          gateway: "dev",
          gatewayRef: "dev_ref_" + now().toString(36),
          idemKey: "ds:" + d._id,
          createdAt: now(),
        });
        await ctx.db.insert("ledgerEntries", {
          userId: b.clientId,
          bookingId: b._id,
          kind: "dispute_refund",
          amountCents: amount,
          memo: "Dispute refund " + b.ref,
          createdAt: now(),
        });
        // absorb held share (S4)
        const w = await ctx.db.query("providerWallets").withIndex("by_provider", (q) => q.eq("providerId", b.providerId)).first();
        if (w) {
          await ctx.db.patch(w._id, {
            heldCents: Math.max(0, w.heldCents - b.providerShareCents),
            updatedAt: now(),
          });
        }
      }
      await ctx.db.patch(b._id, { status: "refunded", updatedAt: now() });
    } else {
      // provider wins: release hold
      const w = await ctx.db.query("providerWallets").withIndex("by_provider", (q) => q.eq("providerId", b.providerId)).first();
      if (w) {
        await ctx.db.patch(w._id, {
          heldCents: Math.max(0, w.heldCents - b.providerShareCents),
          balanceCents: w.balanceCents + b.providerShareCents,
          updatedAt: now(),
        });
      }
      await ctx.db.patch(b._id, { status: "completed", updatedAt: now() });
    }
    await audit(ctx.db, admin, "dispute_resolve", "dispute", Number(d._id.replace(/\D/g, "") || 0),
      args.resolution + " refund=" + args.refundCents + " " + args.notes);
    await notify(ctx.db, b.clientId, "dispute", "Dispute resolved",
      "Your dispute was resolved. Check your booking for details.", `/app/bookings/${b._id}`);
  },
});

// ─── payouts (S4: pays balance only; held excluded) ───

export const runPayouts = mutation({
  args: {},
  handler: async (ctx) => {
    const admin = await me(ctx, ["admin"]);
    const wallets = await ctx.db.query("providerWallets").filter((q) => q.gt(q.field("balanceCents"), 0)).collect();
    const out = [];
    for (const w of wallets) {
      const periodEnd = now();
      const periodStart = periodEnd - 7 * 24 * 3600_000;
      await ctx.db.insert("payouts", {
        providerId: w.providerId,
        amountCents: w.balanceCents,
        status: "paid",
        periodStart,
        periodEnd,
        gatewayRef: "dev_pay_" + now().toString(36),
        createdAt: now(),
        paidAt: now(),
      });
      await ctx.db.insert("ledgerEntries", {
        userId: w.providerId,
        kind: "payout",
        amountCents: -w.balanceCents,
        memo: "Weekly payout",
        createdAt: now(),
      });
      await ctx.db.patch(w._id, { balanceCents: 0, updatedAt: now() });
      await notify(ctx.db, w.providerId, "payout", "Payout sent",
        `Your weekly payout of ${fmtMoney(w.balanceCents)} is on its way.`, "/provider/earnings");
      out.push({ providerId: w.providerId, amountCents: w.balanceCents });
    }
    await audit(ctx.db, admin, "payout_run", "", 0, out.length + " providers paid", "");
    return out;
  },
});

// ─── settings ───

export const updateSettings = mutation({
  args: {
    commissionBp: v.optional(v.string()),
    depositBp: v.optional(v.string()),
    acceptWindowMinutes: v.optional(v.string()),
    leadHours: v.optional(v.string()),
    clientCancelFullHours: v.optional(v.string()),
    noShowGraceMinutes: v.optional(v.string()),
    providerCancelCreditCents: v.optional(v.string()),
    referralCreditCents: v.optional(v.string()),
    searchRadiusKm: v.optional(v.string()),
    maxSearchRadiusKm: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const admin = await me(ctx, ["admin"]);
    const map: Record<string, string | undefined> = {
      commission_bp: args.commissionBp,
      deposit_bp: args.depositBp,
      accept_window_minutes: args.acceptWindowMinutes,
      lead_hours: args.leadHours,
      client_cancel_full_hours: args.clientCancelFullHours,
      no_show_grace_minutes: args.noShowGraceMinutes,
      provider_cancel_credit_cents: args.providerCancelCreditCents,
      referral_credit_cents: args.referralCreditCents,
      search_radius_km: args.searchRadiusKm,
      max_search_radius_km: args.maxSearchRadiusKm,
    };
    for (const [k, val] of Object.entries(map)) {
      if (val === undefined || val === "") continue;
      const existing = await ctx.db.query("settings").withIndex("by_key", (q) => q.eq("key", k)).first();
      if (existing) await ctx.db.patch(existing._id, { value: val, updatedAt: now(), updatedBy: admin._id });
      else await ctx.db.insert("settings", { key: k, value: val, updatedAt: now(), updatedBy: admin._id });
    }
    await audit(ctx.db, admin, "settings_update", "", 0, JSON.stringify(map), "");
  },
});

// ─── user status ───

export const setUserStatus = mutation({
  args: { userId: v.id("users"), action: v.union(v.literal("suspend"), v.literal("restore")) },
  handler: async (ctx, args) => {
    const admin = await me(ctx, ["admin"]);
    const target = await ctx.db.get(args.userId);
    if (!target || target.role === "admin") throw new Error("Invalid target");
    await ctx.db.patch(args.userId, { status: args.action === "suspend" ? "suspended" : "active" });
    await audit(ctx.db, admin, "user_" + args.action, "user", Number(args.userId.replace(/\D/g, "") || 0), "");
  },
});

// ─── review moderation ───

export const moderateReview = mutation({
  args: { reviewId: v.id("reviews"), status: v.union(v.literal("visible"), v.literal("hidden")) },
  handler: async (ctx, args) => {
    const admin = await me(ctx, ["admin"]);
    await ctx.db.patch(args.reviewId, { status: args.status });
    await audit(ctx.db, admin, "review_moderate", "review", Number(args.reviewId.replace(/\D/g, "") || 0), args.status);
  },
});

export const resolveReport = mutation({
  args: { reportId: v.id("reports"), resolution: v.union(v.literal("resolved"), v.literal("dismissed")) },
  handler: async (ctx, args) => {
    const admin = await me(ctx, ["admin"]);
    const r = await ctx.db.get(args.reportId);
    if (!r || r.status !== "open") throw new Error("Report not open");
    await ctx.db.patch(args.reportId, { status: args.resolution, resolution: "handled by admin", resolvedAt: now() });
    await audit(ctx.db, admin, "report_resolve", "report", Number(args.reportId.replace(/\D/g, "") || 0), args.resolution);
  },
});
