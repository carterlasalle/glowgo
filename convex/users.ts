import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { now, getUser } from "./helpers";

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
    if (!identity?.subject) throw new Error("Not authenticated");
    const userId = identity.subject.split("|")[0];

    // the auth flow created the user doc (via the Password profile callback);
    // resolve it by subject — fall back to email lookup for safety
    let user = await ctx.db.get(userId as any).catch(() => null);
    if (!user?.email) {
      user =
        (await ctx.db
          .query("users")
          .filter((q) => q.eq(q.field("email"), identity.email?.toLowerCase()))
          .first()) ?? null;
    }
    if (!user) throw new Error("User not found");

    const adminEmail = process.env.GLOWGO_ADMIN_EMAIL?.toLowerCase();
    if (adminEmail === user.email?.toLowerCase() && user.role !== "admin") {
      await ctx.db.patch(user._id, { role: "admin" });
      user = await ctx.db.get(user._id);
    }

    // provision role profile rows if missing
    const role: "client" | "provider" | "admin" = user.role ?? args.role;
    if (role === "client") {
      const cp = await ctx.db
        .query("clientProfiles")
        .withIndex("by_user", (q) => q.eq("userId", user._id))
        .first();
      if (!cp) {
        await ctx.db.insert("clientProfiles", {
          userId: user._id,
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
          if (referrer && referrer.userId !== user._id) {
            await ctx.db.patch(user._id, { referredBy: args.referralCode!.toUpperCase() });
            await ctx.db.insert("referrals", {
              code: args.referralCode!.toUpperCase(),
              referrerId: referrer.userId,
              referredUserId: user._id,
              status: "pending",
              createdAt: now(),
            });
          }
        }
      }
    } else if (role === "provider") {
      const pp = await ctx.db
        .query("providerProfiles")
        .withIndex("by_user", (q) => q.eq("userId", user._id))
        .first();
      if (!pp) {
        await ctx.db.insert("providerProfiles", {
          userId: user._id,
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
    }
    return { userId: user._id, role: user.role ?? role };
  },
});

export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await getUser(ctx);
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
    const user = await getUser(ctx);
    return user?.role === "admin";
  },
});

function genCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 6; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}
