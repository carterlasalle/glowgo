# GlowGo Runbook

## Stack that must be running
| Service | Where | Ports |
|---|---|---|
| Convex local backend | `convex-local-backend` binary (pinned release `precompiled-2026-08-14-fdf7a1c`) | 3210 (API), 3211 (site proxy/auth/geocode) |
| Web app | Next.js (`next start`, spawned as a test-child or background) | 3100 |
| DuckBrain (do not touch) | unrelated | 3000 |

## Boot
```bash
./scripts/start-dev.sh          # backend + web dev (see the script)
# or manually:
cd ~/glowgo/.convex-local && SECRET=$(cat instance-secret.txt) && \
  convex-local-backend --instance-name glowgo-dev --instance-secret "$SECRET" \
  --local-storage ./data --port 3210 --site-proxy-port 3211 \
  --do-not-require-ssl --interface 127.0.0.1 --disable-beacon
cd apps/web && npx next build && PORT=3100 npx next start
```

## Reseed (demo data + auth accounts)
```bash
export CONVEX_SELF_HOSTED_URL=http://127.0.0.1:3210
export CONVEX_SELF_HOSTED_ADMIN_KEY=$(cat .convex-local/admin-key.txt)
npx convex run authAccounts:createDemoAccounts   # MUST run first (creates users)
npx convex run seed:seed                          # links profiles/bookings to those users
```

## Deploy backend code
```bash
export CONVEX_SELF_HOSTED_URL=http://127.0.0.1:3210
export CONVEX_SELF_HOSTED_ADMIN_KEY=$(cat .convex-local/admin-key.txt)
npx convex deploy        # or `npx convex dev` for watch mode
# then refresh the web app's generated types:
cp convex/_generated/* apps/web/src/convex/_generated/
```

## Run the E2E acceptance gate
```bash
python3 tests/e2e/glowgo_e2e.py      # expects 10/10; reseeds + spawns its own server
```
If tests flake: kill port-3100 zombies (`ss -tlnp | grep :3100` → kill pids) — stale `next-server` processes serve old builds.

## Known pitfalls (each cost real debugging time)
1. **Backend wipe clears env vars** — after `rm -rf .convex-local/data`, re-set `JWT_PRIVATE_KEY`/`JWKS`/`GLOWGO_ADMIN_EMAIL` via `npx convex env set KEY --from-file <file>` (PEM values break the plain-arg parser on `-----BEGIN`).
2. **`--site-proxy-port 3211` is mandatory** — without it, auth discovery 404s and `getUserIdentity` returns null.
3. **Never downgrade the backend binary** — `precompiled-2026-08-10` executes mutations with no identity (`subject=none`). Pinned: `precompiled-2026-08-14-fdf7a1c`.
4. **Seeding order** — authAccounts before seed, or every user lookup misses.
5. **Port 3000 is DuckBrain** — the web app must run on 3100.
6. **Symlinked `_generated` breaks Turbopack** — keep the real copy at `apps/web/src/convex/_generated`.

## Money ops (admin)
- Payouts: `/admin` → Payouts → Run payout batch (requires re-auth). Held (disputed) funds are excluded automatically.
- Settings: commission bp, deposit bp, lead hours, travel radius — all integer/bp, immediately effective.
- Disputes: resolve with refund amount + notes; held provider share is absorbed or refunded per resolution.

## Prod rollout checklist
- [ ] Stripe keys in env (`STRIPE_SECRET_KEY`/`PUBLISHABLE`) — activates the real gateway; simulated gateway is flagged `devMode` otherwise
- [ ] TLS termination + real issuer domain in `convex/auth.config.ts`
- [ ] Convex cloud or hardened self-hosted deployment (the local backend runs unrestricted `fetch` in release mode — proxy it)
- [ ] Re-run the full E2E suite against the prod deployment
