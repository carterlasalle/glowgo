import { mutation } from "./_generated/server";
import { now, computeBooking, newRef, newConfirmCode } from "./helpers";
import { providerLocalDay, openWindows, fitsInWindows, conflicts } from "./availability";

// Demo data for a launch city (Atlanta). Dev environments only.
export const seed = mutation({
  args: {},
  handler: async (ctx) => {
    const anyCtx = ctx as any;
    if (anyCtx.deploymentEnv === "prod") throw new Error("Seed is dev-only");

    // wipe demo tables
    for (const t of ["bookings", "payments", "ledgerEntries", "providerWallets", "payouts", "reviews",
      "messages", "notifications", "reports", "disputes", "favorites", "referrals", "auditLog",
      "availOverrides", "availabilityRules", "addons", "services", "providerProfiles", "clientProfiles"]) {
      const rows = await (ctx.db.query(t as any) as any).collect();
      for (const r of rows) await ctx.db.delete(r._id);
    }
    const existingUsers = await ctx.db.query("users").filter((q) => q.neq(q.field("role"), "admin")).collect();
    for (const u of existingUsers) await ctx.db.delete(u._id);

    const ATL = [
      [33.749, -84.388], [33.7705, -84.3867], [33.7866, -84.3839], [33.7965, -84.3937],
      [33.7556, -84.4018], [33.7825, -84.4129], [33.7381, -84.3908], [33.8154, -84.4071],
    ];

    const providerSeed = [
      { name: "Dana Reyes", biz: "Golden Hour by Dana", tagline: "Certified DHA artist · 8 yrs", radius: 30, perKm: 200, days: [1, 2, 3, 4, 5], open: 9, close: 17, photo: "https://images.unsplash.com/photo-1508214751196-bcfd4ca60f91?w=200&q=60" },
      { name: "Monique Carter", biz: "Bronze Bar ATL", tagline: "Sunless, not clueless", radius: 40, perKm: 250, days: [2, 3, 4, 5, 6], open: 8, close: 18, photo: "https://images.unsplash.com/photo-1487412720507-e7ab37603c6f?w=200&q=60" },
      { name: "Sofia Nguyen", biz: "Sunkissed Mobile", tagline: "Bali-style glow, Atlanta delivery", radius: 25, perKm: 300, days: [1, 3, 5, 6, 0], open: 10, close: 16, photo: "https://images.unsplash.com/photo-1517841905240-472988babdf9?w=200&q=60" },
      { name: "Priya Sharma", biz: "Glow Theory", tagline: "Your skin, my canvas", radius: 35, perKm: 350, days: [2, 4, 5, 6], open: 9, close: 15, photo: "https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=200&q=60" },
      { name: "Tasha Williams", biz: "Tasha's Tan Truck", tagline: "Come to you, leave glowing", radius: 45, perKm: 150, days: [1, 2, 3, 4, 5, 6], open: 8, close: 19, photo: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=200&q=60" },
      { name: "Elena Petrova", biz: "Velvet Skin Co", tagline: "Flawless finish, every time", radius: 30, perKm: 275, days: [3, 4, 5, 0], open: 9, close: 17, photo: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&q=60" },
      { name: "Jordan Blake", biz: "Blake Beauty Bar", tagline: "Tan without the oomph", radius: 20, perKm: 400, days: [1, 2, 4, 6], open: 11, close: 18, photo: "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=200&q=60" },
      { name: "Carmen Diaz", biz: "Carmen Glow", tagline: "Spray tan + skincare", radius: 28, perKm: 225, days: [2, 3, 4, 5, 6], open: 9, close: 16, photo: "https://images.unsplash.com/photo-1531123897727-8f129e1688ce?w=200&q=60" },
    ];

    const PREP = [
      "Shower & exfoliate 8–12h before. No lotion, deodorant, makeup, or perfume. Wear loose dark clothing.",
      "Quick prep: no lotion or deodorant on skin, loose dark clothes. Shower at least 2h before.",
      "Exfoliate 24h before, shave 12h+ before, no oils or moisturizers. Wear loose dark clothing and flip-flops.",
      "Bridal prep: exfoliate 2–3 days out, no lotions after. Bring loose dark clothes; we'll patch test first.",
    ];
    const SVCS = [
      { name: "Signature Glow", dur: 45, price: 6500 },
      { name: "Express Tan", dur: 30, price: 4500 },
      { name: "Ultra Deep", dur: 60, price: 8000 },
      { name: "Bridal Package", dur: 90, price: 15000 },
    ];

    const t = now();
    // NOTE: demo auth accounts are created by authAccounts:createDemoAccounts
    // (separate action — run it after seed: `npx convex run authAccounts:createDemoAccounts`)

    const providerUsers: any[] = [];
    const providers: any[] = [];
    for (let i = 0; i < providerSeed.length; i++) {
      const p = providerSeed[i];
      const uid = await ctx.db.insert("users", {
        name: p.name, email: `provider${i + 1}@glowgo.test`, phone: `404-555-${1000 + i}`,
        role: "provider", status: "active", ageConfirmed: true,
      });
      const [lat, lng] = ATL[i % ATL.length];
      const ppid = await ctx.db.insert("providerProfiles", {
        userId: uid, businessName: p.biz, tagline: p.tagline, bio: "Professional sunless tanning at your door.",
        photoUrl: p.photo, portfolio: [p.photo], licenseType: "Salon license", licenseNumber: `LIC-${i + 100}`,
        licenseState: "GA", insuranceCarrier: "StateFarm", insurancePolicy: `POL-${i + 200}`,
        insuranceExpiry: "2027-01-01", sanitationCert: "NSTPA Certified", sanitationDate: "2024-01-15",
        verifiedAt: t, verificationNote: "seeded", status: "approved", rejectionReason: "",
        radiusKm: p.radius, freeRadiusKm: 5, perKmRateCents: p.perKm, baseLat: lat, baseLng: lng,
        baseAddress: "Atlanta, GA", providerTz: "America/New_York", bufferMinutes: 30, travelSpeedKmh: 30,
        payoutBank: "•••• 4242", avgRating: 0, ratingCount: 0, bookingCount: 0, strikes: 0, declineCount: 0,
      });
      const svcIds: any[] = [];
      for (let j = 0; j < SVCS.length; j++) {
        const sid = await ctx.db.insert("services", {
          providerId: ppid, name: SVCS[j].name, description: "Professional sunless tanning at your door.",
          durationMinutes: SVCS[j].dur, priceCents: SVCS[j].price, active: true, prepGuide: PREP[j],
        });
        svcIds.push(sid);
      }
      await ctx.db.insert("addons", { providerId: ppid, name: "Face & Décolleté", priceCents: 1500, durationMinutes: 10, active: true });
      await ctx.db.insert("addons", { providerId: ppid, name: "Caramel Bronzer", priceCents: 2000, durationMinutes: 5, active: true });
      for (const d of p.days) {
        await ctx.db.insert("availabilityRules", { providerId: ppid, dow: d, startMinute: p.open * 60, endMinute: p.close * 60, active: true });
      }
      const tomorrow = new Date(t + 24 * 3600_000).toISOString().slice(0, 10);
      await ctx.db.insert("availOverrides", { providerId: ppid, date: tomorrow, kind: "blocked", startMinute: 0, endMinute: 600 });
      providerUsers.push(uid);
      providers.push({ ppid, uid, svcIds, days: p.days });
    }

    // admin user row (auth account created in authAccounts action)
    await ctx.db.insert("users", {
      name: "GlowGo Ops", email: "admin@glowgo.app", phone: "",
      role: "admin", status: "active", ageConfirmed: true,
    });

    // pending application
    const pendId = await ctx.db.insert("users", {
      name: "Kendra Lewis", email: "newprovider@glowgo.test", phone: "",
      role: "provider", status: "active", ageConfirmed: true,
    });
    await ctx.db.insert("providerProfiles", {
      userId: pendId, businessName: "Kendra Glow", tagline: "New on the block", bio: "Esthetician, 5 years airbrush.",
      photoUrl: "", portfolio: [], licenseType: "Esthetician license", licenseNumber: "LIC-900", licenseState: "GA",
      insuranceCarrier: "Geico", insurancePolicy: "POL-900", insuranceExpiry: "2027-06-01",
      sanitationCert: "NSTPA Certified", sanitationDate: "2024-06-01", verifiedAt: undefined,
      verificationNote: "", status: "pending", rejectionReason: "", radiusKm: 20, freeRadiusKm: 5,
      perKmRateCents: 300, baseLat: 33.74, baseLng: -84.39, baseAddress: "Decatur, GA",
      providerTz: "America/New_York", bufferMinutes: 30, travelSpeedKmh: 30, payoutBank: "",
      avgRating: 0, ratingCount: 0, bookingCount: 0, strikes: 0, declineCount: 0,
    });

    const clientNames = ["Ava Mitchell", "Liam Carter", "Emma Brooks", "Noah Davis", "Olivia Grant", "Ethan Reed",
      "Sophia Wells", "Mason Cole", "Isabella Ford", "Lucas Hayes", "Mia Powell", "Elijah Stone"];
    const clientIds: any[] = [];
    for (let i = 0; i < clientNames.length; i++) {
      const [first, last] = clientNames[i].toLowerCase().split(" ");
      const uid = await ctx.db.insert("users", {
        name: clientNames[i], email: `${first}${last}@glowgo.test`, phone: `678-555-${2000 + i}`,
        role: "client", status: "active", ageConfirmed: true,
      });
      await ctx.db.insert("clientProfiles", {
        userId: uid, skinTone: String(1 + (i % 5)), glowLevel: "natural", sensitivities: "",
        defaultAddress: "Atlanta, GA", defaultLat: ATL[i % ATL.length][0], defaultLng: ATL[i % ATL.length][1],
        creditCents: 0, referralCode: `GLOW${String(i + 1).padStart(2, "0")}`, cancelCount: 0,
      });
      clientIds.push(uid);
    }

    // bookings across states (direct inserts with the real money math)
    const mkBooking = async (
      i: number, clientIdx: number, provIdx: number, dayOffset: number, status: string,
      opts: { tip?: number; started?: boolean; code?: boolean; reviewed?: boolean; cancelReason?: string; by?: string; shift?: number } = {},
    ) => {
      const p = providers[provIdx];
      const svcId = p.svcIds[0];
      const svc = SVCS[0];
      const [lat, lng] = ATL[clientIdx % ATL.length];
      const start = nextOpenStart(p.days, dayOffset);
      const math = computeBooking({ serviceCents: svc.price, addonsCents: 0, travelCents: 0, depositBp: 3000, commissionBp: 2000 });
      const bid = await ctx.db.insert("bookings", {
        ref: newRef(), clientId: clientIds[clientIdx], providerId: providerUsers[provIdx], serviceId: svcId,
        addonIds: [], status: status as any, scheduledStart: start, scheduledEnd: start + svc.dur * 60000,
        durationMinutes: svc.dur, address: "Atlanta, GA", lat, lng, notes: "Demo booking",
        clientTz: "America/New_York", distanceKm: 0, travelFeeCents: 0, servicePriceCents: svc.price,
        addonsPriceCents: 0, subtotalCents: math.subtotal, totalCents: math.total, depositCents: math.deposit,
        balanceCents: math.balance, commissionCents: math.commission, processingCents: math.processing,
        providerShareCents: 0, tipCents: opts.tip ?? 0, creditAppliedCents: 0, cancelReason: opts.cancelReason ?? "",
        cancelledBy: opts.by ?? "", balancePaid: false, balancePending: false, confirmCode: "",
        expiresAt: status === "requested" ? t + 60 * 60000 : undefined, createdAt: t - i * 60000, updatedAt: t - i * 60000,
      });
      await ctx.db.insert("payments", {
        bookingId: bid, kind: "deposit", amountCents: math.deposit, status: "succeeded",
        gateway: "dev", gatewayRef: "dev_ch_" + i, idemKey: "seed-dep-" + i, createdAt: t,
      });
      await ctx.db.insert("ledgerEntries", {
        userId: clientIds[clientIdx], bookingId: bid, kind: "deposit", amountCents: -math.deposit,
        memo: "Deposit", createdAt: t,
      });
      return { bid, math, start, svc, provIdx, clientIdx };
    };

    const nextOpenStart = (days: number[], offset: number) => {
      const et = 4 * 3600_000; // EDT approximation for the seed
      for (let d = 3 + offset; d < 20; d++) {
        const local = new Date(t + d * 24 * 3600_000);
        const dow = (new Date(local.getTime() + et * 1000).getUTCDay());
        if (days.includes(dow)) {
          return Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), 14, 0, 0) - et * 1000;
        }
      }
      return t + 5 * 24 * 3600_000;
    };

    // state spread
    const b1 = await mkBooking(0, 0, 0, 0, "requested");
    const b2 = await mkBooking(1, 1, 1, 1, "confirmed");
    const b3 = await mkBooking(2, 2, 2, 2, "in_progress", { started: true, code: true });
    await ctx.db.patch(b3.bid, { startedAt: t - 1800_000, confirmCode: newConfirmCode() });
    const b4 = await mkBooking(3, 3, 3, -2, "completed", { started: true, code: true, tip: 2000 });
    await ctx.db.patch(b4.bid, { startedAt: t - 2 * 24 * 3600_000, completedAt: t - 2 * 24 * 3600_000 + 3600_000, confirmCode: "" });
    const b5 = await mkBooking(4, 4, 4, -1, "completed", { started: true, code: true });
    await ctx.db.patch(b5.bid, { startedAt: t - 24 * 3600_000, completedAt: t - 24 * 3600_000 + 3600_000, confirmCode: "" });
    const b6 = await mkBooking(5, 5, 5, 1, "cancelled", { by: "client", cancelReason: "Changed my mind" });

    // pay completed bookings: balance + share + wallet
    for (const b of [b4, b5]) {
      const math = b.math;
      await ctx.db.insert("payments", {
        bookingId: b.bid, kind: "balance", amountCents: math.balance, status: "succeeded",
        gateway: "dev", gatewayRef: "dev_bal_" + b.bid, idemKey: "seed-bal-" + b.bid, createdAt: t,
      });
      const totalProc = math.processing + Math.round(math.balance * 0.029) + 30;
      const share = math.total - math.commission - totalProc + (b === b4 ? 2000 : 0);
      await ctx.db.patch(b.bid, { balancePaid: true, providerShareCents: share, processingCents: totalProc, status: b === b4 ? "completed" : "completed" });
      const w = await ctx.db.query("providerWallets").withIndex("by_provider", (q) => q.eq("providerId", providerUsers[b.provIdx])).first();
      if (w) await ctx.db.patch(w._id, { balanceCents: w.balanceCents + share, updatedAt: t });
      else await ctx.db.insert("providerWallets", { providerId: providerUsers[b.provIdx], balanceCents: share, heldCents: 0, updatedAt: t });
      await ctx.db.insert("ledgerEntries", { userId: providerUsers[b.provIdx], bookingId: b.bid, kind: "earning", amountCents: share, memo: "Earnings", createdAt: t });
    }
    // review on b4
    await ctx.db.insert("reviews", {
      bookingId: b4.bid, clientId: clientIds[3], providerId: providerUsers[3], rating: 5,
      title: "Absolute glow", body: "Even color, on time, great prep guidance. Booked my next one already.",
      tags: ["even color", "on time", "great prep"], status: "visible", flagged: false, reply: "", createdAt: t,
    });
    await ctx.db.patch(b4.bid, { status: "reviewed", reviewedAt: t });
    const pp4 = await ctx.db.query("providerProfiles").withIndex("by_user", (q) => q.eq("userId", providerUsers[3])).first();
    if (pp4) await ctx.db.patch(pp4._id, { avgRating: 5, ratingCount: 1, bookingCount: 1 });

    // notifications
    await ctx.db.insert("notifications", { userId: clientIds[0], kind: "booking_requested", title: "Booking sent", body: "Waiting for confirmation.", link: "/app/bookings", createdAt: t });
    await ctx.db.insert("notifications", { userId: providerUsers[0], kind: "booking_requested", title: "New booking request", body: "Ava requested Signature Glow.", link: "/provider/bookings", createdAt: t });
  },
});
