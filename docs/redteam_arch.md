# GlowGo DESIGN.md v1 — Architecture / Scheduling / E2E Red-Team Findings

Scope: adversarial review of `/home/hermes/glowgo/docs/DESIGN.md` (v1, 144 lines) — the only
source of truth. Reviewer role: architecture & systems (correctness, concurrency, crash
recovery, test determinism). Findings only; nothing in this document was fixed.

Evidence note: a partial scaffold exists in `internal/` (store migrations, `sched`, `pay`).
Where it corroborates or contradicts a finding it is cited, but every finding stands against
the spec text alone. "Section" refers to DESIGN.md sections.

---

## 1. CRITICAL — Crash-unsafe money flows: no ordering, no outbox, no reconciler; simulated-gateway idempotency is in-memory and vanishes on restart
**Sections:** 3 (state machine), 9 (Payments, Idempotency), 12 (E2E), A1/A10

**Failure scenario:** Every money flow is a two-step (external gateway call) + (DB write) pair
with no specified order, no `payment_attempts`-style record written *before* the gateway call,
and no recovery path:
- Deposit at request: `Charge` succeeds → crash before booking INSERT → client charged, no
  booking. Client retries → charged twice (simulated gateway's idem map is in-memory, so the
  key is forgotten on restart; the app has no place to persist it).
- Booking INSERT commits → crash before `Charge` → booking `requested` with no deposit.
  Provider accepts; at completion `balance = subtotal + travel − deposit` is computed with
  `deposit = 0` → client under-charged by 30%, commission math silently wrong.
- Provider declines: refund issued → crash before booking marked `refunded_cancelled`; the
  auto-expire path then fires and refunds again (a *new* idem key) → double refund.
- A10's "seeded clock + simulated gateway ⇒ deterministically testable money flows" cannot
  cover crash tests, because the simulated gateway (in-memory `charges`/`refunds` maps —
  corroborated in `internal/pay/pay.go`) loses idempotency on server restart, unlike Stripe
  which persists idem keys server-side. The A1 "behavior-identical swap" claim is therefore
  false precisely in the crash window where it matters.

**Required fix:** Make the app the owner of idempotency. Add a `payment_attempts` table
(booking_id, phase [deposit|balance|tip|refund], amount, idem_key UNIQUE, status
[processing|succeeded|failed|refunded], gateway_ref). Protocol: (1) write attempt row
(status=processing) + state transition in ONE tx, commit; (2) call gateway with the stored
idem_key; (3) write terminal attempt status + state in a second tx guarded by a status
precondition; (4) startup + periodic reconciler: attempts stuck in `processing` are re-driven
(charge: re-call with same key → gateway replays or errors; refund: idempotent by key), and
`requested` bookings with no deposit attempt are cancelled+refunded or charged per policy.
For Stripe, the same stored key guarantees server-side dedupe on retry. Crash-test E2E then
works because idempotency survives restart.

## 2. CRITICAL — Travel-buffer overlap rule is not computable as specified: buffers go stale when the neighbor set changes
**Section:** 4 (overlap rule), A4

**Failure scenario:** "Buffer includes computed travel between consecutive booking addresses."
Travel is a property of an *adjacent pair*, but the rule validates a new booking against
**stored** buffers of existing bookings. Concretely: provider books A (10:00, client 5 km
away) — no next booking exists, so A's stored buffer is the bare 30 min. Later, C is requested
at 11:00, client 25 km from A (50 min travel at 30 km/h). C's own window is
`[11:00 − 30 − 50, …)` = 10:40; A's stored window ends `10:30 + 30` = 11:00. Half-open
intervals don't overlap → C is ACCEPTED, but the provider physically cannot arrive before
11:20. Conversely, inserting B between A and C leaves C's buffer computed from old A→C travel
(40 min) instead of the now-correct B→C (20 min) → spurious rejections of valid bookings.
A4's claim that the overlap rule "prevents double-booking races" is true only for *start-time*
collisions; it says nothing about itinerary feasibility, which the rule cannot check with
stale stored buffers. Also undefined: the first booking of the day's travel origin (base
address? previous day's last client? home?) and whether travel applies across a day boundary
(there is no travel needed between a 17:00 Tue and 09:00 Wed booking).

**Required fix:** Define the algorithm over the *neighbor set*, not stored constants: on
insert, compute pair travel (prev→new, new→next) and RE-VALIDATE/expand the affected
neighbors' effective windows in the same write tx; store travel per pair or recompute
effective windows on every mutation (insert and cancel); define day-edge travel (first
booking of day: from base address; cross-day gap > buffer ⇒ no travel). Alternatively, cut v1
scope: fixed per-provider buffer only, travel time advisory — but the spec as written cannot
be implemented correctly without the recomputation rule.

## 3. CRITICAL — No clock abstraction and no job runner: auto-expire, reminders, no-show, and suspension auto-cancels never execute; the "seeded clock" E2E (A10) is unbuildable as claimed
**Sections:** 3 (auto-expire, no-show), 7 (reminders), 8 (suspension), 9 (clock), A10

**Failure scenario:** The architecture section lists no background runner (no ticker, no job
table). Yet the design requires: 60-min auto-expire of `requested`, 24h/2h reminders,
no-show transition 30 min past start, "future confirmed bookings auto-cancelled" on provider
suspension. With no runner, expiry only happens if something lazily checks on read — a
`requested` booking nobody views sits forever: client's deposit is held indefinitely,
provider's calendar shows a slot that later silently vanishes, and the provider can accept a
booking minutes before the job would have expired it. A10 claims E2E determinism via a
"seeded clock", but section 9 only offers `time.Now().UTC()` — a global, not an injectable
clock — and there is no runner to advance the seeded clock against. Section 12's E2E list
(cancellation branches, no-show, expiry) cannot be driven without both.

**Required fix:** (a) A `Clock` interface (or swappable `var Now func() time.Time`) consumed
by EVERY time-reading path (booking lead time, expiry, cancellation thresholds, reminders,
payout periods, sessions, lockout, rate limits — no direct `time.Now()` anywhere). (b) A
single-instance job runner (ticker goroutine; claim-based `UPDATE … WHERE status=… AND
expires_at <= now` — safe under SQLite single-writer — or a `jobs` table) for
expire/remind/no-show/suspension-cancel. (c) In E2E the runner must tick synchronously on the
fake clock (test hook: advance clock + run one tick), not sleep on wall time. This is a
prerequisite for A10, not an implementation detail.

## 4. HIGH — Timezone model is underspecified: weekly-template minutes across DST, midnight-crossing bookings vs "availability for that date", server tzdata absent from the static binary
**Sections:** 4 (template, UTC storage), 9 (tz), A3

**Failure scenario:** (a) `availability_rules` stores per-dow `start_minute/end_minute` with
no statement of whose wall clock that is. If the minutes are UTC, a provider's "Tue 09:00"
opening drifts one hour in local wall time across every DST transition (A3 claims
"single-region launch" but even single-region regions have DST). If the minutes are
provider-local, converting them to UTC instants per date requires the tz database — but the
dependency list (section 9) has no `time/tzdata`; on a minimal container the static binary
has no zoneinfo and `LoadLocation` fails, so scheduling either breaks or silently falls back
to UTC (the scaffold's `ProviderLoc` already swallows the error and returns UTC — the silent
wrong-time case). (b) A booking spans midnight (`23:00 + 45 min`): the overlap rule checks
"the window is inside template/override availability **for that date**" — a multi-day span
has two dates; the second day's rules are never checked, so a 23:00–01:00 booking is valid
even when the provider blocks 00:00–08:00 next day. (c) The "≥24h before start" refund
threshold and 2h lead time are durations — tz-independent in UTC — but the *spec never says
they're computed in UTC*, and the browser-side "render client-local via tz meta tags" does not
pin the server-side comparisons. (d) E2E "fixed tz" fixes the *browser*; server-side
template→UTC conversion and threshold math must be pinned too (server TZ or seeded provider
tz), and DST-boundary behavior is untestable at all without the injectable clock pinned to a
transition date.

**Required fix:** Store template/override minutes as provider-local wall clock with
provider tz; convert per date to UTC instants; `import _ "time/tzdata"` in the binary; define
multi-day span coverage (check availability on both dates of the span); state explicitly that
lead-time, expiry, and cancellation thresholds are UTC durations; E2E pins BOTH browser
timezoneId and server-side tz (fixed provider/client tz in seed data, server run UTC).

## 5. HIGH — Completion charge ordering: crash between "charge balance+tip" and "mark completed" double-charges on retry; tip charge structure (same vs separate charge) is undefined
**Sections:** 2 (balance, tip, processing fee), 3 (completed, no_show)

**Failure scenario:** `confirmed → in_progress → completed (provider ends; balance+tip
charged)`. Two orderings are possible in code and both break: charge-then-mark — gateway
succeeds, process crashes, booking still `in_progress`; provider taps complete again → new
idem key (or gateway restart) → second charge → client pays balance twice. Mark-then-charge —
booking `completed` commits, crash before charge → completed and unpaid; the `balance_pending`
path only handles *gateway failure*, not crashes, so there is no mechanism that ever re-drives
the charge. Same hole on no-show ("client balance charged in full"). Separately, the fee
model is "2.9% + $0.30 per charge, deducted from provider net": whether tip is a second charge
(extra 30¢, and a separate deposit-style processing record) or merged into the balance charge
is unspecified — E2E asserts exact cents, so this must be pinned before any money assertion
is written.

**Required fix:** Same protocol as finding 1: one tx creates the balance/tip `payment_attempt`
(unique per booking+phase, idem_key) with the state transition; gateway call after commit;
terminal update with status precondition; reconciler re-drives `processing` attempts. Specify
tip as either merged into the balance charge or a distinct charge with its own fee, in the
commercial-model section.

## 6. HIGH — Weekly payout batch is not crash-safe as specified; disputed bookings and wallet/ledger duality undefined
**Sections:** 2 (payout), 8 (payouts admin), 10 (provider_wallets, payouts)

**Failure scenario:** "Admin runs" a weekly batch over all providers. The spec gives period
keys for idempotency but no per-provider run protocol: crash mid-loop → some providers paid,
others not; nothing says re-running skips already-paid providers (a `payouts` row per provider
with status must be created BEFORE the gateway call, else a re-run after crash pays twice).
"Provider wallet: balance (paid out) + pending (in-flight)" coexists with `ledger_entries` —
two sources of truth with no reconciliation rule. Net is computed from bookings in the period;
a booking in `disputed` is not excluded, so admin can run the batch while a dispute is open,
pay the provider, then resolve the dispute with a refund → provider already paid → the refund
creates a negative next-period entry that the spec never defines (clawback). Also undefined:
fees on refunded charges (Stripe refunds the fee proportionally; the simulated gateway must
match or provider net differs between gateways — directly contradicts A1).

**Required fix:** Batch = for each provider, one tx: compute net from ledger within
`[period_start, period_end)` (ledger is authoritative; wallet is a projection), insert
`payouts` row (period_key, status=processing) → commit → gateway transfer → mark paid/failed;
re-run skips rows with status=paid for that period_key. Exclude disputed bookings from net
until resolution. Define refund-fee handling explicitly in section 2.

## 7. HIGH — Money/credit model incomplete and rounding unpinned: GlowPoints have no table, credit movements have no ledger, prices are not snapshotted, and E2E exact-cent asserts are undefined
**Sections:** 2 (GlowPoints, credits, travel fee), 10 (table list), 12 (fee engine tests)

**Failure scenario:** (a) **Where does a GlowPoints credit live?** The table list has
`payments`, `ledger_entries`, `credits`, `provider_wallets`, `payouts` — but there is no
points table (1 pt per $1 charged), no points-redemption ledger (100 pts = $5), no history for
the $15 GlowGo credit (provider cancellation) or the two $10 referral credits. `credits`
holds a running `credit_cents` balance; "ledger records every movement" is therefore false
for the entire credit subsystem — audit and dispute context (section 7) cannot reconstruct who
got which credit when. (b) No `booking_addons` join table: a booking references one service +
N addons; `services`/`addons` are catalog tables, so the listed tables cannot model a booking
with multiple add-ons (the scaffold sidesteps this with an `addon_ids` JSON column — the spec
should say so). (c) Rounding conventions are unspecified yet section 12 promises table-driven
tests for "rounding" and E2E asserts exact cents: 30% deposit of a non-divisible subtotal
(e.g. 30% of $45.67), 50% refund of a 30% deposit ($7.50 — half cents?), travel fee "rounded
to whole dollar" (half-up? toward zero?), 1 pt per $1 (floor? round?), commission 20%. Two
defensible implementations differ by a cent and one of them fails the committed tests. (d)
Commission/fee on the <24h-cancellation "50% paid to provider as compensation" is undefined
(commission is defined on service+add-ons only; compensation is neither). (e) Booking must
snapshot service/addon prices at request time — the deposit is 30% of request-time prices; if
completion reads live catalog prices, balance ≠ subtotal − deposit.

**Required fix:** Add points/credit ledger (generalize `ledger_entries` with
`entry_type`/`ref`, or a `credit_entries` table) covering accrual, redemption, GlowGo credit,
and referral grants; add `booking_addons` (or state addon_ids JSON); pin rounding rules in
section 2 (suggest: round half up per line item, sum after; travel fee round half up to whole
dollar; points floor per charge); define commission handling on compensation; snapshot all
prices onto the booking at request time.

## 8. HIGH — Booking state machine has dead states and missing edges: client cancel after confirmation, provider never starts, partial_refund semantics
**Section:** 3 (state machine)

**Failure scenario:** (a) Client cancellation is drawn only from `requested`, but section 2's
refund policy ("≥24h before start → full deposit refund; <24h → 50/50") is stated for any
cancellation before start — after confirmation a client cannot cancel per the diagram, so
either the policy is dead code or the diagram is wrong; either way the money rule and the
state machine disagree. (b) `confirmed → in_progress` requires the provider to press start;
there is no path if the provider never starts and never cancels — the booking sits in
`confirmed` forever; no-show covers *client* absence only; provider no-show (client charged a
deposit, nobody arrives) has no refund path. (c) `partial_refund` is drawn as a terminal
booking status, but "reviews: only after completed" — a completed booking resolved to
`partial_refund` loses its completed-ness and becomes un-reviewable even though the service
happened; the refund amount/which charge it hits/commission impact are all undefined. (d) The
"admin status override w/ audit" control can move a paying booking post-payout, with no
defined interaction with payout runs (overlaps finding 6).

**Required fix:** Add `confirmed → cancelled` (client, per policy) and
`confirmed → cancelled` (provider, with $15 credit + strike), plus a provider-never-started
timeout or admin cancel; model `partial_refund` as a dispute-resolution *money* outcome on the
booking (booking keeps `completed`/`refunded` status; `refund_amount` on the dispute) and
define review gating as "was completed"; exclude disputed bookings from payout.

## 9. HIGH — SQLite single-writer claim (A4) is not guaranteed by the spec: pool concurrency, check-then-insert race, write transactions spanning gateway calls
**Sections:** 9 (SQLite), A4

**Failure scenario:** `database/sql` defaults to an unbounded connection pool; WAL gives
concurrent readers + one writer. The overlap check is a read. Two concurrent booking requests
for the same provider: both SELECT availability (no overlap), both proceed to INSERT in
separate write transactions. The writer lock serializes the inserts but nothing re-checks
overlap inside the write tx — both commit → two overlapping bookings; A4's "single-writer +
per-booking transaction" prevents nothing unless check+insert are in ONE write transaction
(`BEGIN IMMEDIATE`, or `SetMaxOpenConns(1)`). Second failure mode: any handler that opens a
write tx and calls the gateway inside it (Stripe round-trip is a network call) holds the only
write lock for hundreds of ms; with `busy_timeout 5s`, concurrent booking creates/accepts
pile up and start failing with SQLITE_BUSY at load — silent client-visible errors, and E2E
runs that happen to collide become flaky. Third: there is no uniqueness backstop — a UNIQUE
index on `(provider_id, scheduled_start)` is free and would make the double-booking race
impossible regardless of tx discipline.

**Required fix:** State the discipline in section 9: `SetMaxOpenConns(1)` (simplest under
single-writer) or `BEGIN IMMEDIATE` on every write path; overlap check + insert inside the
write tx; UNIQUE(provider_id, scheduled_start) as the invariant backstop (overlaps are
forbidden, so two bookings can never share a start); never hold a write tx across an external
call — reserve/charge/commit per finding 1.

## 10. MEDIUM — E2E determinism claim (A10) is under-specified: parallel workers share DB and fake clock; server restarts break simulated-gateway idempotency; "fixed tz" only pins the browser
**Sections:** 12 (E2E), A10

**Failure scenario:** ~30+ Playwright specs imply parallelism; a single SQLite file and a
single mutable fake clock shared across workers means one spec's clock advance (expiry test
+60 min, cancellation-threshold test +24 h) shifts every other spec's time-dependent
assertions and can auto-expire/auto-transition *their* bookings mid-flight. Any spec that
restarts the server (crash-recovery coverage, which A10 implies) loses the simulated
gateway's in-memory idem map → the very double-charge bugs the suite is supposed to catch
become untestable, and replayed requests behave differently post-restart. "E2E uses a fixed
tz" pins browser rendering via Playwright `timezoneId` but not the server's tz-dependent math
(template→UTC, threshold comparisons). Time-advance also has no defined surface: the spec
doesn't say how the E2E binary gets a fake clock or advances it (test-only flag/build tag +
HTTP control endpoint, or `glowgo e2e-server` mode).

**Required fix:** Per-test (or per-worker) temp SQLite DB and per-test clock instance;
sequential runner or isolated fixtures; test-mode server exposing clock advance + job tick
(gated by env/build tag); simulated-gateway idempotency records persisted in the app DB
(finding 1) so restart behavior is identical; pin server tz (run server UTC, seed fixed
provider/client tz); prefer fixture-time over live clock: create bookings 2 days out for the
≥24h branch, and reserve clock advance for expiry/threshold-crossing/no-show cases only.

## 11. MEDIUM — Client-supplied idem_key is unbound: reuse across users or with a different payload silently re-charges or returns the wrong booking
**Sections:** 9 (Idempotency), 2 (deposit)

**Failure scenario:** "Booking request carries client-side idem_key." If uniqueness is global
(one UNIQUE column), a crafted/accidental reuse of a key across two users makes the second
request return the first user's booking. If the key is reused by the same user with a
*different* payload (HTMX retry after the user changed add-ons mid-flight, or a race between
double-submit), the design does not say whether to replay the original booking or re-run the
new payload — re-running charges a different deposit under a key the gateway has already
seen, which the simulated gateway replays as the ORIGINAL amount (its map is keyed only by
idem key) → client is charged the old amount with the new booking, or the new amount without
a new key. Either way, deposit ≠ 30% of the booked subtotal.

**Required fix:** Scope uniqueness to `(user_id, idem_key)`; store the request payload hash
with the key; on replay return the stored booking iff the hash matches, else HTTP 409; make
gateway idem keys server-generated per payment attempt (finding 1), never client-supplied.

## 12. MEDIUM — Notifications are not atomic with the events they announce: "message sent but notification not created" and worse
**Sections:** 7 (notifications), 10 (messages, notifications)

**Failure scenario:** `messages` and `notifications` are separate tables and the spec never
requires same-transaction writes. A booking thread message is inserted, then the
notification insert fails / process crashes → the other party never sees the event (and
email-stub sends are yet another external side effect). Conversely a notification can be
written for an event whose transaction rolls back. The event list (requested, accepted,
declined, expired, reminder, completed, review posted, payout issued, application status,
credit granted, dispute updates) spans every flow, so this is not one handler — it's a
cross-cutting invariant the spec must state.

**Required fix:** Write the notification row in the same tx as the triggering state change
(for in-app center), or use an outbox table written in the trigger tx and consumed by a
notifier that also drives the email stub; dedupe on (user_id, type, ref). Same rule for
audit_log entries on admin actions.

## 13. MEDIUM — Advancing the fake clock for business-time tests mutates auth/rate-limit state: sessions, lockout, and rate windows share the same clock
**Sections:** 9 (auth, rate limits), 12 (E2E)

**Failure scenario:** Sessions (30d), lockout (15 min), rate limits (5/min auth, 10/hour
booking, 1/3s messages) are time-based and — per finding 3's fix — would read the same
injected clock. An E2E that advances +24 h to cross the <24h cancellation threshold also
ages every session (30d is safe at +24 h, but a no-show test at +30 min is fine too; a
reminder test advancing +22 h is still short of 30d — however any DST/threshold test using a
multi-day advance, or a session-expiry spec, collides with booking-state specs sharing the
instance). More subtly, a booking created at "tomorrow 10:00" with lead time 2h, then the
clock advanced past its start, makes the booking *past* — no-show/expiry/reminder logic then
misfires for unrelated assertions. The spec's "seeded clock" does not define which subsystems
read it or how tests reset state after an advance.

**Required fix:** Per-test server instance (finding 10) so clock advances are isolated;
define the clock's scope explicitly (all subsystems read it — that is fine — but tests must
re-login / reset rate-limit state after large advances, or the clock-advance API must be
scoped per subsystem); document a "re-login after advance" protocol in the E2E plan; prefer
fixture times (book slots 2+ days out) so most cancellation tests need no advance at all.

## 14. LOW — Overnight availability is unrepresentable and availability-edge buffer semantics are ambiguous
**Sections:** 4 (template, overrides), 10 (availability_rules)

**Failure scenario:** (a) A provider who works nights (e.g. Tue 22:00–02:00) cannot express
it: `start_minute > end_minute` has no defined meaning in `availability_rules` (the scaffold
silently skips such rules), and a booking 23:00–00:30 spans two dates, which finding 4(b)
shows is unchecked. Overrides (`custom window`) have the same hole. (b) The overlap rule
applies `[start−buffer, end+buffer)` for the NEW booking's availability check, but the
buffer's purpose is spacing *between* bookings — a literal reading requires the last booking
of the day to end ≥ buffer before the template close (rejecting a valid 16:30–17:00 booking
on a 09:00–17:00 template), and the day's first booking to start ≥ buffer after open; whether
buffered windows must fit inside availability is never stated.

**Required fix:** Define `start_minute ≥ end_minute` as crossing midnight (apply to the
following day's early hours) or reject it explicitly; state whether `[start−buffer,
end+buffer)` must be inside template/override availability, and clarify that end-of-day
buffer applies only when a next booking exists (or accept the conservative reading and
document it).

---

### Cross-cutting summary
- The five kill-shots (1–5) are: money-flow crash protocol, travel-buffer algorithm,
  clock+job-runner absence, tz model, and completion-charge ordering.
- Findings 1, 3, and 10 are mutually reinforcing: app-owned idempotency + injectable clock +
  tickable job runner + per-test instances are the minimum architecture to make A10 true.
- Section 2 must be pinned (rounding, tip charge structure, fee-on-refund, commission on
  compensation, price snapshot) before section 12's exact-cent E2E assertions are written.
