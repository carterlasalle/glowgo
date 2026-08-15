# ☀️ GlowGo — Mobile Spray Tan Marketplace

**Find, book, and glow.** GlowGo connects clients with vetted mobile spray-tan artists in their area — location-aware search, 15-minute slot grid, deposit-protected bookings, and a fraud-hardened completion flow.

![status](https://img.shields.io/badge/E2E-10%2F10%20green-2ea44f) ![stack](https://img.shields.io/badge/Next.js%2016-Convex-000) ![money](https://img.shields.io/badge/money-integer%20cents-6f4e37)

## 🧭 Quick nav
[Architecture](docs/ARCHITECTURE.md) · [API](docs/API.md) · [Runbook](docs/RUNBOOK.md) · [Design (red-teamed)](docs/DESIGN-v2.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md)

## The marketplace
```
client ──search──▶ providers (map + filters)
   │                    │
   └──request──▶ deposit-protected booking
                     │
        provider accept → start → issue 4-digit code
                     │
        client confirms code → balance + tip charged
                     │
               review + reply ──▶ moderation
```
Provider side: application → admin review → live, weekly availability + day-off overrides, services/addons, earnings & payouts, dispute-hold protections. Admin side: KPI dashboard, application queue, bookings oversight, disputes (password re-auth), moderation, payouts, platform settings, hash-chained audit log.

## 🧱 Stack
| Layer | Tech |
|---|---|
| Web app | Next.js 16 · Tailwind v4 · React 19 · Motion/GSAP · Leaflet |
| Backend | Convex (self-hosted) · TypeScript · ~60 functions |
| Mobile | Flutter 3.47 (client browse→book→confirm→review) |
| Marketing | Astro 5 |
| Money | Integer cents (`Math.round` half-away-from-zero) · USD |
| Payments | Simulated gateway (dev/E2E) · Stripe adapter on env key |
| Tests | Playwright E2E (10/10) · Flutter widget tests |

## ▶️ Run it
```bash
./scripts/start-dev.sh        # Convex local backend (:3210/:3211) + web dev
cd apps/web && npx next build && PORT=3100 npx next start
python3 tests/e2e/glowgo_e2e.py   # reseeds + runs the full 10-check suite
```
Demo accounts (seeded): `provider1@glowgo.test` / `Password123` · `admin@glowgo.app` / `Admin!23456`.

## 🔐 Security posture (red-team hardened)
Client confirmation codes (no unilateral provider completion) · evidence-required no-shows · server-generated idempotency keys · dispute-hold on payouts · admin re-auth before money actions · hash-chained audit log · IDOR-guarded queries (E2E-verified) · rate limits + session handling.

See [docs/DESIGN-v2.md](docs/DESIGN-v2.md) for the findings→fixes audit table.

## 🧪 Test status
`10/10` E2E checks green, verified across consecutive runs: landing · public search · signup · booking flow · accept→code→confirm→pay→review · cancel/refund · auth guards · IDOR · provider application→approve · admin ops.
