import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { Doc, Id } from "./_generated/dataModel";
import {
  now,
  processingFee,
  computeBooking,
  clientCancelRefund,
  newConfirmCode,
  audit,
  notify,
  getSetting,
  fmtMoney,
} from "./helpers";
import { getProvider } from "./requestBooking";

const getBooking = async (db: any, id: Id<"bookings">) => db.get(id);

// ─── accept / decline ───

export const acceptBooking = mutation({
  args: { bookingId: v.id("bookings") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const provider = await ctx.db
      .query("users")
      .filter((q) => q.eq(q.field("email"), identity.email))
      .first();
    if (!provider || provider.role !== "provider") throw new Error("Providers only");
    const b = await getBooking(ctx.db, args.bookingId);
    if (!b || b.providerId !== provider._id) throw new Error("Not your booking");
    if (b.status !== "requested") throw new Error("Booking is no longer awaiting confirmation");
    if (b.expiresAt && b.expiresAt < now()) throw new Error("This request expired — client was refunded");

    await ctx.db.patch(args.bookingId, { status: "confirmed", expiresAt: undefined, updatedAt: now() });
    await ctx.db.insert("messages", {
      bookingId: args.bookingId,
      senderId: provider._id,
      kind: "system",
      body: "Booking confirmed. See you at the scheduled time.",
      createdAt: now(),
    });
    await notify(ctx.db, b.clientId, "booking_confirmed", "Booking confirmed",
      `${provider.name} confirmed your booking.`, `/app/bookings/${args.bookingId}`);
  },
});

export const declineBooking = mutation({
  args: { bookingId: v.id("bookings") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const provider = await ctx.db
      .query("users")
      .filter((q) => q.eq(q.field("email"), identity.email))
      .first();
    const b = await getBooking(ctx.db, args.bookingId);
    if (!b || b.providerId !== provider._id) throw new Error("Not your booking");
    if (b.status !== "requested") throw new Error("Booking is no longer pending");

    const pp = await getProvider(ctx.db, provider._id);
    if (pp) await ctx.db.patch(pp._id, { declineCount: pp.declineCount + 1 });

    await ctx.db.patch(args.bookingId, {
      status: "cancelled",
      cancelledBy: "provider",
      cancelReason: "Provider declined",
      cancelledAt: now(),
      updatedAt: now(),
    });
    // full deposit refund
    await refund(ctx, args.bookingId, b.depositCents, "decl:" + b.ref);
    await notify(ctx.db, b.clientId, "booking_declined", "Booking declined",
      `${provider.name} declined your request — your deposit was fully refunded.`, "/app/bookings");
  },
});

async function refund(ctx: any, bookingId: Id<"bookings">, amount: number, idemKey: string) {
  if (amount <= 0) return;
  const prior = await ctx.db.query("payments").withIndex("by_idem", (q) => q.eq("idemKey", idemKey)).first();
  if (prior) return; // already refunded (idempotent)
  const dep = await ctx.db
    .query("payments")
    .withIndex("by_booking", (q) => q.eq("bookingId", bookingId))
    .filter((q) => q.and(q.eq(q.field("kind"), "deposit"), q.eq(q.field("status"), "succeeded")))
    .first();
  await ctx.db.insert("payments", {
    bookingId,
    kind: "refund",
    amountCents: -amount,
    status: "succeeded",
    gateway: "dev",
    gatewayRef: dep?.gatewayRef ?? "",
    idemKey,
    createdAt: now(),
  });
  const b = await getBooking(ctx.db, bookingId);
  await ctx.db.insert("ledgerEntries", {
    userId: b.clientId,
    bookingId,
    kind: "refund",
    amountCents: amount,
    memo: "Refund for " + b.ref,
    createdAt: now(),
  });
}

// ─── client cancel (policy refunds) ───

export const clientCancelBooking = mutation({
  args: { bookingId: v.id("bookings"), reason: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const client = await ctx.db
      .query("users")
      .filter((q) => q.eq(q.field("email"), identity.email))
      .first();
    const b = await getBooking(ctx.db, args.bookingId);
    if (!b || b.clientId !== client._id) throw new Error("Not your booking");
    if (b.status !== "requested" && b.status !== "confirmed") throw new Error("Cannot cancel this booking");

    const hoursBefore = (b.scheduledStart - now()) / 3600_000;
    const { clientRefund, providerComp } = clientCancelRefund(b.depositCents, hoursBefore);

    await ctx.db.patch(args.bookingId, {
      status: "cancelled",
      cancelledBy: "client",
      cancelReason: args.reason || "Client cancelled",
      cancelledAt: now(),
      updatedAt: now(),
    });
    const cp = await ctx.db
      .query("clientProfiles")
      .withIndex("by_user", (q) => q.eq("userId", client._id))
      .first();
    if (cp) await ctx.db.patch(cp._id, { cancelCount: cp.cancelCount + 1 });
    if (clientRefund > 0) await refund(ctx, args.bookingId, clientRefund, "cc:" + b.ref);
    if (providerComp > 0) {
      const w = await ctx.db
        .query("providerWallets")
        .withIndex("by_provider", (q) => q.eq("providerId", b.providerId))
        .first();
      if (w) await ctx.db.patch(w._id, { balanceCents: w.balanceCents + providerComp, updatedAt: now() });
      else await ctx.db.insert("providerWallets", { providerId: b.providerId, balanceCents: providerComp, heldCents: 0, updatedAt: now() });
      await ctx.db.insert("ledgerEntries", {
        userId: b.providerId,
        bookingId: args.bookingId,
        kind: "cancel_comp",
        amountCents: providerComp,
        memo: "Late-cancel compensation for " + b.ref,
        createdAt: now(),
      });
    }
  },
});

// ─── service execution: start → confirm code → client confirms (S1) ───

export const startBooking = mutation({
  args: { bookingId: v.id("bookings") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const provider = await ctx.db
      .query("users")
      .filter((q) => q.eq(q.field("email"), identity.email))
      .first();
    const b = await getBooking(ctx.db, args.bookingId);
    if (!b || b.providerId !== provider._id) throw new Error("Not your booking");
    if (b.status !== "confirmed") throw new Error("Booking must be confirmed first");
    await ctx.db.patch(args.bookingId, { status: "in_progress", startedAt: now(), updatedAt: now() });
  },
});

export const issueConfirmCode = mutation({
  args: { bookingId: v.id("bookings") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const provider = await ctx.db
      .query("users")
      .filter((q) => q.eq(q.field("email"), identity.email))
      .first();
    const b = await getBooking(ctx.db, args.bookingId);
    if (!b || b.providerId !== provider._id) throw new Error("Not your booking");
    if (b.status !== "in_progress") throw new Error("Start the service first");
    const code = newConfirmCode();
    await ctx.db.patch(args.bookingId, { confirmCode: code, updatedAt: now() });
    await notify(ctx.db, b.clientId, "confirm_requested", "Service finished — confirm to pay",
      "Enter the code your artist showed you to complete the booking.", `/app/bookings/${args.bookingId}`);
    return code;
  },
});

export const confirmBooking = mutation({
  args: { bookingId: v.id("bookings"), code: v.string(), tipCents: v.number() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const client = await ctx.db
      .query("users")
      .filter((q) => q.eq(q.field("email"), identity.email))
      .first();
    const b = await getBooking(ctx.db, args.bookingId);
    if (!b || b.clientId !== client._id) throw new Error("Not your booking");
    if (b.status !== "in_progress" || !b.confirmCode) throw new Error("No confirmation pending");
    if (args.code !== b.confirmCode) throw new Error("Code doesn't match — ask your artist to read it again");
    if (args.tipCents < 0 || args.tipCents > 100000) throw new Error("Invalid tip");

    const balance = b.balanceCents;
    // balance charge — dev gateway; Stripe path via action in prod
    const balKey = "bal:" + b.ref;
    const prior = await ctx.db.query("payments").withIndex("by_idem", (q) => q.eq("idemKey", balKey)).first();
    if (!prior) {
      await ctx.db.insert("payments", {
        bookingId: args.bookingId,
        kind: "balance",
        amountCents: balance,
        status: "succeeded",
        gateway: "dev",
        gatewayRef: "dev_bal_" + now().toString(36),
        idemKey: balKey,
        createdAt: now(),
      });
      await ctx.db.insert("ledgerEntries", {
        userId: client._id,
        bookingId: args.bookingId,
        kind: "balance",
        amountCents: -balance,
        memo: "Balance for " + b.ref,
        createdAt: now(),
      });
    }
    let tip = 0;
    if (args.tipCents > 0) {
      const tipKey = "tip:" + b.ref;
      const tipPrior = await ctx.db.query("payments").withIndex("by_idem", (q) => q.eq("idemKey", tipKey)).first();
      if (!tipPrior) {
        await ctx.db.insert("payments", {
          bookingId: args.bookingId,
          kind: "tip",
          amountCents: args.tipCents,
          status: "succeeded",
          gateway: "dev",
          gatewayRef: "dev_tip_" + now().toString(36),
          idemKey: tipKey,
          createdAt: now(),
        });
        await ctx.db.insert("ledgerEntries", {
          userId: client._id,
          bookingId: args.bookingId,
          kind: "tip",
          amountCents: -args.tipCents,
          memo: "Tip for " + b.ref,
          createdAt: now(),
        });
        tip = args.tipCents;
      }
    }

    // tip processing absorbed by GlowGo (M8)
    const totalProc = b.processingCents + processingFee(balance);
    let share = b.totalCents - b.commissionCents - totalProc + tip;
    if (share < 0) share = 0;

    await ctx.db.patch(args.bookingId, {
      status: "completed",
      completedAt: now(),
      tipCents: tip,
      processingCents: totalProc,
      providerShareCents: share,
      balancePaid: true,
      confirmCode: "",
      updatedAt: now(),
    });

    const w = await ctx.db
      .query("providerWallets")
      .withIndex("by_provider", (q) => q.eq("providerId", b.providerId))
      .first();
    if (w) await ctx.db.patch(w._id, { balanceCents: w.balanceCents + share, updatedAt: now() });
    else await ctx.db.insert("providerWallets", { providerId: b.providerId, balanceCents: share, heldCents: 0, updatedAt: now() });
    await ctx.db.insert("ledgerEntries", {
      userId: b.providerId,
      bookingId: args.bookingId,
      kind: "earning",
      amountCents: share,
      memo: "Earnings for " + b.ref,
      createdAt: now(),
    });

    // glowpoints: 1pt/$1 charged; 100pt = $5 credit
    const pts = Math.floor((balance + tip) / 100);
    if (pts > 0) {
      const credit = pts * 5;
      const cp = await ctx.db
        .query("clientProfiles")
        .withIndex("by_user", (q) => q.eq("userId", client._id))
        .first();
      if (cp) {
        await ctx.db.patch(cp._id, { creditCents: cp.creditCents + credit });
        await ctx.db.insert("ledgerEntries", {
          userId: client._id,
          bookingId: args.bookingId,
          kind: "glowpoints",
          amountCents: credit,
          memo: "GlowPoints earned " + b.ref,
          createdAt: now(),
        });
      }
    }
    await notify(ctx.db, client._id, "booking_completed", "Service complete",
      "Enjoy your glow! Balance charged.", `/app/bookings/${args.bookingId}`);
    await notify(ctx.db, b.providerId, "booking_completed", "Booking completed",
      `Client confirmed. ${fmtMoney(share)} added to your balance.`, "/provider/earnings");
    await rewardReferralIfFirst(ctx, client._id);
  },
});

async function rewardReferralIfFirst(ctx: any, clientId: Id<"users">) {
  const refs = await ctx.db
    .query("referrals")
    .withIndex("by_referred", (q) => q.eq("referredUserId", clientId))
    .filter((q) => q.eq(q.field("status"), "pending"))
    .collect();
  if (refs.length === 0) return;
  const done = await ctx.db
    .query("bookings")
    .withIndex("by_client", (q) => q.eq("clientId", clientId))
    .filter((q) =>
      q.or(
        q.eq(q.field("status"), "completed"),
        q.eq(q.field("status"), "reviewed"),
        q.eq(q.field("status"), "no_show"),
      ),
    )
    .collect();
  if (done.length > 1) return;
  const credit = await getSetting(ctx.db, "referral_credit_cents", 1000);
  for (const r of refs) {
    await ctx.db.patch(r._id, { status: "rewarded", rewardedAt: now() });
    for (const uid of [r.referrerId, clientId]) {
      const cp = await ctx.db.query("clientProfiles").withIndex("by_user", (q) => q.eq("userId", uid)).first();
      if (cp) {
        await ctx.db.patch(cp._id, { creditCents: cp.creditCents + credit });
        await ctx.db.insert("ledgerEntries", { userId: uid, kind: "referral", amountCents: credit, memo: "Referral reward", createdAt: now() });
      }
    }
    await notify(ctx.db, r.referrerId, "referral", "Referral reward", "You earned a $10 credit — your friend's first tan is done!", "/app/profile");
  }
}

// ─── no-show (S2: requires start + evidence; disputeable) ───

export const markNoShow = mutation({
  args: { bookingId: v.id("bookings"), evidence: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const provider = await ctx.db
      .query("users")
      .filter((q) => q.eq(q.field("email"), identity.email))
      .first();
    const b = await getBooking(ctx.db, args.bookingId);
    if (!b || b.providerId !== provider._id) throw new Error("Not your booking");
    if (b.status !== "in_progress") throw new Error("Start the service first (arrival evidence)");
    if (args.evidence.trim().length < 10)
      throw new Error("Add evidence for the no-show (what happened, photo link) — it protects you in disputes");

    const balance = b.balanceCents;
    const balKey = "bal:" + b.ref + ":ns";
    const prior = await ctx.db.query("payments").withIndex("by_idem", (q) => q.eq("idemKey", balKey)).first();
    if (!prior) {
      await ctx.db.insert("payments", {
        bookingId: args.bookingId,
        kind: "balance",
        amountCents: balance,
        status: "succeeded",
        gateway: "dev",
        gatewayRef: "dev_ns_" + now().toString(36),
        idemKey: balKey,
        createdAt: now(),
      });
    }
    const totalProc = b.processingCents + processingFee(balance);
    let share = b.totalCents - b.commissionCents - totalProc;
    if (share < 0) share = 0;
    await ctx.db.patch(args.bookingId, {
      status: "no_show",
      completedAt: now(),
      processingCents: totalProc,
      providerShareCents: share,
      balancePaid: true,
      cancelReason: "No-show: " + args.evidence.slice(0, 300),
      updatedAt: now(),
    });
    const w = await ctx.db.query("providerWallets").withIndex("by_provider", (q) => q.eq("providerId", b.providerId)).first();
    if (w) await ctx.db.patch(w._id, { balanceCents: w.balanceCents + share, updatedAt: now() });
    else await ctx.db.insert("providerWallets", { providerId: b.providerId, balanceCents: share, heldCents: 0, updatedAt: now() });
    await ctx.db.insert("ledgerEntries", {
      userId: b.providerId,
      bookingId: args.bookingId,
      kind: "earning",
      amountCents: share,
      memo: "No-show earnings for " + b.ref,
      createdAt: now(),
    });
    await notify(ctx.db, b.clientId, "no_show", "Missed appointment",
      "You were marked as a no-show and the balance was charged. Disagree? Open a dispute.", `/app/bookings/${args.bookingId}`);
  },
});

// ─── auto-expire requested bookings (cron) ───

export const expireRequested = mutation({
  args: {},
  handler: async (ctx) => {
    const expired = await ctx.db
      .query("bookings")
      .withIndex("by_status_expiry", (q) => q.eq("status", "requested"))
      .filter((q) => q.lt(q.field("expiresAt"), now()))
      .collect();
    let n = 0;
    for (const b of expired) {
      await ctx.db.patch(b._id, {
        status: "cancelled",
        cancelledBy: "system",
        cancelReason: "Provider did not respond in time",
        cancelledAt: now(),
        updatedAt: now(),
      });
      await refund(ctx, b._id, b.depositCents, "exp:" + b.ref);
      await notify(ctx.db, b.clientId, "booking_expired", "Booking expired",
        "The provider didn't respond in time — your deposit was refunded. Re-request or pick someone else.", "/app/bookings");
      n++;
    }
    return n;
  },
});
