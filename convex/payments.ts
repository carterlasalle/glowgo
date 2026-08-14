import { v } from "convex/values";
import { mutation } from "./_generated/server";
import { now, processingFee, fmtMoney, notify } from "./helpers";

// Called by the Stripe webhook when a payment intent succeeds (real gateway).
export const recordGatewayCharge = mutation({
  args: {
    bookingId: v.id("bookings"),
    kind: v.string(),
    gatewayRef: v.string(),
    amountCents: v.number(),
  },
  handler: async (ctx, args) => {
    const prior = await ctx.db
      .query("payments")
      .withIndex("by_booking", (q) => q.eq("bookingId", args.bookingId))
      .filter((q) => q.and(q.eq(q.field("gatewayRef"), args.gatewayRef), q.eq(q.field("status"), "succeeded")))
      .first();
    if (prior) return; // idempotent
    const b = await ctx.db.get(args.bookingId);
    if (!b) throw new Error("Booking missing");
    await ctx.db.insert("payments", {
      bookingId: args.bookingId,
      kind: args.kind as any,
      amountCents: args.amountCents,
      status: "succeeded",
      gateway: "stripe",
      gatewayRef: args.gatewayRef,
      idemKey: args.kind + ":" + b.ref,
      createdAt: now(),
    });
    if (args.kind === "balance") {
      await ctx.db.patch(args.bookingId, { balancePaid: true, balancePending: false, updatedAt: now() });
      await ctx.db.insert("ledgerEntries", {
        userId: b.clientId,
        bookingId: args.bookingId,
        kind: "balance",
        amountCents: -b.balanceCents,
        memo: "Balance for " + b.ref,
        createdAt: now(),
      });
    }
  },
});

// Hourly retry for balance_pending bookings (S3): only works when a saved
// payment method exists; dev-mode retries are instant.
export const retryBalancePending = mutation({
  args: {},
  handler: async (ctx) => {
    const pending = await ctx.db
      .query("bookings")
      .filter((q) => q.and(q.eq(q.field("balancePending"), true), q.eq(q.field("balancePaid"), false)))
      .collect();
    for (const b of pending) {
      if (b.status !== "in_progress" && b.status !== "no_show") continue;
      // dev gateway: instant success
      const balKey = "bal:" + b.ref;
      const prior = await ctx.db.query("payments").withIndex("by_idem", (q) => q.eq("idemKey", balKey)).first();
      if (!prior) {
        await ctx.db.insert("payments", {
          bookingId: b._id,
          kind: "balance",
          amountCents: b.balanceCents,
          status: "succeeded",
          gateway: "dev",
          gatewayRef: "dev_retry_" + now().toString(36),
          idemKey: balKey,
          createdAt: now(),
        });
        await ctx.db.patch(b._id, { balancePaid: true, balancePending: false, updatedAt: now() });
        await ctx.db.insert("ledgerEntries", {
          userId: b.clientId,
          bookingId: b._id,
          kind: "balance",
          amountCents: -b.balanceCents,
          memo: "Balance (retry) for " + b.ref,
          createdAt: now(),
        });
        // credit provider
        const totalProc = b.processingCents + processingFee(b.balanceCents);
        let share = b.totalCents - b.commissionCents - totalProc;
        if (share < 0) share = 0;
        await ctx.db.patch(b._id, {
          processingCents: totalProc,
          providerShareCents: share,
          status: "completed",
          completedAt: now(),
          updatedAt: now(),
        });
        const w = await ctx.db.query("providerWallets").withIndex("by_provider", (q) => q.eq("providerId", b.providerId)).first();
        if (w) await ctx.db.patch(w._id, { balanceCents: w.balanceCents + share, updatedAt: now() });
        else
          await ctx.db.insert("providerWallets", { providerId: b.providerId, balanceCents: share, heldCents: 0, updatedAt: now() });
        await ctx.db.insert("ledgerEntries", {
          userId: b.providerId,
          bookingId: b._id,
          kind: "earning",
          amountCents: share,
          memo: "Earnings for " + b.ref,
          createdAt: now(),
        });
        await notify(ctx.db, b.clientId, "payment_retried", "Balance charged",
          "Your balance payment went through. Enjoy your glow!", `/app/bookings/${b._id}`);
      }
    }
  },
});
