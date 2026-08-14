#!/bin/bash
# start-dev.sh — boot Convex local backend + Next dev + Astro dev for local development.
set -e
cd "$(dirname "$0")/.."

export CONVEX_SELF_HOSTED_URL=http://127.0.0.1:3210
export CONVEX_SELF_HOSTED_ADMIN_KEY=$(cat .convex-local/admin-key.txt 2>/dev/null || echo "")

echo "[glowgo] checking convex local backend…"
if ! curl -s -o /dev/null http://127.0.0.1:3210/api/sync; then
  echo "[glowgo] starting convex-local-backend…"
  mkdir -p .convex-local
  SECRET=$(cat .convex-local/instance-secret.txt 2>/dev/null || openssl rand -hex 32)
  echo "$SECRET" > .convex-local/instance-secret.txt
  ADMIN_KEY=$(convex-local-backend keygen admin-key --instance-name glowgo-dev --instance-secret "$SECRET" 2>/dev/null | tail -1)
  echo "$ADMIN_KEY" > .convex-local/admin-key.txt
  (convex-local-backend --instance-name glowgo-dev --instance-secret "$SECRET" \
     --local-storage .convex-local/data --port 3210 --do-not-require-ssl \
     --interface 127.0.0.1 --disable-beacon > .convex-local/backend.log 2>&1 &)
  sleep 4
fi
echo "[glowgo] convex backend: http://127.0.0.1:3210"

echo "[glowgo] pushing convex functions…"
npx convex dev > /dev/null 2>&1 || true

echo "[glowgo] starting Next.js (web app) on :3000…"
(cd apps/web && PORT=3000 nohup npx next dev > /tmp/nextdev.log 2>&1 &)

echo "[glowgo] starting Astro (marketing site) on :4321…"
(cd apps/site && nohup npm run dev > /tmp/astrodev.log 2>&1 &)

echo "[glowgo] done. web=http://localhost:3100 site=http://localhost:4321 convex=http://127.0.0.1:3210"
