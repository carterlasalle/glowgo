import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { Doc, Id } from "./_generated/dataModel";
import { now, audit, notify } from "./helpers";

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

// ─── provider application ───

export const submitApplication = mutation({
  args: {
    businessName: v.string(),
    tagline: v.string(),
    bio: v.string(),
    photoUrl: v.string(),
    portfolio: v.array(v.string()),
    licenseType: v.string(),
    licenseNumber: v.string(),
    licenseState: v.string(),
    insuranceCarrier: v.string(),
    insurancePolicy: v.string(),
    insuranceExpiry: v.string(),
    sanitationCert: v.string(),
    sanitationDate: v.string(),
    radiusKm: v.number(),
    perKmRateCents: v.number(),
    baseLat: v.number(),
    baseLng: v.number(),
    baseAddress: v.string(),
    providerTz: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await me(ctx, ["provider"]);
    if (!args.businessName.trim()) throw new Error("Business name is required");
    const existing = await ctx.db
      .query("providerProfiles")
      .withIndex("by_user", (q) => q.eq("userId", user._id))
      .first();
    const fields = {
      businessName: args.businessName,
      tagline: args.tagline,
      bio: args.bio,
      photoUrl: args.photoUrl,
      portfolio: args.portfolio,
      licenseType: args.licenseType,
      licenseNumber: args.licenseNumber,
      licenseState: args.licenseState,
      insuranceCarrier: args.insuranceCarrier,
      insurancePolicy: args.insurancePolicy,
      insuranceExpiry: args.insuranceExpiry,
      sanitationCert: args.sanitationCert,
      sanitationDate: args.sanitationDate,
      radiusKm: args.radiusKm,
      perKmRateCents: args.perKmRateCents,
      baseLat: args.baseLat,
      baseLng: args.baseLng,
      baseAddress: args.baseAddress,
      providerTz: args.providerTz || "America/New_York",
      status: "pending" as const,
      rejectionReason: "",
    };
    if (existing) {
      await ctx.db.patch(existing._id, { ...fields });
    } else {
      await ctx.db.insert("providerProfiles", {
        ...fields,
        userId: user._id,
        verificationNote: "",
        freeRadiusKm: 5,
        bufferMinutes: 30,
        travelSpeedKmh: 30,
        payoutBank: "",
        avgRating: 0,
        ratingCount: 0,
        bookingCount: 0,
        strikes: 0,
        declineCount: 0,
      });
    }
    await notify(ctx.db, user._id, "application", "Application submitted",
      "Our team reviews applications within 1–2 business days.", "/provider/application");
  },
});

// ─── services & addons CRUD ───

export const upsertService = mutation({
  args: {
    serviceId: v.optional(v.id("services")),
    name: v.string(),
    description: v.string(),
    durationMinutes: v.number(),
    priceCents: v.number(),
    prepGuide: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await me(ctx, ["provider"]);
    const pp = await ctx.db.query("providerProfiles").withIndex("by_user", (q) => q.eq("userId", user._id)).first();
    if (!pp) throw new Error("Apply first");
    if (args.serviceId) {
      const svc = await ctx.db.get(args.serviceId);
      if (!svc || svc.providerId !== pp._id) throw new Error("Not your service");
      await ctx.db.patch(args.serviceId, {
        name: args.name,
        description: args.description,
        durationMinutes: args.durationMinutes,
        priceCents: args.priceCents,
        prepGuide: args.prepGuide,
      });
    } else {
      await ctx.db.insert("services", {
        providerId: pp._id,
        name: args.name,
        description: args.description,
        durationMinutes: args.durationMinutes,
        priceCents: args.priceCents,
        prepGuide: args.prepGuide,
        active: true,
      });
    }
  },
});

export const toggleService = mutation({
  args: { serviceId: v.id("services") },
  handler: async (ctx, args) => {
    const user = await me(ctx, ["provider"]);
    const pp = await ctx.db.query("providerProfiles").withIndex("by_user", (q) => q.eq("userId", user._id)).first();
    const svc = await ctx.db.get(args.serviceId);
    if (!svc || svc.providerId !== pp?._id) throw new Error("Not your service");
    await ctx.db.patch(args.serviceId, { active: !svc.active });
  },
});

export const upsertAddon = mutation({
  args: {
    addonId: v.optional(v.id("addons")),
    name: v.string(),
    priceCents: v.number(),
    durationMinutes: v.number(),
  },
  handler: async (ctx, args) => {
    const user = await me(ctx, ["provider"]);
    const pp = await ctx.db.query("providerProfiles").withIndex("by_user", (q) => q.eq("userId", user._id)).first();
    if (!pp) throw new Error("Apply first");
    if (args.addonId) {
      const a = await ctx.db.get(args.addonId);
      if (!a || a.providerId !== pp._id) throw new Error("Not your add-on");
      await ctx.db.patch(args.addonId, { name: args.name, priceCents: args.priceCents, durationMinutes: args.durationMinutes });
    } else {
      await ctx.db.insert("addons", { providerId: pp._id, name: args.name, priceCents: args.priceCents, durationMinutes: args.durationMinutes, active: true });
    }
  },
});

export const toggleAddon = mutation({
  args: { addonId: v.id("addons") },
  handler: async (ctx, args) => {
    const user = await me(ctx, ["provider"]);
    const pp = await ctx.db.query("providerProfiles").withIndex("by_user", (q) => q.eq("userId", user._id)).first();
    const a = await ctx.db.get(args.addonId);
    if (!a || a.providerId !== pp?._id) throw new Error("Not your add-on");
    await ctx.db.patch(args.addonId, { active: !a.active });
  },
});

// ─── schedule rules & overrides ───

export const setWeeklyRule = mutation({
  args: { dow: v.number(), startMinute: v.number(), endMinute: v.number() },
  handler: async (ctx, args) => {
    const user = await me(ctx, ["provider"]);
    const pp = await ctx.db.query("providerProfiles").withIndex("by_user", (q) => q.eq("userId", user._id)).first();
    if (!pp) throw new Error("Apply first");
    if (args.dow < 0 || args.dow > 6 || args.endMinute <= args.startMinute) throw new Error("Invalid hours");
    const existing = await ctx.db
      .query("availabilityRules")
      .withIndex("by_provider_dow", (q) => q.eq("providerId", pp._id).eq("dow", args.dow))
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, { startMinute: args.startMinute, endMinute: args.endMinute, active: true });
    } else {
      await ctx.db.insert("availabilityRules", {
        providerId: pp._id,
        dow: args.dow,
        startMinute: args.startMinute,
        endMinute: args.endMinute,
        active: true,
      });
    }
  },
});

export const removeWeeklyRule = mutation({
  args: { dow: v.number() },
  handler: async (ctx, args) => {
    const user = await me(ctx, ["provider"]);
    const pp = await ctx.db.query("providerProfiles").withIndex("by_user", (q) => q.eq("userId", user._id)).first();
    const existing = await ctx.db
      .query("availabilityRules")
      .withIndex("by_provider_dow", (q) => q.eq("providerId", pp?._id ?? "").eq("dow", args.dow))
      .first();
    if (existing) await ctx.db.patch(existing._id, { active: false });
  },
});

export const setOverride = mutation({
  args: { date: v.string(), kind: v.union(v.literal("open"), v.literal("blocked")), startMinute: v.optional(v.number()), endMinute: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const user = await me(ctx, ["provider"]);
    const pp = await ctx.db.query("providerProfiles").withIndex("by_user", (q) => q.eq("userId", user._id)).first();
    if (!pp) throw new Error("Apply first");
    if (args.kind === "blocked") {
      // reject if it overlaps existing bookings
      const clash = await ctx.db
        .query("bookings")
        .withIndex("by_provider_time", (q) => q.eq("providerId", user._id))
        .filter((q) =>
          q.and(
            q.or(
              q.eq(q.field("status"), "requested"),
              q.eq(q.field("status"), "confirmed"),
              q.eq(q.field("status"), "in_progress"),
            ),
            q.gte(q.field("scheduledStart"), Date.parse(args.date + "T00:00:00")),
            q.lt(q.field("scheduledStart"), Date.parse(args.date + "T23:59:59")),
          ),
        )
        .collect();
      if (clash.length > 0)
        throw new Error(`Cannot block: ${clash.length} booking(s) fall on this day — cancel them first`);
    }
    const existing = await ctx.db
      .query("availOverrides")
      .withIndex("by_provider_date", (q) => q.eq("providerId", pp._id).eq("date", args.date))
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, { kind: args.kind, startMinute: args.startMinute, endMinute: args.endMinute });
    } else {
      await ctx.db.insert("availOverrides", {
        providerId: pp._id,
        date: args.date,
        kind: args.kind,
        startMinute: args.startMinute,
        endMinute: args.endMinute,
      });
    }
  },
});

export const removeOverride = mutation({
  args: { overrideId: v.id("availOverrides") },
  handler: async (ctx, args) => {
    const user = await me(ctx, ["provider"]);
    const o = await ctx.db.get(args.overrideId);
    if (!o) return;
    const pp = await ctx.db.query("providerProfiles").withIndex("by_user", (q) => q.eq("userId", user._id)).first();
    if (o.providerId !== pp?._id) throw new Error("Not yours");
    await ctx.db.delete(args.overrideId);
  },
});

// ─── provider profile update ───

export const updateProviderProfile = mutation({
  args: {
    businessName: v.string(),
    tagline: v.string(),
    bio: v.string(),
    photoUrl: v.string(),
    bufferMinutes: v.number(),
    payoutBank: v.string(),
    freeRadiusKm: v.number(),
    perKmRateCents: v.number(),
  },
  handler: async (ctx, args) => {
    const user = await me(ctx, ["provider"]);
    const pp = await ctx.db.query("providerProfiles").withIndex("by_user", (q) => q.eq("userId", user._id)).first();
    if (!pp) throw new Error("Apply first");
    await ctx.db.patch(pp._id, {
      businessName: args.businessName,
      tagline: args.tagline,
      bio: args.bio,
      photoUrl: args.photoUrl,
      bufferMinutes: args.bufferMinutes,
      payoutBank: args.payoutBank,
      freeRadiusKm: args.freeRadiusKm,
      perKmRateCents: args.perKmRateCents,
    });
  },
});
