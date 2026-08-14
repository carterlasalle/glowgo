# GlowGo — Mobile Spray Tan Marketplace: Design Spec v1

Status: for adversarial red-team review BEFORE build. Red-team findings fold into v2.

## 1. Product

GlowGo is a location-aware marketplace connecting **mobile spray tan providers** with **clients** who want a tan at home/office/hotel. Client books, pays a deposit, provider comes to them, client pays balance + tip, reviews.

Market gap: existing tools (Booksy, Fresha, GlossGenius, Vagaro) are salon *management* SaaS, not two-sided mobile-service marketplaces. Spray tan is a high-frequency, appointment-based, at-home service — a fit for a dedicated marketplace.

### Personas
- **Maya (client)**: 28, books from her phone before events. Fears: orange results, no-shows, awkward payment, unclear prep. Values: verified providers, before/after photos, reviews, exact arrival window, prep instructions, easy reschedule.
- **Dana (provider)**: 34, certified artist working from a car (tent + gun). Fears: dead time, no-shows eating income, late payout. Values: calendar control, travel radius limits, deposit protection, fast payout, own pricing.
- **Admin (ops)**: trust & safety, provider vetting, disputes, marketplace liquidity, fraud, payout runs.

### Core loop
search near me → provider detail (availability) → request booking (deposit charged) → provider accepts (or auto-expires) → service at client address → balance + tip charged → verified review → provider paid weekly.

## 2. Commercial model (all defaults admin-configurable)

Money is **integer cents** everywhere. No floats.

- **Platform commission**: 20% of (service + add-ons), NOT of travel fee or tip.
- **Deposit at booking**: 30% of (service + add-ons), captured at request. If provider declines → full refund automatically. Client booking hold: deposit is charged, not authorized.
- **Balance**: (service + add-ons + travel fee) − deposit. Charged at completion (client must be present; charge attempted, failure → booking marked balance_pending, client notified).
- **Tip**: optional at completion, 0–100% in $ increments, 100% to provider.
- **Payment processing**: 2.9% + $0.30 per charge, deducted from provider's net (pass-through).
- **Client cancellation**: ≥24h before start → full deposit refund. <24h → 50% refunded to client, 50% paid to provider as compensation.
- **Provider cancellation after acceptance**: client fully refunded + $15 GlowGo credit; provider gets a strike (3 strikes → review/suspension).
- **No-show**: provider waits 30 min past start; client balance charged in full; provider receives full pay (minus commission).
- **Provider payout**: weekly batch (admin runs). Net = (deposit share + balance + tip + compensation) − commission − processing fees. Provider wallet: `balance` (paid out) + `pending` (in-flight). Payouts idempotent (period keys).
- **Travel fee**: provider sets `free_radius_km` + `per_km_rate_cents` beyond it. `fee = max(0, dist_km − free_radius) × per_km_rate`, rounded to whole dollar, min $0.
- **GlowPoints**: 1 pt per $1 charged to client; 100 pts = $5 credit. **Referrals**: each side gets $10 credit when referred client completes a first booking.
- **Credits**: stored as `credit_cents` on client; applied to balance/tip, never to deposit.

## 3. Booking state machine

```
requested (deposit charged)
  ├─ provider accepts → confirmed
  ├─ provider declines → refunded_cancelled (client)
  ├─ client cancels → cancelled (+refund per policy)
  └─ auto-expire after 60 min → refunded_cancelled
confirmed → in_progress (provider starts) → completed (provider ends; balance+tip charged)
completed → reviewed (client posts review) 
confirmed → no_show (client absent) → balance charged, provider paid
any of confirmed/in_progress → disputed (client opens dispute) → admin resolves → refunded_cancelled | completed | partial_refund
```

Refunds always go through the gateway as separate refund transactions; ledger records every movement.

## 4. Scheduling engine (correctness-critical)

- Provider sets a **weekly template**: per day-of-week, start/end minutes (e.g. Tue–Sat 09:00–17:00). Optional **overrides**: date + blocked | custom window.
- Slot granularity: 15 min. A booking occupies `[start, start + service_duration + addon_durations)`.
- **Provider buffer**: default 30 min between bookings (travel/setup). **Auto travel time**: straight-line distance between consecutive booking addresses ÷ 30 km/h, min 15 min, added to buffer. Buffer configurable per provider.
- **Overlap rule**: a new booking is valid iff `[start−buffer, end+buffer)` (buffer includes computed travel) does not overlap any existing non-cancelled booking, AND the window is inside template/override availability for that date, AND start ≥ now + 2h lead time (configurable), AND provider radius covers client address.
- All times stored **UTC**; client sees local times (browser tz); booking stores `client_tz` + `provider_tz` for display. E2E uses a fixed tz.
- Provider can manually **block** slots (override kind=blocked) — e.g. personal time. Blocking a window with existing bookings: allowed only if all bookings in window are ≥24h out → auto-cancel those with full client refund + provider strike? **NO** — v1: blocks with existing bookings are rejected with a message listing the conflicting bookings (admin can force-cancel). Simpler, no surprise cancellations.

## 5. Trust & safety

- **Provider application** (required before listing): business name, bio, tagline, license/cert type + number + issuing state, liability insurance carrier + policy number + expiry, sanitation-training cert (name + date), service radius, base address (lat/lng via geocoder), portfolio (image URLs/upload slots), availability template. Status: `pending → approved | rejected(reason) | suspended`.
- **Verification badges**: `Licensed`, `Insured`, `SanitationCertified` — shown only if fields present + admin-approved (`verified_at` set). Photo/ID upload simulated (file upload stored, admin reviews).
- **Reviews**: only after `completed` booking (verified purchase). 1–5 stars + title + body + tags + optional photo. Provider may reply once. Admin can hide. Auto-flag: 1-star + certain words, or 3+ reports.
- **Reports**: booking-scoped (client↔provider) + provider profile reports. Admin queue.
- **Disputes**: client opens on booking → admin sees full context (booking, ledger, messages) → resolve: full/partial refund, side found, close.
- **Suspension**: admin suspends provider → no new bookings, future confirmed bookings auto-cancelled with full refunds; suspends client → bookings cancelled, login blocked.
- **Age gate**: 18+ required at signup (checkbox), since tanning is regulated for minors.

## 6. Search & matching

- Haversine distance. Client search radius default 25 km, max 80.
- Filters: distance, min rating, max price, service type, date (availability filter). Sort: distance | rating | price | soonest available.
- Map (Leaflet + OSM tiles, Nominatim geocode for address entry, browser geolocation with manual fallback) + list, toggleable. Custom markers: provider card popups.
- Result rows show: photo/avatar, name, rating, distance, next-available slot, price-from, badges.

## 7. Messaging & notifications

- **Booking thread** (client ↔ provider + system events). No standalone messaging (harassment control). 1 msg / 3 s rate limit; content sanitized; admin can read in dispute context.
- **Notifications**: in-app center + email stub (logs; SMTP adapter if env configured). Events: requested, accepted, declined, expired, reminder (24h + 2h before), completed, review posted, payout issued, application status, credit granted, dispute updates.

## 8. Admin (full control surface)

- Dashboard: GMV (30d), bookings (7d trend), active providers, client count, commission collected, provider earnings, conversion funnel (visits→applications→approved→first booking), charts hand-rolled SVG (no chart lib).
- Applications queue (approve/reject + reason), users (search/suspend), bookings table (all statuses, admin status override w/ audit), disputes, reports, review moderation, **payouts** (view pending, run weekly batch with preview), **settings** (all commercial knobs + expiry minutes + lead time + limits), **audit log** (who did what, when, ip).

## 9. Architecture

- **Go 1.26, stdlib net/http** (1.22+ method patterns). Deps only: `modernc.org/sqlite` (pure-Go), `golang.org/x/crypto` (bcrypt). Single static binary; migrations + templates + static embedded (`embed.FS`).
- **SQLite** (WAL, FK on, busy_timeout 5s), single writer, read replicas N/A.
- **Server-rendered** html/template + vendored HTMX for partials + vanilla JS (map, calendar, sheets, toasts, glow dial). No framework, no build step. Static assets versioned by build stamp.
- **Payments**: `pay.Gateway` interface `{Charge, Refund}`. `SimulatedGateway` (in-memory + ledger, idempotency keys) for dev/E2E; `StripeGateway` when `STRIPE_SECRET_KEY` set (test mode; real-world switch without code change).
- **Auth**: email+password, bcrypt, session cookie (HttpOnly, SameSite=Lax, 30d), CSRF (double-submit cookie), per-role middleware, ownership checks on every handler (IDOR), rate limits (auth: 5/min/IP; booking creation: 10/hour; messages: 1/3s), lockout (5 fails → 15 min). Password min 10 chars. Admin seeded via env.
- **Timezone**: store UTC; render client-local via tz meta tags; `time.Now().UTC()` single clock source.
- **Idempotency**: booking request carries client-side `idem_key` (uuid); gateway ops carry idem keys; payout runs keyed by period.

## 10. Data model (core tables)

users, sessions, client_profiles, provider_profiles, services, addons, availability_rules, avail_overrides, bookings, payments, ledger_entries, provider_wallets, payouts, reviews, messages, notifications, reports, disputes, favorites, credits, referral codes, audit_log, settings. All money columns `INTEGER cents`. Statuses as TEXT with CHECK constraints. Every table: `created_at`, most `updated_at`. Human booking ref: `GG-XXXXX`.

## 11. Design language — "Golden Hour, owned"

Avoid the cream+serif+terracotta AI default; avoid dark SaaS. Distinctive identity:

- **Palette**: ivory `#FBF6EE` base, espresso ink `#241A12`, amber glow `#F2A33C`, coral sun `#FF6B4A`, deep-plum accent `#4A2C3A` (used for depth, not purple-gradient slop), sage success `#5E8C61`. Warm gradients reserved for glow moments only.
- **Type**: Fraunces (display serif, warm, with soft optical sizing) for headlines; Outfit (geometric sans) for UI. Bundled OFL woff2, no runtime CDN.
- **Signature elements**: (1) **Glow dial** — a circular radial gauge for skin-tone selection in onboarding (fair→deep, glow levels), turns like a sun; (2) **sun-path timeline** — booking day shown as an arc of slots, sun rising through the day; (3) **glow burst** — radial ripple animation on booking success; (4) before/after slider on provider portfolio.
- **Layout**: mobile-first; client & provider apps = bottom tab bars (Home/Book, Inbox, Profile | Today/Schedule/Earnings/Inbox/Profile); admin = sidebar, data-dense, hairline rules, same type system. Cards 20px radius, soft warm shadows, chips for statuses, bottom sheets for actions, toasts, skeleton loaders, empty states with direction. Motion: subtle, reduced-motion respected, keyboard focus visible.

## 12. Testing strategy (ship-gate)

1. **Go unit** (table-driven): fee engine (deposit/commission/refund/rounding), scheduling engine (overlap incl. travel+buffer, template/override precedence, lead time), matching (haversine/radius/filters), auth (session, lockout, CSRF), wallet/payout math, gateway idempotency.
2. **Go integration** (httptest + temp sqlite): full lifecycle flows asserting DB state + ledger correctness.
3. **E2E Playwright** (Chromium, desktop + mobile viewport): client journey (signup→browse→filter→book→pay deposit→review), provider journey (apply→approved→accept→complete→earn), admin journey (approve→dashboard→payout→dispute), cancellation branches (≥24h, <24h, provider, no-show), auth guards, CSRF, IDOR spot checks, responsive checks. ~30+ specs. Seed data via `glowgo seed` (realistic city: 12 providers, services, reviews).
4. **Docs gate**: README (launchpad style), CONTRIBUTING, AGENTS, SECURITY, docs/ (ARCHITECTURE, API, RUNBOOK, DESIGN, RESEARCH).

## 13. Scope boundaries (v1 honest cuts)

In: everything above. Out (documented as v2): native iOS/Android apps (PWA-ready responsive web instead), real SMS (email stub), real ID/background checks (admin-review flow), Stripe Connect onboarding (gateway adapter + manual bank capture in payout), Apple/Google sign-in (email+password only), multi-language/i18n (English only), real-time presence (polling).

## 14. Load-bearing assumptions (red-team attack surface)

A1. Simulated gateway math + idempotency is faithful enough that Stripe swap is behavior-identical.
A2. Deposit-charged-at-request (not authorize-only) is acceptable to clients; provider-decline auto-refund is safe.
A3. UTC storage + browser-local display covers timezone correctness for v1 (single-region launch).
A4. Booking overlap rule (buffer+travel) prevents double-booking races under SQLite single-writer + per-booking transaction.
A5. 60-min provider accept window keeps marketplace liquidity without killing acceptance rates.
A6. Admin is trusted but fallible: all destructive ops are audit-logged, none are irreversible (refunds possible).
A7. The 20/30/24h/15$ defaults are sane; they are config knobs, not theology.
A8. In-app notifications + email stub is enough for launch ops.
A9. Server-rendered + HTMX + vanilla JS can deliver the "stunning mobile app" feel without a JS framework.
A10. E2E suite can deterministically cover money flows via the simulated gateway + seeded clock.

## 15. Repo layout

```
glowgo/
  go.mod  main.go
  internal/config  internal/store  internal/auth  internal/money
  internal/geo  internal/sched  internal/pay  internal/app  internal/http
  web/templates/  web/static/
  tests/e2e/  scripts/  docs/  README.md  CONTRIBUTING.md  AGENTS.md  SECURITY.md  LICENSE
```
