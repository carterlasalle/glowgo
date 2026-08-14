import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { auth } from "./auth";

const http = httpRouter();

// Convex Auth routes (sign in / sign out / callbacks)
auth.addHttpRoutes(http);

// Stripe webhook: confirm payments + surface chargebacks (real gateway path).
// In dev mode (no STRIPE key) the webhook is not used; the dev gateway is instant.
http.route({
  path: "/stripe-webhook",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret) return new Response("webhook not configured", { status: 400 });
    const signature = request.headers.get("stripe-signature") ?? "";
    const body = await request.text();
    const Stripe = await import("stripe");
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY ?? "");
    let event;
    try {
      event = stripe.webhooks.constructEvent(body, signature, secret);
    } catch (e: any) {
      return new Response(`signature error: ${e.message}`, { status: 400 });
    }
    if (event.type === "payment_intent.succeeded") {
      const pi = event.data.object as any;
      const { bookingId, kind } = pi.metadata ?? {};
      if (bookingId && kind) {
        const booking = await ctx.runQuery("queries:bookingByIdRaw", { bookingId });
        // mark the payment succeeded
        await ctx.runMutation("payments:recordGatewayCharge", {
          bookingId,
          kind,
          gatewayRef: pi.id,
          amountCents: pi.amount,
        });
      }
    }
    if (event.type === "charge.dispute.created") {
      const charge = event.data.object as any;
      const pi = charge.payment_intent;
      const intent = await stripe.paymentIntents.retrieve(pi);
      const bookingId = intent.metadata?.bookingId;
      if (bookingId) {
        await ctx.runMutation("admin:openDispute", {
          bookingId,
          reason: "Chargeback filed with the bank",
        });
      }
    }
    return new Response("ok", { status: 200 });
  }),
});

// geocode proxy (Nominatim is CORS-blocked from browsers; free + keyless)
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};
http.route({
  path: "/geocode",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const url = new URL(request.url);
    const q = url.searchParams.get("q") ?? "";
    if (!q) return new Response("missing q", { status: 400, headers: corsHeaders });
    const res = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=json&limit=1`, {
      headers: { "User-Agent": "GlowGo/1.0 (ops@glowgo.app)", "Accept-Language": "en" },
    });
    if (!res.ok) return new Response("geocode failed", { status: 502, headers: corsHeaders });
    const data: any[] = await res.json();
    if (data.length === 0) return new Response(JSON.stringify({ error: "not found" }), { status: 404, headers: corsHeaders });
    return new Response(
      JSON.stringify({ lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon), display: data[0].display_name }),
      { headers: { "Content-Type": "application/json", ...corsHeaders } },
    );
  }),
});
http.route({
  path: "/geocode",
  method: "OPTIONS",
  handler: httpAction(async () => new Response(null, { status: 204, headers: corsHeaders })),
});

export default http;
