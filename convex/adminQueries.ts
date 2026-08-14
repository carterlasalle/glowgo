import { v } from "convex/values";
import { query } from "./_generated/server";
import { now, fmtMoney } from "./helpers";

const adminOnly = async (ctx: any) => {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity?.email) throw new Error("Not authenticated");
  const user = await ctx.db
    .query("users")
    .filter((q) => q.eq(q.field("email"), identity.email.toLowerCase()))
    .first();
  if (!user || user.role !== "admin") throw new Error("Forbidden");
  return user;
};

export const adminStats = query({
  args: {},
  handler: async (ctx) => {
    await adminOnly(ctx);
    const day = 24 * 3600_000;
    const monthAgo = now() - 30 * day;
    const weekAgo = now() - 7 * day;

    const allBookings = await ctx.db.query("bookings").collect();
    const done = allBookings.filter((b) => ["completed", "reviewed", "no_show"].includes(b.status));
    const gmv30d = done.filter((b) => b.createdAt >= monthAgo).reduce((s, b) => s + b.totalCents, 0);
    const gmvWeek = done.filter((b) => b.createdAt >= weekAgo).reduce((s, b) => s + b.totalCents, 0);
    const gmvToday = done.filter((b) => b.createdAt >= now() - day).reduce((s, b) => s + b.totalCents, 0);
    const commission30d = done.filter((b) => b.createdAt >= monthAgo).reduce((s, b) => s + b.commissionCents, 0);

    const providers = await ctx.db.query("providerProfiles").collect();
    const users = await ctx.db.query("users").collect();
    const disputes = await ctx.db.query("disputes").filter((q) => q.eq(q.field("status"), "open")).collect();
    const reports = await ctx.db.query("reports").filter((q) => q.eq(q.field("status"), "open")).collect();

    // bookings by day, last 14
    const byDay: { day: string; count: number }[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now() - i * day);
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
      byDay.push({ day: key, count: 0 });
    }
    for (const b of allBookings) {
      const d = new Date(b.createdAt);
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
      const hit = byDay.find((x) => x.day === key);
      if (hit) hit.count++;
    }

    return {
      gmv30d,
      gmvWeek,
      gmvToday,
      commission30d,
      bookings30d: allBookings.filter((b) => b.createdAt >= monthAgo).length,
      activeProviders: providers.filter((p) => p.status === "approved").length,
      pendingProviders: providers.filter((p) => p.status === "pending").length,
      clientCount: users.filter((u) => u.role === "client" && u.status === "active").length,
      openDisputes: disputes.length,
      openReports: reports.length,
      conversionApps: providers.length,
      conversionApproved: providers.filter((p) => ["approved", "suspended"].includes(p.status)).length,
      conversionBooked: new Set(allBookings.map((b) => b.providerId)).size,
      byDay,
      gmvLabel: fmtMoney(gmv30d),
      commissionLabel: fmtMoney(commission30d),
    };
  },
});

export const adminProviders = query({
  args: { status: v.string() },
  handler: async (ctx, args) => {
    await adminOnly(ctx);
    const all = await ctx.db.query("providerProfiles").order("desc").take(200);
    const filtered = args.status && args.status !== "all" ? all.filter((p) => p.status === args.status) : all;
    return Promise.all(
      filtered.map(async (p) => {
        const user = await ctx.db.get(p.userId);
        return { ...p, email: user?.email ?? "" };
      }),
    );
  },
});

export const adminUsers = query({
  args: { q: v.string() },
  handler: async (ctx, args) => {
    await adminOnly(ctx);
    const all = await ctx.db.query("users").take(500);
    const term = args.q.toLowerCase();
    return all
      .filter((u) => !term || u.email.toLowerCase().includes(term) || u.name.toLowerCase().includes(term))
      .slice(0, 100);
  },
});

export const adminBookings = query({
  args: { status: v.string() },
  handler: async (ctx, args) => {
    await adminOnly(ctx);
    const all = await ctx.db.query("bookings").order("desc").take(300);
    const bs = args.status && args.status !== "all" ? all.filter((b) => b.status === args.status) : all;
    return Promise.all(
      bs.map(async (b) => {
        const client = await ctx.db.get(b.clientId);
        const provider = await ctx.db.get(b.providerId);
        const svc = await ctx.db.get(b.serviceId);
        return { ...b, clientName: client?.name ?? "", providerName: provider?.name ?? "", serviceName: svc?.name ?? "" };
      }),
    );
  },
});

export const adminDisputes = query({
  args: {},
  handler: async (ctx) => {
    await adminOnly(ctx);
    const ds = await ctx.db.query("disputes").filter((q) => q.eq(q.field("status"), "open")).order("desc").take(100);
    return Promise.all(
      ds.map(async (d) => {
        const b = await ctx.db.get(d.bookingId);
        const client = b ? await ctx.db.get(b.clientId) : null;
        const provider = b ? await ctx.db.get(b.providerId) : null;
        return { ...d, bookingRef: b?.ref ?? "", clientName: client?.name ?? "", providerName: provider?.name ?? "" };
      }),
    );
  },
});

export const adminDisputeDetail = query({
  args: { disputeId: v.id("disputes") },
  handler: async (ctx, args) => {
    await adminOnly(ctx);
    const d = await ctx.db.get(args.disputeId);
    if (!d) return null;
    const b = await ctx.db.get(d.bookingId);
    const client = b ? await ctx.db.get(b.clientId) : null;
    const provider = b ? await ctx.db.get(b.providerId) : null;
    const messages = b
      ? await ctx.db.query("messages").withIndex("by_booking", (q) => q.eq("bookingId", b._id)).order("asc").collect()
      : [];
    return { dispute: d, booking: b, clientName: client?.name ?? "", providerName: provider?.name ?? "", messages };
  },
});

export const adminReports = query({
  args: {},
  handler: async (ctx) => {
    await adminOnly(ctx);
    const rs = await ctx.db.query("reports").filter((q) => q.eq(q.field("status"), "open")).order("desc").take(100);
    return Promise.all(
      rs.map(async (r) => {
        const reporter = await ctx.db.get(r.reporterId);
        return { ...r, reporterName: reporter?.name ?? "" };
      }),
    );
  },
});

export const adminReviews = query({
  args: { status: v.string() },
  handler: async (ctx, args) => {
    await adminOnly(ctx);
    const all = await ctx.db.query("reviews").order("desc").take(200);
    const rs = args.status && args.status !== "all" ? all.filter((r) => r.status === args.status) : all;
    return Promise.all(
      rs.map(async (r) => {
        const client = await ctx.db.get(r.clientId);
        const b = await ctx.db.get(r.bookingId);
        return { ...r, clientName: client?.name ?? "", bookingRef: b?.ref ?? "" };
      }),
    );
  },
});

export const adminPayouts = query({
  args: {},
  handler: async (ctx) => {
    await adminOnly(ctx);
    const payouts = await ctx.db.query("payouts").order("desc").take(200);
    const wallets = await ctx.db.query("providerWallets").filter((q) => q.gt(q.field("balanceCents"), 0)).collect();
    const totalPending = wallets.reduce((s, w) => s + w.balanceCents, 0);
    return { payouts, wallets, totalPending, totalPendingLabel: fmtMoney(totalPending) };
  },
});

export const adminAudit = query({
  args: {},
  handler: async (ctx) => {
    await adminOnly(ctx);
    return ctx.db.query("auditLog").order("desc").take(200);
  },
});

export const adminSettings = query({
  args: {},
  handler: async (ctx) => {
    await adminOnly(ctx);
    const keys = ["commission_bp", "deposit_bp", "accept_window_minutes", "lead_hours", "client_cancel_full_hours",
      "no_show_grace_minutes", "provider_cancel_credit_cents", "referral_credit_cents", "search_radius_km", "max_search_radius_km"];
    const settings = await ctx.db.query("settings").collect();
    const out: Record<string, string> = {};
    for (const k of keys) {
      const s = settings.find((x) => x.key === k);
      out[k] = s?.value ?? "";
    }
    return out;
  },
});
