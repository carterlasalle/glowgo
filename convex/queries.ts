import { v } from "convex/values";
import { query } from "./_generated/server";
import { Doc, Id } from "./_generated/dataModel";
import { haversineKm, now, hourMs } from "./helpers";
import { openWindows, providerLocalDay, slotsFor, ExistingBooking } from "./availability";

// ─── search providers near a location ───

export const searchProviders = query({
  args: {
    lat: v.number(),
    lng: v.number(),
    radiusKm: v.optional(v.number()),
    minRating: v.optional(v.number()),
    maxPriceCents: v.optional(v.number()),
    service: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const radius = args.radiusKm ?? 25;
    const providers = await ctx.db
      .query("providerProfiles")
      .withIndex("by_status", (q) => q.eq("status", "approved"))
      .collect();
    const out = [];
    for (const pp of providers) {
      const dist = haversineKm(args.lat, args.lng, pp.baseLat, pp.baseLng);
      if (dist > radius) continue;
      if (args.minRating && pp.avgRating < args.minRating) continue;
      const services = await ctx.db
        .query("services")
        .withIndex("by_provider", (q) => q.eq("providerId", pp._id))
        .filter((q) => q.eq(q.field("active"), true))
        .collect();
      if (services.length === 0) continue;
      if (args.service) {
        const term = args.service.toLowerCase();
        if (!services.some((s) => s.name.toLowerCase().includes(term) || s.description.toLowerCase().includes(term))) continue;
      }
      if (args.maxPriceCents) {
        const minPrice = Math.min(...services.map((s) => s.priceCents));
        if (minPrice > args.maxPriceCents) continue;
      }
      const user = await ctx.db.get(pp.userId);
      const next = await nextSlotFor(ctx, pp, services[0].durationMinutes);
      out.push({
        providerId: pp._id,
        userId: pp.userId,
        businessName: pp.businessName,
        tagline: pp.tagline,
        photoUrl: pp.photoUrl,
        avgRating: pp.avgRating,
        ratingCount: pp.ratingCount,
        bookingCount: pp.bookingCount,
        lat: pp.baseLat,
        lng: pp.baseLng,
        distanceKm: dist,
        priceFrom: Math.min(...services.map((s) => s.priceCents)),
        verified: !!pp.verifiedAt,
        nextSlot: next,
      });
    }
    out.sort((a, b) => a.distanceKm - b.distanceKm);
    return out;
  },
});

async function nextSlotFor(ctx: any, pp: Doc<"providerProfiles">, durationMin: number): Promise<number | null> {
  const rules = await ctx.db
    .query("availabilityRules")
    .withIndex("by_provider", (q) => q.eq("providerId", pp._id))
    .filter((q) => q.eq(q.field("active"), true))
    .collect();
  const overrides = await ctx.db
    .query("availOverrides")
    .withIndex("by_provider", (q) => q.eq("providerId", pp._id))
    .collect();
  const existing = await ctx.db
    .query("bookings")
    .withIndex("by_provider_time", (q) => q.eq("providerId", pp.userId))
    .filter((q) =>
      q.or(
        q.eq(q.field("status"), "requested"),
        q.eq(q.field("status"), "confirmed"),
        q.eq(q.field("status"), "in_progress"),
      ),
    )
    .collect();
  const existingMin = existing.map((b) => ({ start: b.scheduledStart, end: b.scheduledEnd, lat: b.lat, lng: b.lng }));
  const tz = pp.providerTz || "America/New_York";
  for (let d = 0; d < 14; d++) {
    const day = providerLocalDay(tz, now() + d * 24 * 3600_000);
    const wins = openWindows(rules, overrides, tz, day);
    const slots = slotsFor(wins, durationMin, pp.bufferMinutes, 2 * 60, existingMin, pp.baseLat, pp.baseLng, pp.travelSpeedKmh, now());
    if (slots.length > 0) return slots[0];
  }
  return null;
}

// ─── availability slots for a provider on a date ───

export const providerSlots = query({
  args: {
    providerUserId: v.id("users"),
    date: v.string(), // YYYY-MM-DD (client tz)
    durationMin: v.number(),
  },
  handler: async (ctx, args) => {
    const pp = await ctx.db
      .query("providerProfiles")
      .withIndex("by_user", (q) => q.eq("userId", args.providerUserId))
      .first();
    if (!pp) return [];
    const rules = await ctx.db
      .query("availabilityRules")
      .withIndex("by_provider", (q) => q.eq("providerId", pp._id))
      .filter((q) => q.eq(q.field("active"), true))
      .collect();
    const overrides = await ctx.db
      .query("availOverrides")
      .withIndex("by_provider", (q) => q.eq("providerId", pp._id))
      .collect();
    const existing = await ctx.db
      .query("bookings")
      .withIndex("by_provider_time", (q) => q.eq("providerId", args.providerUserId))
      .filter((q) =>
        q.or(
          q.eq(q.field("status"), "requested"),
          q.eq(q.field("status"), "confirmed"),
          q.eq(q.field("status"), "in_progress"),
        ),
      )
      .collect();
    const existingMin = existing.map((b) => ({ start: b.scheduledStart, end: b.scheduledEnd, lat: b.lat, lng: b.lng }));
    const tz = pp.providerTz || "America/New_York";
    // date is client-local; interpret in provider tz as best effort for the day
    const [y, m, d] = args.date.split("-").map(Number);
    const dayLocal = new Date(Date.UTC(y, m - 1, d));
    const wins = openWindows(rules, overrides, tz, dayLocal);
    return slotsFor(wins, args.durationMin, pp.bufferMinutes, 2 * 60, existingMin, pp.baseLat, pp.baseLng, pp.travelSpeedKmh, now());
  },
});

// ─── provider public detail ───

export const providerDetail = query({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const pp = await ctx.db
      .query("providerProfiles")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .first();
    if (!pp || pp.status !== "approved") return null;
    const services = await ctx.db
      .query("services")
      .withIndex("by_provider", (q) => q.eq("providerId", pp._id))
      .filter((q) => q.eq(q.field("active"), true))
      .collect();
    const addons = await ctx.db
      .query("addons")
      .withIndex("by_provider", (q) => q.eq("providerId", pp._id))
      .filter((q) => q.eq(q.field("active"), true))
      .collect();
    const reviews = await ctx.db
      .query("reviews")
      .withIndex("by_provider", (q) => q.eq("providerId", args.userId).eq("status", "visible"))
      .order("desc")
      .take(20);
    return { profile: pp, services, addons, reviews };
  },
});

// ─── bookings (scoped) ───

export const myBookings = query({
  args: { asProvider: v.boolean() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const user = await ctx.db
      .query("users")
      .filter((q) => q.eq(q.field("email"), identity.email))
      .first();
    if (!user) return [];
    const bs = args.asProvider
      ? await ctx.db.query("bookings").withIndex("by_provider_time", (q) => q.eq("providerId", user._id)).order("desc").take(200)
      : await ctx.db.query("bookings").withIndex("by_client", (q) => q.eq("clientId", user._id)).order("desc").take(100);
    return Promise.all(
      bs.map(async (b) => {
        const svc = await ctx.db.get(b.serviceId);
        const other = await ctx.db.get(args.asProvider ? b.clientId : b.providerId);
        const pp = args.asProvider
          ? null
          : await ctx.db.query("providerProfiles").withIndex("by_user", (q) => q.eq("userId", b.providerId)).first();
        return { ...b, serviceName: svc?.name ?? "", otherName: other?.name ?? "", businessName: pp?.businessName ?? "" };
      }),
    );
  },
});

export const bookingDetail = query({
  args: { bookingId: v.id("bookings") },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const user = await ctx.db
      .query("users")
      .filter((q) => q.eq(q.field("email"), identity.email))
      .first();
    const b = await ctx.db.get(args.bookingId);
    if (!b) return null;
    if (user.role !== "admin" && b.clientId !== user._id && b.providerId !== user._id) throw new Error("Forbidden");
    const svc = await ctx.db.get(b.serviceId);
    const client = await ctx.db.get(b.clientId);
    const provider = await ctx.db.get(b.providerId);
    const pp = await ctx.db
      .query("providerProfiles")
      .withIndex("by_user", (q) => q.eq("userId", b.providerId))
      .first();
    const messages = await ctx.db.query("messages").withIndex("by_booking", (q) => q.eq("bookingId", args.bookingId)).order("asc").collect();
    const review = await ctx.db
      .query("reviews")
      .withIndex("by_booking", (q) => q.eq("bookingId", args.bookingId))
      .first();
    const addons = [];
    for (const id of b.addonIds) {
      const a = await ctx.db.get(id);
      if (a) addons.push(a);
    }
    return {
      booking: b,
      service: svc,
      clientName: client?.name ?? "",
      providerName: provider?.name ?? "",
      businessName: pp?.businessName ?? "",
      providerPhoto: pp?.photoUrl ?? "",
      prepGuide: svc?.prepGuide ?? "",
      messages,
      review,
      addons,
    };
  },
});

// ─── notifications ───

export const myNotifications = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return [];
    const user = await ctx.db
      .query("users")
      .filter((q) => q.eq(q.field("email"), identity.email))
      .first();
    if (!user) return [];
    return ctx.db
      .query("notifications")
      .withIndex("by_user_read", (q) => q.eq("userId", user._id))
      .order("desc")
      .take(50);
  },
});

export const unreadCount = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return 0;
    const user = await ctx.db
      .query("users")
      .filter((q) => q.eq(q.field("email"), identity.email))
      .first();
    if (!user) return 0;
    return ctx.db
      .query("notifications")
      .withIndex("by_user_read", (q) => q.eq("userId", user._id))
      .filter((q) => q.eq(q.field("readAt"), undefined))
      .count();
  },
});

// ─── provider dashboard data ───

export const providerHome = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const user = await ctx.db
      .query("users")
      .filter((q) => q.eq(q.field("email"), identity.email))
      .first();
    const pp = await ctx.db.query("providerProfiles").withIndex("by_user", (q) => q.eq("userId", user._id)).first();
    const bookings = await ctx.db
      .query("bookings")
      .withIndex("by_provider_time", (q) => q.eq("providerId", user._id))
      .filter((q) => q.eq(q.field("status"), "confirmed"))
      .order("asc")
      .take(50);
    const dayStart = new Date();
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = dayStart.getTime() + 24 * 3600_000;
    const today = bookings.filter((b) => b.scheduledStart >= dayStart.getTime() && b.scheduledStart < dayEnd);
    return { profile: pp, today, upcoming: bookings.filter((b) => b.scheduledStart >= dayEnd) };
  },
});

// ─── provider earnings ───

export const providerEarnings = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const user = await ctx.db
      .query("users")
      .filter((q) => q.eq(q.field("email"), identity.email))
      .first();
    const wallet = await ctx.db.query("providerWallets").withIndex("by_provider", (q) => q.eq("providerId", user._id)).first();
    const ledger = await ctx.db
      .query("ledgerEntries")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .order("desc")
      .take(50);
    const payouts = await ctx.db
      .query("payouts")
      .withIndex("by_provider", (q) => q.eq("providerId", user._id))
      .order("desc")
      .take(20);
    return { wallet: wallet ?? { balanceCents: 0, heldCents: 0 }, ledger, payouts };
  },
});
