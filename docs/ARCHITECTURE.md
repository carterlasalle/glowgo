# GlowGo Architecture

## Overview
GlowGo is a location-aware marketplace connecting mobile spray-tan artists with clients. Single-region launch (Atlanta demo data), English-only, email+password auth.

```
┌──────────────┐   ┌──────────────┐   ┌──────────────┐
│  apps/web    │   │ apps/mobile  │   │  apps/site   │
│  Next.js 16  │   │  Flutter     │   │  Astro       │
│  (client/    │   │  (client     │   │  (marketing) │
│   provider/  │   │   browse→    │   │              │
│   admin)     │   │   book→pay)  │   │              │
└──────┬───────┘   └──────┬───────┘   └──────┬───────┘
       │  queries/mutations (HTTP)           │
       ▼                                     ▼
┌─────────────────────────────────────────────────────┐
│  Convex backend (self-hosted, 127.0.0.1:3210/3211)  │
│  auth · booking engine · availability · payments    │
│  payouts · social · admin · audit (hash-chained)    │
│  SQLite storage (local) · Stripe adapter (prod)     │
└─────────────────────────────────────────────────────┘
```

## Domain model (core tables)
| Table | Purpose |
|---|---|
| users | Auth-extension user (role: client/provider/admin) |
| clientProfiles | Skin type, points, referral code, cancel count |
| providerProfiles | License/insurance/sanitation, radius, tz, badges, status |
| services / addons | Catalog with prices (cents) + durations |
| availabilityRules / availOverrides | Weekly template + day offs, provider tz |
| bookings | The state machine (below) + money columns |
| payments | Deposit/balance/tip/refund rows, idempotent (`idemKey`) |
| providerWallets / ledgerEntries / payouts | Earnings + payout batches |
| reviews / messages / notifications / reports / disputes | Social + ops |
| auditLog | Hash-chained, tamper-evident |

## Booking state machine
```
requested ──provider accept──▶ confirmed ──start──▶ in_progress
   │  (60 min auto-expire)        │                    │
   │                              │              issue code
   │                              │                    │
   ▼                              ▼                    ▼
cancelled (refund per policy)  no_show (evidence)   client confirm code
                                                        │
                                                     completed ──▶ reviewed
                                                        │
                                                     disputed (hold)
```

## Money model
- All money is **integer cents**. `computeBooking` (convex/helpers.ts):
  `total = service + addons + travelFee − credit`; `deposit = total × deposit_bp`; `commission = (service+addons) × commission_bp`; `providerShare = total − commission − processing`; tip added at confirmation.
- Cancellation: client ≥24h → full deposit refund; <24h → 50% refund + provider compensation; tiny-deposit rule keeps the client whole.
- Disputes: provider share moves to `held_cents`; resolution absorbs or refunds.

## Availability engine
15-minute grid, 14-day horizon, travel-time buffers, provider-tz interpretation (`availability.ts`). Slots enforce a 2h lead time and exclude conflicts with existing bookings (unique-slot backstop + server idempotency keys).

## Auth & identity
Convex Auth (Password provider) + JWT signing (server-side env keys). JWTs carry no email claim — the `sub` is `<userId>|<sessionId>`, resolved via `getUser(ctx)`.

## Web app structure
- `apps/web/src/app/app/*` — client flows; `provider/*` — artist app; `admin/*` — ops console.
- Mutations go over HTTP (`useHttpMutation`) because the WS mutation path on the self-hosted backend doesn't reliably attach identity (frame-capture verified).
- Design system: Tailwind v4 Golden-Hour tokens (ivory/espresso/amber/coral) + Fraunces display + component primitives in `components/ui.tsx`.

## Security
See SECURITY.md + docs/DESIGN-v2.md. Key invariants: server-generated idempotency keys, confirm-code completion, dispute-hold payouts, admin re-auth, hash-chained audit, ownership checks on all booking queries.
