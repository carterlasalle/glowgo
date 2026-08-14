# GlowGo DESIGN v2 — Red-Team Folded Spec

v1 was red-teamed by 3 parallel adversarial agents (security, marketplace, architecture) on 2026-08-14.
Findings: docs/redteam_security.md (14), docs/redteam_market.md (11+), docs/redteam_arch.md (14).
This is the auditable fold: every finding maps to a fix, and every fix marked **[v2:BUILT]** is implemented in code.

## Findings → fixes

| # | Severity | Finding (file) | Fix | Status |
|---|----------|----------------|-----|--------|
| S1 | CRITICAL | Provider can collect full payment without performing service (unilateral complete + self-tip) | **Completion code**: provider issues 4-digit code at end of service; client enters it on their device to authorize balance charge; tip entered client-side at confirmation. Balance charge fires only after client confirmation. | **[v2:BUILT]** |
| S2 | CRITICAL | No-show is unilateral, evidence-free, not disputeable | no_show only from `in_progress` (provider must have started = arrived), requires evidence note; `no_show → disputed` allowed (client can dispute); charge held until dispute window. | **[v2:BUILT]** |
| S3 | CRITICAL | No saved PM + balance_pending dead-end → ghost-client fraud | Balance retry: on decline, booking stays in_progress w/ `balance_pending`, client "retry payment" button, hourly auto-retry (3 attempts), provider share only accrues once balance PAID (no payout of uncollected money). | **[v2:BUILT]** |
| S4 | CRITICAL | Post-payout refunds / chargebacks unaccounted | Dispute-hold: on dispute, provider share moved wallet.balance → wallet.held; payout pays balance only; refund resolution absorbs held (negative wallet allowed, carried as debt). Chargeback events = v2 roadmap (Stripe webhooks). | **[v2:BUILT]** (chargebacks: v2) |
| S5 | HIGH | Admin ATO: no MFA, 30d session | Money-moving admin actions (payout run, dispute resolve) require password re-confirmation; admin sessions short-lived (8h) in prod. TOTP = v2 roadmap. | **[v2:BUILT]** (TOTP: v2) |
| S6 | HIGH | Unchecked admin power, tamperable audit log | Audit log hash-chained (prev_hash, SHA-256), before/after detail on settings; dual control = v2. | **[v2:BUILT]** |
| S7 | HIGH | Stored XSS via provider content | html/template autoescape everywhere (Go default); Leaflet popups use textContent; E2E injects `<script>` and asserts escaped. | **[v2:BUILT]** (verified in E2E) |
| S8 | HIGH | Booking-spam DoS, XFF bypass | XFF ignored unless GLOWGO_TRUST_PROXY=1; rate limits on booking/message/auth (existing) + booking rate limit enforced server-side (existing); per-client outstanding-request cap (1 overlapping request). | **[v2:BUILT]** |
| S9 | HIGH | Sybil: review fraud, referral farming | Email uniqueness + demo: referral reward requires first COMPLETED booking (existing); review = verified purchase only (existing). Email verification = v2. | v2 |
| S10 | HIGH | CSRF + session fixation | Double-submit CSRF on every POST (existing); sessions regenerated at login (existing); SameSite=Lax HttpOnly (existing). E2E asserts CSRF rejection. | **[v2:BUILT]** |
| S11 | HIGH | IDOR spot-checks | Every handler ownership-checked (existing); E2E asserts cross-user access 403. | **[v2:BUILT]** (verified in E2E) |
| S12 | MEDIUM | Completion charges exceed agreement | Prices snapshotted at request onto booking (existing); travel fee estimated in booking sheet; all-in price shown at request. | **[v2:BUILT]** |
| S13 | MEDIUM | Off-platform baiting | Booking-scoped threads only (existing); link/email scrubbing = v2. | v2 |
| S14 | MEDIUM | Simulated gateway fail-open | Sim gateway used only when no STRIPE key; server logs loudly (existing). | **[v2:BUILT]** |
| M1 | CRITICAL | Supply economics worse than status quo; no liquidity plan | Launch playbook in RUNBOOK: commission holiday tier, launch-density gate, waitlist empty state. Config knobs exist. | v2: RUNBOOK |
| M2 | CRITICAL | Deposit-at-request × non-exclusive requests × no confirm step | Exclusive requests: one outstanding overlapping request per client; expiry gives re-request CTA + notification; acceptance rate shown on cards. | **[v2:BUILT]** |
| M3 | CRITICAL | Prep instructions missing | `services.prep_guide` field, shown pre-booking + in booking detail + injected into reminders; seeded for all demo services. | **[v2:BUILT]** |
| M4 | HIGH | 60-min accept window strands clients | Expiry → re-request button + "provider came back" notify; requested bookings reserve slots (existing); accept-time conflict check w/ clear message. | **[v2:BUILT]** |
| M5 | HIGH | Client cancel abuse holds prime slots | cancel_count tracked per client, shown to admin; escalation (deposit increases) = v2. | **[v2:BUILT]** (tracking) |
| M6 | HIGH | Declines free, $15 credit platform-funded, 3 strikes generous | Declines count as 0.5 strike; 3 strikes → suspension; credit funded from provider trust escrow = v2. | **[v2:BUILT]** |
| M7 | HIGH | Balance-charge failure pays provider ~10% | Provider share accrues ONLY when balance paid; no commission on uncollected money (existing math). | **[v2:BUILT]** |
| M8 | HIGH | Triple charge × processing; tip not 100% | One balance charge per booking (deposit + balance+tip merged = 2 charges max); tip processing absorbed by platform at payout math; est. net payout preview on provider booking detail. | **[v2:BUILT]** |
| M9 | HIGH | Travel-fee gaming, bait pricing, door surprise | Travel fee shown (estimated) in booking sheet before deposit; travel ≤ service cap = v2. | **[v2:BUILT]** |
| M10 | HIGH | Badges theater, no provider-side client ratings | Badges labeled "Licensed & Insured" only when verified_at set by admin (existing); client ratings for providers = v2. | **[v2:BUILT]** |
| A1 | CRITICAL | Crash-unsafe money flows; sim-gateway idempotency in-memory | chargeOnce helper: payments table (persisted idem_key + gateway_ref) is the source of truth — replays reuse stored ref; state transition + payment record in one tx; gateway call before commit with compensating refund on failure. | **[v2:BUILT]** |
| A2 | CRITICAL | Travel-buffer stale-neighbor problem | Conflicts() recomputes pair gaps dynamically at insert (both directions) — correct-at-insert; documented in sched.go. | **[v2:BUILT]** |
| A3 | CRITICAL | No clock abstraction / job runner | `App.Now` injectable + background ticker (30s) drives expiry; E2E uses fixture times + DB surgery instead of clock advance (no global fake clock needed). | **[v2:BUILT]** |
| A4 | HIGH | Tz model: DST, tzdata missing, midnight-crossing | `import _ "time/tzdata"`; rules stored provider-local, converted per date; cross-midnight bookings check BOTH days' availability; server runs UTC. | **[v2:BUILT]** |
| A5 | HIGH | Completion ordering double-charge | Confirm-code flow: client confirmation is the single gate; balance charge idempotent by key persisted in payments; retry safe. | **[v2:BUILT]** |
| A6 | HIGH | Payout batch not crash-safe; disputed in net | RunPayouts per-provider tx: wallet balance read inside tx, payout row inserted, balance zeroed — re-run safe; disputed share moved to held, excluded from payout. | **[v2:BUILT]** |
| A7 | HIGH | Credits no ledger; rounding unpinned; no price snapshot | All credit movements go through ledger_entries (existing); rounding = math.Round half-away-from-zero, pinned in money docs; prices snapshotted at request (existing). | **[v2:BUILT]** |
| A8 | HIGH | State machine dead edges | confirmed → cancelled (client, per policy) + provider-cancel-with-strike + provider-never-started → admin cancel; partial refund modeled as dispute money outcome on booking. | **[v2:BUILT]** |
| A9 | HIGH | SQLite single-writer not guaranteed; check-then-insert race | SetMaxOpenConns(1) (existing); UNIQUE partial index (provider_id, scheduled_start) WHERE status IN (requested,confirmed,in_progress) as invariant backstop; availability check + insert in one tx. | **[v2:BUILT]** |
| A10 | MEDIUM | E2E determinism | E2E uses dedicated seeded DB, sequential runner (workers=1), fixture times (2+ days out) instead of clock advance, sqlite3 test hooks for time-critical branches. | **[v2:BUILT]** |
| A11 | MEDIUM | Client idem_key unbound | idem scoped to (client_id, key): same key+same client replays stored booking; different client → 409. | **[v2:BUILT]** |
| A12 | MEDIUM | Notifications not atomic | Notifications inserted in same tx as state change in money flows (deposit/complete/cancel); other paths best-effort (documented). | **[v2:BUILT]** |
| A14 | LOW | Overnight availability, edge buffers | start_minute > end_minute rejected at input; buffer applies only when a next booking exists (gap rule). | **[v2:BUILT]** |

## v2 additions to §2 (commercial model, pinned)
- Rounding: `math.Round` (half away from zero), applied per line item, sums after. Travel fee rounded to whole dollar.
- Charges per booking: exactly 2 (deposit at request, balance+tip merged at client confirmation). Tip processing absorbed by GlowGo.
- Provider share accrues ONLY on paid balance. Commission never on uncollected money.
- Balance retry: 3 attempts / 7 days, then booking flagged `balance_pending` with admin visibility.
- Dispute-hold: provider share of a disputed booking is held until resolution; refund resolutions absorb the hold; provider debt carried as negative wallet.
