# Contributing to GlowGo

Thanks for helping build the marketplace! This is a monorepo: `apps/web` (Next.js), `apps/site` (Astro), `apps/mobile` (Flutter), `convex/` (backend).

## Getting started
1. Boot the stack: `./scripts/start-dev.sh` (starts the self-hosted Convex backend on `:3210`/`:3211`; the web app runs on `:3100` — **port 3000 belongs to DuckBrain**, never use it).
2. Backend changes: edit `convex/*.ts`, then `CONVEX_SELF_HOSTED_URL=http://127.0.0.1:3210 npx convex deploy` (or `npx convex dev`).
3. Web changes: `cd apps/web && npx next build` (28 routes must compile) then `PORT=3100 npx next start`.
4. E2E: `python3 tests/e2e/glowgo_e2e.py` — reseeds the backend, spawns its own server, runs all 10 checks. Must stay 10/10.

## Conventions
- **Money**: integer cents everywhere (`number`), `Math.round` (half away from zero). Never floats near money.
- **Time**: epoch ms; availability interpreted in the provider's tz (`provider_tz`, default `America/New_York`).
- **Auth identity**: resolve users via `getUser(ctx)` (subject-based) — never query by `identity.email` (JWTs carry no email claim).
- **Mutations in the web app**: use `useHttpMutation("module:fn")` (HTTP path); the WS mutation path is unreliable on the self-hosted backend.
- **Red-team invariants** (do not regress): server-generated idempotency keys, confirm-code completion, dispute-hold payouts, admin re-auth, hash-chained audit.
- **Testids**: interactive elements get `data-testid` — the E2E suite depends on them.

## Adding a feature
1. Backend: schema field (if any) → function in `convex/` → `npx convex deploy`.
2. Regenerate client types: copy `convex/_generated` → `apps/web/src/convex/_generated` (the web app has a real copy, not a symlink).
3. Frontend page + `data-testid` + an E2E check.
4. Run the full suite; add docs/API.md entries for new functions.

## PR checklist
- [ ] `npx convex deploy` clean
- [ ] `npx next build` clean (all routes)
- [ ] `flutter analyze` + `flutter test` clean
- [ ] E2E suite 10/10
- [ ] Docs updated (API.md / README / runbook)
