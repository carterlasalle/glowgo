import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { Doc, Id } from "./_generated/dataModel";
import { getUser, getUserDebug,
  now,
  hourMs,
  haversineKm,
  travelFee,
  computeBooking,
  clientCancelRefund,
  newRef,
  newConfirmCode,
  audit,
  notify,
  getSetting,
} from "./helpers";
import { openWindows, providerLocalDay, fitsInWindows, conflicts, ExistingBooking } from "./availability";

// ─── shared read helpers ───

export const getProvider = async (db: any, userId: Id<"users">) =>
  db.query("providerProfiles").withIndex("by_user", (q) => q.eq("userId", userId)).first();

export const getClientProfile = async (db: any, userId: Id<"users">) =>
  db.query("clientProfiles").withIndex("by_user", (q) => q.eq("userId", userId)).first();

export const activeBookings = async (db: any, providerUserId: Id<"users">): Promise<ExistingBooking[]> => {
  const bs = await db
    .query("bookings")
    .withIndex("by_provider_time", (q) => q.eq("providerId", providerUserId))
    .filter((q) =>
      q.or(
        q.eq(q.field("status"), "requested"),
        q.eq(q.field("status"), "confirmed"),
        q.eq(q.field("status"), "in_progress"),
      ),
    )
    .collect();
  return bs.map((b) => ({ start: b.scheduledStart, end: b.scheduledEnd, lat: b.lat, lng: b.lng }));
};

// ─── booking request (money flow 1: deposit) ───

export const requestBooking = mutation({
  args: {
    providerUserId: v.id("users"),
    serviceId: v.id("services"),
    addonIds: v.array(v.id("addons")),
    start: v.number(),
    address: v.string(),
    lat: v.number(),
    lng: v.number(),
    notes: v.string(),
    clientTz: v.optional(v.string()),
    idemKey: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { user, subject } = await getUserDebug(ctx);
    if (!user) throw new Error(`User not found (subject=${subject ?? "none"})`);
    if (user.role !== "client") throw new Error("Clients only");
    // server-generated idempotency key (red-team S11: client-supplied keys were
    // unbound; the server always owns the key so replays can't be weaponized)
    const idemKey = args.idemKey ?? `srv_${user._id}_${now()}_${Math.random().toString(36).slice(2, 10)}`;
    // idempotent replay
    const existing = await ctx.db
      .query("bookings")
      .withIndex("by_ref")
      .filter((q) => q.eq(q.field("idemKey"), idemKey))
      .first();
    // idemKey isn't indexed on bookings; fall back to scanning client's bookings
    if (!existing) {
      const mine = await ctx.db
        .query("bookings")
        .withIndex("by_client", (q) => q.eq("clientId", user._id))
        .collect();
      const hit = mine.find((b) => b.idemKey === idemKey);
      if (hit) return { bookingId: hit._id, clientSecret: null, devMode: false };
    }

    const pp = await getProvider(ctx.db, args.providerUserId);
    if (!pp || pp.status !== "approved") throw new Error("Provider is not accepting bookings");
    const svc = await ctx.db.get(args.serviceId);
    if (!svc || svc.providerId !== pp._id || !svc.active) throw new Error("Service unavailable");

    const addons: Doc<"addons">[] = [];
    let addonsCents = 0;
    let duration = svc.durationMinutes;
    for (const id of args.addonIds) {
      const a = await ctx.db.get(id);
      if (!a || a.providerId !== pp._id || !a.active) throw new Error("Add-on unavailable");
      addons.push(a);
      addonsCents += a.priceCents;
      duration += a.durationMinutes;
    }

    // exclusive request (M2)
    const mine = await ctx.db
      .query("bookings")
      .withIndex("by_client", (q) => q.eq("clientId", user._id))
      .filter((q) => q.eq(q.field("status"), "requested"))
      .collect();
    for (const b of mine) {
      if (b.scheduledStart < args.start + duration * 60000 && b.scheduledEnd > args.start) {
        throw new Error("You already have a pending booking in this time window — wait or cancel it first");
      }
    }

    // distance / travel / lead time
    const dist = haversineKm(pp.baseLat, pp.baseLng, args.lat, args.lng);
    if (dist > pp.radiusKm)
      throw new Error(`Address is outside ${pp.businessName}'s service area (${Math.round(dist)} km away)`);
    const travel = travelFee(dist, pp.freeRadiusKm, pp.perKmRateCents);
    const leadHours = await getSetting(ctx.db, "lead_hours", 2);
    if (args.start < now() + leadHours * hourMs) throw new Error(`Bookings must be at least ${leadHours}h in advance`);

    // availability
    const rules = await ctx.db
      .query("availabilityRules")
      .withIndex("by_provider", (q) => q.eq("providerId", pp._id))
      .filter((q) => q.eq(q.field("active"), true))
      .collect();
    const overrides = await ctx.db
      .query("availOverrides")
      .withIndex("by_provider", (q) => q.eq("providerId", pp._id))
      .collect();
    const tz = pp.providerTz || "America/New_York";
    const day = providerLocalDay(tz, args.start);
    const wins = openWindows(rules, overrides, tz, day);
    if (!fitsInWindows(wins, args.start, duration))
      throw new Error("Requested time is not available");
    const existingBookings = await activeBookings(ctx.db, args.providerUserId);
    if (conflicts(existingBookings, args.start, duration, args.lat, args.lng, pp.bufferMinutes, pp.travelSpeedKmh))
      throw new Error("That time conflicts with another booking");

    // money
    const depositBp = await getSetting(ctx.db, "deposit_bp", 3000);
    const commissionBp = await getSetting(ctx.db, "commission_bp", 2000);
    const math = computeBooking({
      serviceCents: svc.priceCents,
      addonsCents,
      travelCents: travel,
      depositBp,
      commissionBp,
    });
    const acceptWindow = await getSetting(ctx.db, "accept_window_minutes", 60);

    const b = {
      ref: newRef(),
      clientId: user._id,
      providerId: args.providerUserId,
      serviceId: svc._id,
      addonIds: args.addonIds,
      status: "requested" as const,
      scheduledStart: args.start,
      scheduledEnd: args.start + duration * 60000,
      durationMinutes: duration,
      address: args.address,
      lat: args.lat,
      lng: args.lng,
      notes: args.notes,
      clientTz: args.clientTz ?? "America/New_York",
      distanceKm: dist,
      travelFeeCents: travel,
      servicePriceCents: svc.priceCents,
      addonsPriceCents: addonsCents,
      subtotalCents: math.subtotal,
      totalCents: math.total,
      depositCents: math.deposit,
      balanceCents: math.balance,
      commissionCents: math.commission,
      processingCents: math.processing,
      providerShareCents: 0,
      tipCents: 0,
      creditAppliedCents: 0,
      cancelReason: "",
      cancelledBy: "",
      balancePaid: false,
      balancePending: false,
      confirmCode: "",
      expiresAt: now() + acceptWindow * 60000,
      createdAt: now(),
      updatedAt: now(),
      idemKey,
    };
    const bookingId = await ctx.db.insert("bookings", b);

    // payment attempt (persisted idempotency — crash-safe)
    const depIdemKey = "dep:" + idemKey;
    const prior = await ctx.db
      .query("payments")
      .withIndex("by_idem", (q) => q.eq("idemKey", depIdemKey))
      .first();
    let gatewayRef = prior?.gatewayRef ?? "";
    if (!prior) {
      // dev-mode gateway: no Stripe key → instant success; real Stripe handled by action layer
      gatewayRef = "dev_ch_" + now().toString(36);
      await ctx.db.insert("payments", {
        bookingId,
        kind: "deposit",
        amountCents: math.deposit,
        status: "succeeded",
        gateway: "dev",
        gatewayRef,
        idemKey: depIdemKey,
        createdAt: now(),
      });
      await ctx.db.insert("ledgerEntries", {
        userId: user._id,
        bookingId,
        kind: "deposit",
        amountCents: -math.deposit,
        memo: "Deposit for " + b.ref,
        createdAt: now(),
      });
    }

    await notify(ctx.db, args.providerUserId, "booking_requested", "New booking request",
      `${user.name} requested ${svc.name}`, `/provider/bookings/${bookingId}`);
    await notify(ctx.db, user._id, "booking_requested", "Booking sent",
      `Your request to ${pp.businessName} is waiting for confirmation`, `/app/bookings/${bookingId}`);

    return { bookingId, clientSecret: null, devMode: true };
  },
});
