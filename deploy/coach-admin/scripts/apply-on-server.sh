#!/usr/bin/env bash
# Apply Coach admin app to TARGET_ROOT (default /opt/coach-admin).
# Requires kit layout: sibling apps/coach next to this deploy folder, or already copied.
set -euo pipefail

ROOT="${1:-/opt/coach-admin}"
STAMP="$(date +%Y%m%d-%H%M%S)"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
KIT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

# Locate apps/coach: either kit/../apps/coach (from repo tar) or KIT_DIR/apps/coach
APP_SRC=""
for cand in \
  "$KIT_DIR/../apps/coach" \
  "$KIT_DIR/apps/coach" \
  "/tmp/coach-admin-kit/apps/coach"
do
  if [[ -f "$cand/package.json" ]]; then
    APP_SRC="$(cd "$cand" && pwd)"
    break
  fi
done

if [[ -z "$APP_SRC" ]]; then
  echo "Cannot find apps/coach sources" >&2
  exit 1
fi

echo "Coach apply → $ROOT (from $APP_SRC)"

if [[ -d "$ROOT" ]]; then
  mkdir -p "${ROOT}.bak-${STAMP}"
  # keep .env / .data
  rsync -a --delete \
    --exclude '.env' --exclude '.env.local' --exclude '.data' --exclude 'node_modules' --exclude '.next' \
    "$APP_SRC/" "$ROOT/"
else
  mkdir -p "$ROOT"
  rsync -a \
    --exclude 'node_modules' --exclude '.next' \
    "$APP_SRC/" "$ROOT/"
fi

if [[ ! -f "$ROOT/.env" ]]; then
  if [[ -f "$ROOT/.env.example" ]]; then
    cp "$ROOT/.env.example" "$ROOT/.env"
    echo "Wrote $ROOT/.env from example — set COACH_SEED_PASSWORD before seed"
  fi
fi

cd "$ROOT"
if command -v npm >/dev/null 2>&1; then
  npm ci
  npm run build
else
  echo "npm missing on server" >&2
  exit 1
fi

UNIT_SRC="$KIT_DIR/systemd/coach-admin.service"
if [[ -f "$UNIT_SRC" ]]; then
  install -m 644 "$UNIT_SRC" /etc/systemd/system/coach-admin.service
  # Fix WorkingDirectory if ROOT differs
  sed -i "s|/opt/coach-admin|$ROOT|g" /etc/systemd/system/coach-admin.service
  systemctl daemon-reload
  systemctl enable coach-admin.service
  systemctl restart coach-admin.service
  systemctl --no-pager --full status coach-admin.service || true
fi

echo "Done. Add nginx snippet from $KIT_DIR/nginx-coach.conf.snippet then nginx -t && reload."
echo "Health: curl -sS http://127.0.0.1:43128/coach/api/health"
echo "Seed (password via env, not argv): cd $ROOT && COACH_SEED_PASSWORD=… npm run seed"
