import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { now } from "./helpers";

// Links the Convex Auth identity to our users table and provisions role
// profiles. Called after sign-in/sign-up. Role is client|provider from the
// signup form; admin only via GLOWGO_ADMIN_EMAIL match.
export const ensureUser = mutation({
  args: {
    name: v.string(),
    role: v.union(v.literal("client"), v.literal("provider")),
    ageConfirmed: v.boolean(),
    referralCode: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity?.email) throw new Error("Not authenticated");
    const email = identity.email.toLowerCase();

    let user = await ctx.db
      .query("users")
      .filter((q) => q.eq(q.field("email"), email))
      .first();

    const adminEmail = process.env.GLOWGO_ADMIN_EMAIL?.toLowerCase();
    const role: "client" | "provider" | "admin" = adminEmail === email ? "admin" : (user?.role ?? args.role);

    if (!user) {
      const userId = await ctx.db.insert("users", {
        name: args.name || identity.name || email.split("@")[0],
        email,
        phone: "",
        role,
        status: "active",
        ageConfirmed: args.ageConfirmed,
      });
      user = await ctx.db.get(userId);
      if (role === "client") {
        await ctx.db.insert("clientProfiles", {
          userId: userId as any,
          skinTone: "3",
          glowLevel: "natural",
          sensitivities: "",
          defaultAddress: "",
          creditCents: 0,
          referralCode: genCode(),
          cancelCount: 0,
        });
        if (args.referralCode) {
          const referrer = await ctx.db
            .query("clientProfiles")
            .withIndex("by_referral", (q) => q.eq("referralCode", args.referralCode!.toUpperCase()))
            .first();
          if (referrer && referrer.userId !== userId) {
            await ctx.db.patch(userId as any, { referredBy: args.referralCode!.toUpperCase() });
            await ctx.db.insert("referrals", {
              code: args.referralCode!.toUpperCase(),
              referrerId: referrer.userId,
              referredUserId: userId as any,
              status: "pending",
              createdAt: now(),
            });
          }
        }
      } else {
        await ctx.db.insert("providerProfiles", {
          userId: userId as any,
          businessName: "",
          tagline: "",
          bio: "",
          photoUrl: "",
          portfolio: [],
          licenseType: "",
          licenseNumber: "",
          licenseState: "",
          insuranceCarrier: "",
          insurancePolicy: "",
          insuranceExpiry: "",
          sanitationCert: "",
          sanitationDate: "",
          verificationNote: "",
          status: "pending",
          rejectionReason: "",
          radiusKm: 25,
          freeRadiusKm: 5,
          perKmRateCents: 250,
          baseLat: 0,
          baseLng: 0,
          baseAddress: "",
          providerTz: "America/New_York",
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
    } else if (user && adminEmail === email && user.role !== "admin") {
      // promote admin (env-gated) even if the auth profile didn't set it
      await ctx.db.patch(user._id, { role: "admin" });
      user = await ctx.db.get(user._id);
    }
    return { userId: user!._id, role: user!.role };
  },
});

export const me = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity?.email) return null;
    const user = await ctx.db
      .query("users")
      .filter((q) => q.eq(q.field("email"), identity.email.toLowerCase()))
      .first();
    if (!user) return null;
    const cp =
      user.role === "client"
        ? await ctx.db.query("clientProfiles").withIndex("by_user", (q) => q.eq("userId", user._id)).first()
        : null;
    const pp =
      user.role === "provider"
        ? await ctx.db.query("providerProfiles").withIndex("by_user", (q) => q.eq("userId", user._id)).first()
        : null;
    return { ...user, clientProfile: cp, providerProfile: pp };
  },
});

export const isAdmin = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity?.email) return false;
    const user = await ctx.db
      .query("users")
      .filter((q) => q.eq(q.field("email"), identity.email.toLowerCase()))
      .first();
    return user?.role === "admin";
  },
});

function genCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}
