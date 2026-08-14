# GlowGo — Security / Trust / Fraud Red-Team Findings

**Source of truth:** `docs/DESIGN.md` (Design Spec v1, 144 lines, pre-build adversarial review).
**Date:** 2026-08-14
**Scope:** Security, trust, and fraud review from the perspective of a malicious client, malicious provider, unprivileged attacker, and (finally) a malicious/compromised admin. Nothing outside the spec was assumed to exist; features not in the spec are not attacked. Money-losing gaps that the spec explicitly cuts are flagged where they intersect in-scope flows.
**Method:** Line-by-line attack of the commercial model (§2), state machine (§3), scheduling (§4), trust & safety (§5), admin surface (§8), architecture/auth (§9), and load-bearing assumptions (§14). Findings ranked kill-shots first.

## Severity summary

| # | Severity | Finding |
|---|----------|---------|
| 1 | CRITICAL | Provider can collect full payment without performing the service (unilateral completion + tip self-entry) |
| 2 | CRITICAL | No-show is a unilateral, evidence-free charge and is not disputeable |
| 3 | CRITICAL | No saved payment method + `balance_pending` dead-end → ghost-client fraud |
| 4 | CRITICAL | Post-payout refunds and Stripe chargebacks are unaccounted money (no clawback) |
| 5 | HIGH | Admin account takeover: no MFA, 30-day session, single password |
| 6 | HIGH | Unchecked admin money power: no dual control, tamperable audit log |
| 7 | HIGH | Stored XSS via provider-controlled content (Leaflet popups / HTMX partials) |
| 8 | HIGH | Booking-spam calendar DoS + rate-limit gaps (XFF bypass; missing limits) |
| 9 | HIGH | Sybil accounts: verified-review fraud + referral/GlowPoints farming (no email verification) |
| 10 | HIGH | CSRF on state-changing endpoints + session fixation |
| 11 | HIGH | IDOR: ownership checks only "spot-checked"; guessable booking refs; wallet/payout exposure |
| 12 | MEDIUM | Completion-time charges can exceed booking-time agreement (no price snapshot; address spoofing) |
| 13 | MEDIUM | Off-platform baiting / disintermediation via booking threads |
| 14 | MEDIUM | Simulated gateway fail-open in production + A1/A10 sim-fidelity risk |

---

## 1. CRITICAL — Provider can collect full payment without performing the service (unilateral completion + tip self-entry)

**Attack scenario (malicious provider, no special powers):**
The provider accepts a booking the instant it lands, POSTs `in_progress`, then POSTs `completed` — possibly minutes later, possibly from home. Per §3, `confirmed → in_progress → completed` is driven entirely by the provider's clicks; nothing requires the client to confirm the service happened. On `completed`, the balance `(service + add-ons + travel) − deposit` is charged and the provider collects deposit share + balance − commission − fees. The tip ("optional at completion, 0–100% in $ increments, 100% to provider") is presumably entered at completion — if entered on the provider's device, the provider can add a 100% tip and collect it. The client only discovers the charge afterwards; recourse is a dispute that an admin must adjudicate with zero evidence (no GPS check-in, no photo, no client-side confirmation, no proof of arrival). Repeatable across every booking the provider can get accepted. Variant: mark `no_show` instead (see Finding 2) — the provider is paid in full either way, and the only difference is whether the client was home to object.

**Spec section/assumption broken:** §3 state machine (completion requires no service evidence); §2 balance/tip rules ("charged at completion (client must be present)" — presence is unverifiable); §5 disputes (post-hoc, evidence-free adjudication); A2 ("deposit-charged-at-request is acceptable") and A6 (disputes assumed to be resolvable).

**Required fix:**
- Completion requires a **client-side confirmation**: provider shows a 4–6 digit completion code; the client types it into their own device (or taps "Confirm service done" in the client app). Balance charge fires only after client confirmation.
- Provider "arrived" event requires **GPS check-in inside a geofence** of the service address, timestamped.
- Tip amount is entered and **confirmed on the client's device**, itemized, and only then charged.
- **Payout hold**: a provider's payout for a booking is held until the dispute window (e.g., 72h / 7 days) passes dispute-free.
- All state transitions are compare-and-set (`UPDATE … WHERE status='confirmed'`) inside a single write transaction so concurrent transitions can't both succeed.

---

## 2. CRITICAL — No-show is a unilateral, evidence-free charge and is not disputeable

**Attack scenario:**
§3: `confirmed → no_show (client absent) → balance charged, provider paid`. Two exploitable directions:

- *Provider-side:* Provider accepts, waits until start time, immediately marks `no_show` (the "waits 30 min past start" rule is unenforceable — nothing records dwell time, location, or evidence). The client's balance is charged in full and the provider is paid. A client who WAS present is charged anyway.
- *Spec bug — no dispute path:* The state machine only allows `any of confirmed/in_progress → disputed`. `no_show` is **not** disputeable. A wrongly no-showed client has no in-app recourse at all. Conversely a genuinely absent client who wants to dodge the charge races to open a dispute from `confirmed` at start time, and the admin must rule with no evidence from either side.

Both directions are word-vs-word; money moves on one party's single click.

**Spec section/assumption broken:** §3 `no_show` edges (missing `no_show → disputed`); §2 no-show rule (30-min wait unverifiable); §5 dispute scope (no_show evidence undefined); A2.

**Required fix:**
- `no_show` requires an **evidence bundle**: GPS check-in at the service address + minimum 30-minute geofence dwell (timestamps) + timestamped photo of the door/context. No bundle → no no-show charge.
- Add the `no_show → disputed` edge; keep the client's balance charge refundable until the dispute window closes.
- **Client-side grace**: at start time, notify the client "provider has arrived — confirm you're ready" with a 15-minute response window; no response logs both sides' state as evidence.
- Hold the no-show payout until the dispute window passes.
- Compare-and-set state transitions (see Finding 1 fix).

---

## 3. CRITICAL — No saved payment method + `balance_pending` dead-end → ghost-client fraud

**Attack scenario (malicious client):**
Deposit (30%) is *charged* at request — the client pays it with a real card, so booking succeeds. Provider performs the service. At completion, the client's card declines: the client used a prepaid card loaded with exactly the deposit, or froze the card between booking and completion. The balance charge fails → booking marked `balance_pending`, client "notified". That's the end of the spec: **no retry, no deadline, no saved payment method, no auto-escalation to dispute, no provider compensation**. The client ghosts; the provider did the work for 30% minus 20% commission minus gateway fees (≈ 24% of service value); repeatable daily against many providers. §9's gateway interface is `{Charge, Refund}` only — there is no tokenized payment method on file, no server-side ability to charge the client later, and no capture-on-hold model, so the 70% tail is unprotected by design. The spec's own A2 acknowledges the deposit is charged, not authorized — but provides no answer for the remainder.

**Spec section/assumption broken:** §2 balance rule; §3 `balance_pending` (terminal state with no timeout); §9 `pay.Gateway` interface (no saved-PM, no retry, no webhooks); A2.

**Required fix:**
- **Tokenize and store the client's payment method at booking** (Stripe Customer + PaymentMethod). The balance is then chargeable server-side at completion; the client need not be present with a card.
- Better: **authorize the full amount at booking (hold)** and capture only the balance portion at completion, releasing the hold on cancellation — this also removes the float risk of charge-at-request.
- Retry the balance with backoff (e.g., 3 attempts over 7 days); after N failures **auto-open a dispute** with full context, and exclude unpaid `balance_pending` bookings from provider payout until settled.
- Define explicitly who eats an uncollectible balance (escrow/insurance/chargeback fund), and cap how many `balance_pending` bookings a client may accumulate before booking is blocked.

---

## 4. CRITICAL — Post-payout refunds and Stripe chargebacks are unaccounted money (no clawback)

**Attack scenario:**
Weekly payout runs Monday. A dispute opened Sunday resolves Wednesday in the client's favor → refund must issue, but the provider was already paid the full net. Nothing in §2/§3/§8 defines the mechanics: no negative-wallet, no "refund debited from next payout", no per-booking payout line items that can be reversed. The refund silently comes out of GlowGo's operating balance. Worse — **collusion double-dip**: a provider and a fake client split a booking; the provider collects the weekly payout, then the fake client disputes (or cancels-then-disputes) and the "refund" is paid out again to the client. The provider already got paid *and* the colluding client gets a refund. Additionally, real **Stripe chargebacks** (client disputes the deposit with their bank) are entirely out of scope: the gateway interface has no chargeback/dispute event, there are no webhooks, no ledger entries, no reconciliation — a chargeback debits the platform balance with zero process, and the A6 claim that "none are irreversible" is false once money has left the platform.

**Spec section/assumption broken:** §2 payout; §3 `disputed` resolution timing vs. payout; §8 payouts ("idempotent (period keys)" only prevents double-running the same period — not post-hoc reversals); §9 `pay.Gateway` interface (Charge/Refund only); A6.

**Required fix:**
- **Per-booking payout line items** and a **negative provider wallet**: any refund after payout debits the provider's wallet and nets against the next payout; if insufficient, carry the debt and suspend the provider above a threshold.
- Hold payouts of disputed/in-flight bookings until resolution (or escrow a share).
- Add `Chargeback`/`Dispute` events to the gateway interface, verified Stripe webhooks, ledger entries for chargebacks, and a refund-priority policy (chargebacks first).
- Unit/integration tests covering dispute-resolves-after-payout for both gateway implementations.

---

## 5. HIGH — Admin account takeover: no MFA, 30-day session, single password

**Attack scenario:**
The admin is "seeded via env" and logs in with email+password like any user. No MFA/TOTP, no hardware key, no IP allowlist, no separate short-lived admin session; session cookie is 30 days with no idle timeout. The admin password is a single point of failure: phishing, password reuse from a credential breach, or the env seed leaking (CI configs, deployment manifests, logs) → full platform compromise. With admin access an attacker can: run payout batches on demand, override any booking to `completed`/`no_show` (creating money), issue arbitrary refunds, zero the commission in settings, approve fake provider applications (selling badges), suspend competitors, and read every client address, license number, insurance policy, and message thread. A stolen admin cookie works for a month.

**Spec section/assumption broken:** §8 admin surface; §9 auth ("email+password, bcrypt, session cookie … 30d"); A6 (admin is "trusted but fallible" — *compromised* is a different risk class).

**Required fix:**
- Mandatory **TOTP MFA** for admin login.
- **Separate admin session cookie** with a short TTL (≤8h) + idle timeout + **re-authentication for money-moving actions** (payout run, refunds, status overrides).
- Optional IP allowlist for the admin surface; alerting on admin login/lockout.
- Admin env seed: force rotation at first login, never echo it in logs or startup output, never render it in the admin UI.
- Treat the admin session like the money it controls: same hardening as Finding 10/11 fixes.

---

## 6. HIGH — Unchecked admin money power: no dual control, tamperable audit log

**Attack scenario (malicious or compromised admin):**
The admin can: override any booking to `completed`/`no_show` (triggers balance charge + provider payout — money created from nothing), run the weekly payout any time, issue arbitrary refunds, force-cancel bookings, and flip every commercial knob (commission 0%, deposit 0%, referral credit $1,000). A6 claims all destructive ops are audit-logged and none irreversible — but:
- The **audit log is a plain table** ("who did what, when, ip"): nothing makes it append-only or tamper-evident; no stated prohibition on in-app or DB edits, and no before/after values, so "what changed" is unrecoverable.
- "None are irreversible" is false once a payout ran (Finding 4).
- **No dual control or thresholds**: one admin can alone run a payout or issue a large refund; a single compromised session (Finding 5) moves money undetected until someone notices.

**Spec section/assumption broken:** §8 (status override "w/ audit", payouts, settings); A6.

**Required fix:**
- **Append-only, hash-chained audit log**: every entry stores the previous entry's hash; verify the chain on read; no in-app endpoint may update/delete audit rows; store before/after JSON for every mutation (settings, overrides, refunds, payouts).
- **Dual control**: payout runs and refunds above a threshold require a second admin approval; a mandatory typed reason (logged with IP) for any money-moving op.
- Payout preview must recompute from booking snapshots (Finding 12) and require explicit confirmation with the period key.
- Settings changes must not retroactively alter booked economics: capture commission/deposit/credit terms per booking at creation.

---

## 7. HIGH — Stored XSS via provider-controlled content (Leaflet popups / HTMX partials)

**Attack scenario (malicious provider):**
Provider-controlled fields — business name, tagline, bio, service names, add-on names, review titles/bodies, portfolio captions — flow into multiple render paths: Leaflet map marker popups (popups are HTML by default; the spec's "vanilla JS" builds them client-side, bypassing `html/template` auto-escaping entirely), HTMX partials (any partial that injects provider data), search result cards, and admin screens (review moderation renders provider content). A provider registers a business name like `<img src=x onerror="fetch('/admin/payouts',{method:'POST'})">`. If any sink is unescaped, the payload executes in every client's browser — and in the **admin's browser** when they open the moderation queue or dashboard — letting the attacker perform authenticated actions as the victim (change email/password, book/cancel, approve applications, run payouts). The session cookie being HttpOnly doesn't help: XSS doesn't need the cookie, it just issues requests from the victim's session. Error handling is unspecified — SQL errors or stack traces rendered to users would also leak internals.

**Spec section/assumption broken:** §6 map ("custom markers: provider card popups"); §9 (html/template + "vanilla JS"); §5 provider content fields; §8 admin moderation UI; no error-page policy anywhere in the spec.

**Required fix:**
- Treat ALL user-generated content as untrusted at every sink: use Leaflet's text-only popup API or escape before `innerHTML`; never use `template.HTML` for user data; use `textContent` for JS-built DOM.
- **CSP header** (no `unsafe-inline`) on all pages.
- Inventory every injection point (templates, partials, JS-built DOM, popups, notifications, admin screens) with a test asserting no raw HTML reaches the DOM.
- Server-side input sanitization as defense-in-depth; generic 500 error page in prod with no stack traces or SQL detail.
- Keep the CSRF double-submit cookie HttpOnly (it must not be JS-readable, or XSS trivially forges tokens — see Finding 10).

---

## 8. HIGH — Booking-spam calendar DoS + rate-limit gaps (XFF bypass; missing limits)

**Attack scenario A — calendar denial-of-service:**
Booking creation is limited to 10/hour *per client*, but registration is unlimited and unverified (Finding 9). A malicious provider registers a handful of fake client accounts and each books the victim provider's entire weekly template with real deposit charges: 6 accounts × 10 bookings/hour = 60 slots held. Each hold lives up to 60 minutes (auto-expire) or until the client cancels ≥24h out (full refund). The victim's calendar shows no availability; real clients cannot book; the victim loses a week of revenue. The attacker's float cost is only the gateway charges — deposits are fully refunded. A single malicious client can run the same attack on any provider they dislike, hour after hour, all week. The 2h lead time doesn't help (the attacker books 2h+ out).

**Attack scenario B — rate-limit bypass and gaps:**
- Limits are keyed per-IP ("auth: 5/min/IP", "booking creation: 10/hour"). If the app reads `X-Forwarded-For` without being strictly behind one trusted reverse proxy that strips it, an attacker spoofs the header and rotates identity to bypass every IP-based limit.
- **No rate limits at all** on: registration (sybil enabler), review posting (review flooding), report submission (report-bombing a provider into the auto-flag path at 3+ reports), dispute opening (flooding the admin queue and stalling everyone's payout holds), and geocoding (unthrottled client autocomplete hammers Nominatim ~1 req/s ToS → server IP banned, breaking search for everyone).

**Spec section/assumption broken:** §4 overlap/lead-time rules (no outstanding-request cap); §9 rate limits (auth/booking/messages only); §5 reports/reviews; §6 Nominatim geocoding; A4 (overlap correctness claimed by SQLite single-writer — only holds if check+insert is one write transaction).

**Required fix:**
- Cap **concurrent outstanding requests** per client (e.g., 3) and per client–provider pair (1).
- Make spam costly: non-refundable gateway/processing fee on cancellations inside some window; require a verified phone or email before booking is allowed.
- Never trust `X-Forwarded-For` unless set by the single known proxy — key rate limits on the peer IP.
- Add limits: registration (per-IP + per-email), reviews (5/day), reports (3/day), disputes (2/week), geocoder proxied server-side with caching and ≤1 req/s.
- A4 implementation guard: overlap check + insert in a single write transaction; `SQLITE_BUSY` → retry with re-check, never insert without re-check.

---

## 9. HIGH — Sybil accounts: verified-review fraud + referral/GlowPoints farming (no email verification)

**Attack scenario (malicious provider + fake clients):**
Email is a stub (logged, optionally SMTP) — **no verification**, no device/phone signal, registration unlimited. A malicious provider creates K fake client accounts, books their own cheapest service, "completes" it (see Finding 1), and:
- Posts glowing **5-star "verified purchase" reviews** — §5 verification is "completed booking", not "real human". K accounts = K permanent 5-star reviews.
- Farms the **referral bonus**: each fake referred client's first completed booking pays $10 credit to the referrer AND $10 to the referred account — a ring of N accounts yields N×$10 both directions.
- Farms **GlowPoints** (1 pt/$1 charged; 100 pts = $5 credit; credit usable on balance/tip): points accrue at charge time, not at settlement.
- **Review-bombs a competitor**: fake client books the rival, completes (real money), posts a 1-star, then disputes and claws part of the money back. The 1-star damage is permanent; the refund costs the platform and the victim provider time.
- **Refund-gaming**: if points/credits are granted at charge time and not clawed back when the booking is refunded/cancelled (e.g., cancel ≥24h → full deposit refund), the client keeps points earned on money that came back = free credits, cycled into balance/tip of the next booking.

**Spec section/assumption broken:** §5 reviews (booking-verified, not identity-verified); §2 referrals/GlowPoints (no settlement-based vesting, no clawback); §7 email stub; §9 (no registration limit); A8.

**Required fix:**
- Real **email verification** (the SMTP adapter; the log stub must not count as verified) + registration rate limits + device/IP fingerprinting; detect account networks (shared IP/device across provider & clients).
- Review eligibility: **one review per (client, provider)** unique constraint; minimum booking value; reviews on disputed/refunded bookings hidden or flagged; reviews from accounts with <3 completed bookings weighted/reviewed.
- Referral credit vests only after the referred booking is completed, **non-disputed, past the refund window** — and is **clawed back** if the booking is later refunded.
- GlowPoints accrue only on settled amounts and are clawed back on refunds/cancellations.
- Cap credits/points per account; credits expire.

---

## 10. HIGH — CSRF on state-changing endpoints + session fixation

**Attack scenario:**
- **GET mutations:** If any state-changing action is reachable via GET — cancel/accept booking, mark complete, run payout, admin overrides (HTMX `hx-get` partials or plain links are the risk) — SameSite=Lax still sends cookies on top-level GET navigations, so `<img src="/bookings/123/cancel">` or a link in a forum/email executes the action in the victim's session. The spec never states that all mutations are POST-only.
- **Double-submit cookie weaknesses:** the CSRF cookie must be HttpOnly and compared in constant time; if it is JS-readable (or if any endpoint omits the comparison), the protection is decorative. Cookie-tossing from a sibling domain applies if the app ever serves on a parent domain with subdomains.
- **Login CSRF / fixation:** sessions are 30d; the spec never says the session ID is **rotated at login** or on role change. If the pre-login session ID is accepted post-login, an attacker who can plant a cookie (subdomain injection, XSS, or a crafted link that sets it) fixes the victim's session and shares it after login. No server-side logout invalidation is specified.

**Spec section/assumption broken:** §9 auth (CSRF double-submit; session 30d; no rotation); §8 admin actions; §3 booking transitions; §12 tests (CSRF listed, but GET-mutation and fixation cases unspecified).

**Required fix:**
- **All mutations strictly POST/DELETE** (method-pattern routing, 405 on GET); every form and HTMX request carries a CSRF token.
- `SameSite=Strict` on the session cookie; CSRF cookie HttpOnly + constant-time comparison + Origin/Referer check.
- **Rotate the session ID at login and on role change**; logout invalidates server-side; cap concurrent sessions per user.
- Short admin session + re-auth for money ops (Finding 5).

---

## 11. HIGH — IDOR: ownership checks only "spot-checked"; guessable booking refs; wallet/payout exposure

**Attack scenario:**
§9 promises "ownership checks on every handler (IDOR)" and §12 covers "IDOR spot checks" in E2E — a handful of cases, not a guarantee. Concrete enumeration targets:
- Booking detail/cancel endpoints by numeric ID or the human ref `GG-XXXXX` (5 chars ≈ 62⁵ ≈ 916M — brute-forceable at modest rates; no rate limit on GETs specified).
- Provider **earnings/wallet/payout views**: read another provider's revenue, or the payout preview list — one missing middleware check on an admin-preview route exposes GMV plus every provider's financials and PII.
- Message threads (read another pair's conversation), notifications (leak booking refs and addresses), favorites, referral codes/credits (redeem into own account), disputes (read another client's dispute evidence).
- Admin routes: a single unguarded dashboard/API endpoint exposes the whole user DB — addresses, license/insurance numbers, ledger.
The spec *states* the requirement; the red-team point is that "spot checks" are not a security control, and the money/PII endpoints above are exactly where a missed check is catastrophic.

**Spec section/assumption broken:** §9 (per-role middleware, ownership checks); §12 ("IDOR spot checks"); §10 (sensitive columns); A6 (admin data).

**Required fix:**
- A **systematic route × role authorization matrix**, enforced by table-driven tests for every handler (client can't touch another client's bookings; provider can't touch another provider's wallet/payouts; only admin reaches payout/admin surfaces). E2E spot checks are samples, not coverage.
- Every handler resolves the resource **and** asserts ownership in one query (`WHERE id=? AND owner_id=session.user_id`), making a missing check a reviewable pattern; no ID in a URL is a trust anchor.
- Rate-limit GET detail endpoints (blocks ref brute-force).
- Admin middleware on the whole admin route group, tested with a non-admin session.
- Never render financials or PII in any list view the actor doesn't own (payout preview = admin-only, verified by test).

---

## 12. MEDIUM — Completion-time charges can exceed booking-time agreement (no price snapshot; address spoofing)

**Attack scenario:**
- **Price inflation:** Balance = (service + add-ons + travel) − deposit, computed at completion. If prices are read from the live catalog at completion instead of snapshotted at booking, a provider can raise the service price (or add add-ons) between accept and completion → the client is charged more than the amount shown when they booked, with no re-confirmation before the charge fires.
- **Travel-fee / radius evasion:** The travel fee (`max(0, dist − free_radius) × per_km_rate`, "rounded to whole dollar") is computed from the client's geocoded address at booking, and the radius rule ("provider radius covers client address") is checked against it. A malicious client enters an address inside the free radius / inside the radius check (a cafe 2 km away) and then sends the real address — 35 km away — via the booking thread. Travel fee dodged, radius check bypassed, provider drives 33 km for free with no mechanism to charge the delta at completion.
- Rounding: "rounded to whole dollar" doesn't pin the rounding mode; at scale, rounding direction on every travel fee matters for cents-exact ledgers (A1/A7 fee engine).

**Spec section/assumption broken:** §2 balance + travel fee; §4 radius rule; §6 geocoding; A1/A7 (fee engine correctness); Finding 1's "no re-confirmation of final amount".

**Required fix:**
- **Snapshot at booking creation**: service price, add-ons, travel fee, commission %, deposit % — the completion charge is computed only from the snapshot; later price edits never affect existing bookings.
- The client **approves the itemized final amount** (balance + tip) on their own device before the charge fires (also fixes Finding 1).
- Provider confirms the **actual service address via GPS at arrival**; if it differs from the booked address, recompute the travel fee with client consent or allow the provider to decline.
- Pin the rounding mode (e.g., half-up to the whole dollar) in the fee engine spec and tests.

---

## 13. MEDIUM — Off-platform baiting / disintermediation via booking threads

**Attack scenario (malicious provider):**
The provider messages the client in the booking thread right after acceptance: "For future appointments book me directly — WhatsApp <number>, you save 20%." The client loses deposit protection, the $15 cancellation credit, verified-provider vetting, dispute recourse (the direct deal is a private cash arrangement), and insurance enforcement. The platform loses 20% commission on every future booking, and the provider can even push the client to cancel the current booking <24h (provider still collects the 50% cancel compensation) and re-book direct. The messaging section has only a 1 msg/3s rate limit and "content sanitized" — no content policy, no pattern detection (phone numbers, URLs, "direct"/"cash"), no penalties. Harassment variant: provider injects the client's own phone number into the thread to pressure them or undermine platform trust.

**Spec section/assumption broken:** §7 messaging (rate limit + sanitization only); §2 commission model; §5 trust & safety (vetting/recourse bypassed); no enforcement/strike provision.

**Required fix:**
- Pattern detection on messages (phone numbers, URLs, off-platform keywords) → flag to admin, block until the booking is confirmed, or warn the client inline.
- Explicit ToS clause + strike system for off-platform solicitation, tied into the existing 3-strike suspension.
- Client-side UX: "stay on platform to keep your protections" notice when a provider attempts it.
- Only the *client* may share contact info through the platform, so providers never need to.

---

## 14. MEDIUM — Simulated gateway fail-open in production + A1/A10 sim-fidelity risk

**Attack/risk scenario:**
Gateway selection is "SimulatedGateway for dev/E2E; StripeGateway when STRIPE_SECRET_KEY set". If the env var is absent or mistyped in production, the app **silently runs the simulated gateway**: every charge/refund is in-memory fake money, deposits are never really captured, and weekly payouts "run" against the fake ledger. One deployment mistake (or env tampering in CI) turns the marketplace into a free-money simulation — clients "charged" nothing, providers "paid" nothing real, and the platform discovers it weeks later. The failure is **fail-open with no boot-time check, no mode indicator, no health signal**. Related (A1/A10): E2E exercises money flows only against the sim, so the claim that "the Stripe swap is behavior-identical" (A1) is untested for partial refunds, fee refunds, decimal/currency handling, and idempotency semantics — a divergence would only surface after going live.

**Spec section/assumption broken:** §9 `pay.Gateway` interface selection; A1; A10.

**Required fix:**
- Explicit `GATEWAY_MODE=sim|stripe` config; in production mode, **refuse to boot** (or refuse to create bookings/payouts) unless Stripe is configured and a live-mode test charge passes.
- Display gateway mode on the admin dashboard and a health endpoint; CI check preventing prod builds in sim mode.
- Contract tests: run the same money-flow suite against both SimulatedGateway and Stripe test mode with a shared assertion harness, so A1 is verified rather than assumed.
