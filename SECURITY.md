# Security Policy for GlowGo

## Reporting a vulnerability
Do **not** open a public issue. Email the maintainer (private channel) with:
- Affected endpoint/function + a minimal repro
- Impact sketch (money loss? data exposure? privilege escalation?)
- Suggested fix if you have one

You'll get an acknowledgment within 48h and a fix plan within 7 days. No bug bounties are currently offered.

## Security model (from the red-team audit — docs/redteam_security.md)
| Threat | Mitigation |
|---|---|
| Provider completes unilaterally / fabricates service | Client enters the provider-issued **4-digit confirm code** to release payment |
| Fake no-show claims | No-show requires **evidence** and the service must have been started |
| Replayed/double-charged requests | **Server-generated idempotency keys** (client-supplied keys rejected) |
| Post-payout refunds unaccounted | **Dispute-hold**: completed-booking share moves to `held_cents` until resolution |
| Admin takeover | **Password re-auth** before payouts/dispute resolution; env-gated admin role |
| Tampered audit trail | **Hash-chained audit log** (SHA-256, prev-hash links) |
| Cross-user access | Ownership checks on every booking query — E2E-verified (IDOR check) |
| Account abuse / sybil | Rate limits + session handling; provider vetting (license/insurance/sanitation) |

## Secrets & keys
- **Never commit**: `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY`, `JWT_PRIVATE_KEY`, `JWKS`, `CONVEX_SELF_HOSTED_ADMIN_KEY`, `.env.local`.
- Production Stripe activates only when `STRIPE_SECRET_KEY` is present; without it the simulated (dev) gateway is used — dev-mode is always flagged in responses.
- `.convex-local/` holds local backend credentials — never push it (it's gitignored).

## Dependency & supply-chain notes
- The self-hosted Convex backend binary is pinned to a specific GitHub release (`precompiled-2026-08-14-fdf7a1c`) — the older build had a mutation-identity bug; do not downgrade without re-running the E2E suite.

## Supported environments
- Development: self-hosted Convex (SQLite) + Next.js dev/start on Linux.
- Production: Convex cloud (or self-hosted) + Stripe live keys + TLS termination required.
