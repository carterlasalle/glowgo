import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { authTables } from "@convex-dev/auth/server";

/**
 * GlowGo Convex schema — port of the red-team-hardened domain model.
 * Money: integer cents (numbers). Time: ms epoch (numbers). All statuses validated.
 */
export default defineSchema({
  // @convex-dev/auth tables (users/sessions/accounts/verificationCodes)
  ...authTables,
  // authId comes from @convex-dev/auth; users table extended with app fields
  users: defineTable({
    name: v.optional(v.string()),
    image: v.optional(v.string()),
    email: v.optional(v.string()),
    emailVerificationTime: v.optional(v.number()),
    phone: v.optional(v.string()),
    phoneVerificationTime: v.optional(v.number()),
    isAnonymous: v.optional(v.boolean()),
    role: v.optional(v.union(v.literal("client"), v.literal("provider"), v.literal("admin"))),
    status: v.optional(v.union(v.literal("active"), v.literal("suspended"))),
    ageConfirmed: v.optional(v.boolean()),
    stripeCustomerId: v.optional(v.string()),
  })
    .index("by_email", ["email"])
    .index("by_role", ["role"]),

  clientProfiles: defineTable({
    userId: v.id("users"),
    skinTone: v.string(), // 1..10 dial position
    glowLevel: v.string(),
    sensitivities: v.string(),
    defaultAddress: v.string(),
    defaultLat: v.optional(v.number()),
    defaultLng: v.optional(v.number()),
    creditCents: v.number(), // GlowPoints balance
    referralCode: v.string(),
    referredBy: v.optional(v.string()),
    cancelCount: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_referral", ["referralCode"]),

  providerProfiles: defineTable({
    userId: v.id("users"),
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
    verifiedAt: v.optional(v.number()),
    verificationNote: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("approved"),
      v.literal("rejected"),
      v.literal("suspended"),
    ),
    rejectionReason: v.string(),
    radiusKm: v.number(),
    freeRadiusKm: v.number(),
    perKmRateCents: v.number(),
    baseLat: v.number(),
    baseLng: v.number(),
    baseAddress: v.string(),
    providerTz: v.string(),
    bufferMinutes: v.number(),
    travelSpeedKmh: v.number(),
    payoutBank: v.string(),
    avgRating: v.number(),
    ratingCount: v.number(),
    bookingCount: v.number(),
    strikes: v.number(),
    declineCount: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_status", ["status"]),

  services: defineTable({
    providerId: v.id("providerProfiles"),
    name: v.string(),
    description: v.string(),
    durationMinutes: v.number(),
    priceCents: v.number(),
    active: v.boolean(),
    prepGuide: v.string(),
  }).index("by_provider", ["providerId"]),

  addons: defineTable({
    providerId: v.id("providerProfiles"),
    name: v.string(),
    priceCents: v.number(),
    durationMinutes: v.number(),
    active: v.boolean(),
  }).index("by_provider", ["providerId"]),

  availabilityRules: defineTable({
    providerId: v.id("providerProfiles"),
    dow: v.number(), // 0=Sun..6=Sat (JS convention)
    startMinute: v.number(),
    endMinute: v.number(),
    active: v.boolean(),
  })
    .index("by_provider", ["providerId"])
    .index("by_provider_dow", ["providerId", "dow"]),

  availOverrides: defineTable({
    providerId: v.id("providerProfiles"),
    date: v.string(), // YYYY-MM-DD
    kind: v.union(v.literal("open"), v.literal("blocked")),
    startMinute: v.optional(v.number()),
    endMinute: v.optional(v.number()),
  })
    .index("by_provider", ["providerId"])
    .index("by_provider_date", ["providerId", "date"]),

  bookings: defineTable({
    ref: v.string(),
    idemKey: v.optional(v.string()),
    clientId: v.id("users"),
    providerId: v.id("users"),
    serviceId: v.id("services"),
    addonIds: v.array(v.id("addons")),
    status: v.union(
      v.literal("requested"),
      v.literal("confirmed"),
      v.literal("in_progress"),
      v.literal("completed"),
      v.literal("reviewed"),
      v.literal("cancelled"),
      v.literal("no_show"),
      v.literal("disputed"),
      v.literal("refunded"),
    ),
    scheduledStart: v.number(), // ms epoch
    scheduledEnd: v.number(),
    durationMinutes: v.number(),
    address: v.string(),
    lat: v.number(),
    lng: v.number(),
    notes: v.string(),
    clientTz: v.string(),
    distanceKm: v.number(),
    travelFeeCents: v.number(),
    servicePriceCents: v.number(),
    addonsPriceCents: v.number(),
    subtotalCents: v.number(),
    totalCents: v.number(),
    depositCents: v.number(),
    balanceCents: v.number(),
    commissionCents: v.number(),
    processingCents: v.number(),
    providerShareCents: v.number(),
    tipCents: v.number(),
    creditAppliedCents: v.number(),
    cancelReason: v.string(),
    cancelledBy: v.string(),
    cancelledAt: v.optional(v.number()),
    expiresAt: v.optional(v.number()),
    startedAt: v.optional(v.number()),
    completedAt: v.optional(v.number()),
    reviewedAt: v.optional(v.number()),
    balancePaid: v.boolean(),
    balancePending: v.boolean(),
    confirmCode: v.string(), // 4-digit client confirmation code (S1)
    // stripe
    paymentIntentId: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_client", ["clientId", "status"])
    .index("by_provider_time", ["providerId", "scheduledStart"])
    .index("by_status_expiry", ["status", "expiresAt"])
    .index("by_ref", ["ref"]),

  payments: defineTable({
    bookingId: v.id("bookings"),
    kind: v.union(v.literal("deposit"), v.literal("balance"), v.literal("tip"), v.literal("refund")),
    amountCents: v.number(), // signed: negative = money back to client
    status: v.union(v.literal("pending"), v.literal("succeeded"), v.literal("failed"), v.literal("refunded")),
    gateway: v.string(),
    gatewayRef: v.string(),
    idemKey: v.string(),
    createdAt: v.number(),
  })
    .index("by_booking", ["bookingId"])
    .index("by_idem", ["idemKey"]),

  ledgerEntries: defineTable({
    userId: v.optional(v.id("users")),
    bookingId: v.optional(v.id("bookings")),
    kind: v.string(),
    amountCents: v.number(), // signed
    memo: v.string(),
    createdAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_booking", ["bookingId"]),

  providerWallets: defineTable({
    providerId: v.id("users"),
    balanceCents: v.number(),
    heldCents: v.number(), // disputed share (S4)
    updatedAt: v.number(),
  }).index("by_provider", ["providerId"]),

  payouts: defineTable({
    providerId: v.id("users"),
    amountCents: v.number(),
    status: v.union(v.literal("pending"), v.literal("paid"), v.literal("failed")),
    periodStart: v.number(),
    periodEnd: v.number(),
    gatewayRef: v.string(),
    createdAt: v.number(),
    paidAt: v.optional(v.number()),
  })
    .index("by_provider", ["providerId"])
    .index("by_period", ["periodStart", "periodEnd"]),

  reviews: defineTable({
    bookingId: v.id("bookings"),
    clientId: v.id("users"),
    providerId: v.id("users"),
    rating: v.number(), // 1..5
    title: v.string(),
    body: v.string(),
    tags: v.array(v.string()),
    status: v.union(v.literal("visible"), v.literal("hidden")),
    flagged: v.boolean(),
    reply: v.string(),
    replyAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_provider", ["providerId", "status"])
    .index("by_booking", ["bookingId"]),

  messages: defineTable({
    bookingId: v.id("bookings"),
    senderId: v.id("users"),
    kind: v.union(v.literal("text"), v.literal("system")),
    body: v.string(),
    readAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_booking", ["bookingId"]),

  notifications: defineTable({
    userId: v.id("users"),
    kind: v.string(),
    title: v.string(),
    body: v.string(),
    link: v.string(),
    readAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_user_read", ["userId", "readAt"]),

  reports: defineTable({
    reporterId: v.id("users"),
    bookingId: v.optional(v.id("bookings")),
    providerId: v.optional(v.id("users")),
    targetType: v.string(),
    targetId: v.number(),
    reason: v.string(),
    details: v.string(),
    status: v.union(v.literal("open"), v.literal("resolved"), v.literal("dismissed")),
    resolution: v.string(),
    createdAt: v.number(),
    resolvedAt: v.optional(v.number()),
  }).index("by_status", ["status", "createdAt"]),

  disputes: defineTable({
    bookingId: v.id("bookings"),
    openedBy: v.id("users"),
    reason: v.string(),
    status: v.union(v.literal("open"), v.literal("resolved")),
    resolution: v.string(), // full_refund | partial_refund | no_refund | rejected
    refundCents: v.number(),
    notes: v.string(),
    createdAt: v.number(),
    resolvedAt: v.optional(v.number()),
  })
    .index("by_booking", ["bookingId"])
    .index("by_status", ["status"]),

  favorites: defineTable({
    clientId: v.id("users"),
    providerId: v.id("users"),
    createdAt: v.number(),
  })
    .index("by_client", ["clientId"])
    .index("by_client_provider", ["clientId", "providerId"]),

  referrals: defineTable({
    code: v.string(),
    referrerId: v.id("users"),
    referredUserId: v.id("users"),
    status: v.union(v.literal("pending"), v.literal("rewarded")),
    createdAt: v.number(),
    rewardedAt: v.optional(v.number()),
  })
    .index("by_referred", ["referredUserId", "status"]),

  auditLog: defineTable({
    actorId: v.id("users"),
    actorRole: v.string(),
    action: v.string(),
    targetType: v.string(),
    targetId: v.number(),
    detail: v.string(),
    prevHash: v.string(), // hash chain (S6)
    createdAt: v.number(),
  }).index("by_created", ["createdAt"]),

  settings: defineTable({
    key: v.string(),
    value: v.string(),
    updatedAt: v.number(),
    updatedBy: v.id("users"),
  }).index("by_key", ["key"]),

  sessions: defineTable({
    userId: v.id("users"),
    // @convex-dev/auth stores its own sessions; this table is for admin re-auth
    // and rate limiting state.
    ip: v.string(),
    lastActionAt: v.number(),
  }).index("by_user", ["userId"]),
});
