import { v } from "convex/values";
import { mutation } from "./_generated/server";
import { Id } from "./_generated/dataModel";
import { now, notify } from "./helpers";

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

const FLAGGED_WORDS = ["scam", "fraud", "fake", "ripoff", "refund"];

// ─── reviews ───

export const createReview = mutation({
  args: {
    bookingId: v.id("bookings"),
    rating: v.number(),
    title: v.string(),
    body: v.string(),
    tags: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const client = await me(ctx, ["client"]);
    if (args.rating < 1 || args.rating > 5) throw new Error("Rating 1-5");
    const b = await ctx.db.get(args.bookingId);
    if (!b || b.clientId !== client._id) throw new Error("Not your booking");
    if (b.status !== "completed") throw new Error("Only completed bookings can be reviewed");

    const flagged =
      args.rating === 1 && FLAGGED_WORDS.some((w) => (args.title + " " + args.body).toLowerCase().includes(w));

    await ctx.db.insert("reviews", {
      bookingId: args.bookingId,
      clientId: client._id,
      providerId: b.providerId,
      rating: args.rating,
      title: args.title,
      body: args.body,
      tags: args.tags,
      status: "visible",
      flagged,
      reply: "",
      createdAt: now(),
    });
    await ctx.db.patch(args.bookingId, { status: "reviewed", reviewedAt: now(), updatedAt: now() });
    const pp = await ctx.db
      .query("providerProfiles")
      .withIndex("by_user", (q) => q.eq("userId", b.providerId))
      .first();
    if (pp) {
      await ctx.db.patch(pp._id, {
        avgRating: (pp.avgRating * pp.ratingCount + args.rating) / (pp.ratingCount + 1),
        ratingCount: pp.ratingCount + 1,
        bookingCount: pp.bookingCount + 1,
      });
    }
  },
});

export const replyToReview = mutation({
  args: { reviewId: v.id("reviews"), reply: v.string() },
  handler: async (ctx, args) => {
    const provider = await me(ctx, ["provider"]);
    const r = await ctx.db.get(args.reviewId);
    if (!r || r.providerId !== provider._id) throw new Error("Not your review");
    if (!args.reply.trim()) throw new Error("Empty reply");
    await ctx.db.patch(args.reviewId, { reply: args.reply, replyAt: now() });
  },
});

// ─── messaging (booking-scoped) ───

export const sendMessage = mutation({
  args: { bookingId: v.id("bookings"), body: v.string() },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const sender = await ctx.db
      .query("users")
      .filter((q) => q.eq(q.field("email"), identity.email))
      .first();
    const b = await ctx.db.get(args.bookingId);
    if (!b || (b.clientId !== sender._id && b.providerId !== sender._id)) throw new Error("Not part of this booking");
    if (b.status === "cancelled" || b.status === "refunded") throw new Error("Booking closed");
    const body = args.body.trim();
    if (!body || body.length > 2000) throw new Error("Message 1-2000 chars");
    await ctx.db.insert("messages", {
      bookingId: args.bookingId,
      senderId: sender._id,
      kind: "text",
      body,
      createdAt: now(),
    });
    const other = b.clientId === sender._id ? b.providerId : b.clientId;
    await notify(ctx.db, other, "message", "New message",
      body.slice(0, 80) + (body.length > 80 ? "…" : ""), `/app/bookings/${args.bookingId}`);
  },
});

// ─── favorites ───

export const toggleFavorite = mutation({
  args: { providerUserId: v.id("users") },
  handler: async (ctx, args) => {
    const client = await me(ctx, ["client"]);
    const existing = await ctx.db
      .query("favorites")
      .withIndex("by_client_provider", (q) => q.eq("clientId", client._id).eq("providerId", args.providerUserId))
      .first();
    if (existing) {
      await ctx.db.delete(existing._id);
      return false;
    }
    await ctx.db.insert("favorites", { clientId: client._id, providerId: args.providerUserId, createdAt: now() });
    return true;
  },
});

// ─── reports ───

export const createReport = mutation({
  args: {
    targetType: v.string(),
    targetId: v.number(),
    reason: v.string(),
    details: v.string(),
    bookingId: v.optional(v.id("bookings")),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const user = await ctx.db
      .query("users")
      .filter((q) => q.eq(q.field("email"), identity.email))
      .first();
    if (!args.reason.trim()) throw new Error("Reason required");
    await ctx.db.insert("reports", {
      reporterId: user._id,
      bookingId: args.bookingId,
      targetType: args.targetType,
      targetId: args.targetId,
      reason: args.reason,
      details: args.details,
      status: "open",
      resolution: "",
      createdAt: now(),
    });
  },
});

// ─── notifications ───

export const markNotificationsRead = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return;
    const user = await ctx.db
      .query("users")
      .filter((q) => q.eq(q.field("email"), identity.email))
      .first();
    if (!user) return;
    const unread = await ctx.db
      .query("notifications")
      .withIndex("by_user_read", (q) => q.eq("userId", user._id))
      .filter((q) => q.eq(q.field("readAt"), undefined))
      .collect();
    for (const n of unread) await ctx.db.patch(n._id, { readAt: now() });
  },
});

// ─── client profile ───

export const updateClientProfile = mutation({
  args: {
    name: v.string(),
    phone: v.string(),
    skinTone: v.string(),
    glowLevel: v.string(),
    sensitivities: v.string(),
    defaultAddress: v.string(),
    defaultLat: v.optional(v.number()),
    defaultLng: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Not authenticated");
    const user = await ctx.db
      .query("users")
      .filter((q) => q.eq(q.field("email"), identity.email))
      .first();
    if (!user) throw new Error("Not found");
    if (args.name.trim()) await ctx.db.patch(user._id, { name: args.name.trim(), phone: args.phone });
    const cp = await ctx.db.query("clientProfiles").withIndex("by_user", (q) => q.eq("userId", user._id)).first();
    if (cp) {
      await ctx.db.patch(cp._id, {
        skinTone: args.skinTone,
        glowLevel: args.glowLevel,
        sensitivities: args.sensitivities,
        defaultAddress: args.defaultAddress,
        defaultLat: args.defaultLat,
        defaultLng: args.defaultLng,
      });
    }
  },
});
