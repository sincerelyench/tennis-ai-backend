#!/usr/bin/env bash
# Apply a pre-built Coach standalone tarball on the host.
# FORBIDS: npm run build / next build on this machine.
# Usage:
#   bash apply-standalone-on-server.sh /path/to/coach-admin-standalone.tgz [/opt/coach-admin]
set -euo pipefail

TGZ="${1:-}"
ROOT="${2:-/opt/coach-admin}"
STAMP="$(date +%Y%m%d-%H%M%S)"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
KIT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

if [[ -z "$TGZ" || ! -f "$TGZ" ]]; then
  echo "usage: $0 /path/to/coach-admin-standalone.tgz [/opt/coach-admin]" >&2
  exit 2
fi

if pgrep -af 'next build|npm run build' >/dev/null 2>&1; then
  echo "REFUSED: a build is already running on this host" >&2
  exit 76
fi

# Hard refuse accidental on-box coach build helpers
export ALLOW_ONBOX_COACH_BUILD=0

STAGE="$(mktemp -d /tmp/coach-apply-XXXXXX)"
trap 'rm -rf "$STAGE"' EXIT
tar -xzf "$TGZ" -C "$STAGE"
[[ -f "$STAGE/BUILD_ID" ]] || { echo "tarball missing BUILD_ID" >&2; exit 1; }
[[ -d "$STAGE/app" ]] || { echo "tarball missing app/" >&2; exit 1; }

SERVER_REL="$(tr -d '\n' < "$STAGE/SERVER_JS_REL" 2>/dev/null || echo server.js)"
[[ -f "$STAGE/app/$SERVER_REL" ]] || { echo "missing $SERVER_REL in tarball" >&2; exit 1; }

echo "==> Apply Coach BUILD_ID=$(cat "$STAGE/BUILD_ID") → $ROOT"

# Before rsync --delete, hoist legacy public uploads into .data (survives apply).
# Cover flat ($ROOT/public) and nested standalone ($ROOT/apps/coach/public).
migrate_legacy_uploads() {
  local root="$1"
  local kind leaf src dest
  mkdir -p "$root/.data/certs" "$root/.data/media"
  for kind in certs:coach-certs media:coach-media; do
    dest="$root/.data/${kind%%:*}"
    leaf="${kind##*:}"
    for src in \
      "$root/public/$leaf" \
      "$root/apps/coach/public/$leaf" \
      "$root/apps/coach/.next/standalone/apps/coach/public/$leaf"; do
      [[ -d "$src" ]] || continue
      find "$src" -maxdepth 1 -type f ! -name '.*' -print0 2>/dev/null \
        | while IFS= read -r -d '' f; do
            cp -n "$f" "$dest/" 2>/dev/null || true
          done
    done
  done
}

sync_tree() {
  local src="$1" dest="$2"
  mkdir -p "$dest"
  if command -v rsync >/dev/null 2>&1; then
    rsync -a --delete \
      --exclude '.env' --exclude '.env.local' --exclude '.data' \
      "$src"/ "$dest"/
  else
    # portable fallback (no delete of dest-only files except we wipe non-kept)
    find "$dest" -mindepth 1 -maxdepth 1 \
      ! -name '.env' ! -name '.env.local' ! -name '.data' \
      -exec rm -rf {} +
    cp -a "$src"/. "$dest/"
  fi
}

if [[ -d "$ROOT" ]]; then
  echo "==> Migrate legacy public uploads → $ROOT/.data/{certs,media}"
  migrate_legacy_uploads "$ROOT"
  BACKUP="${ROOT}.bak-${STAMP}"
  echo "==> Backup live tree (keep .env .data) → $BACKUP"
  mkdir -p "$BACKUP"
  sync_tree "$ROOT" "$BACKUP" || true
fi

mkdir -p "$ROOT"
# Preserve secrets/data
KEEP_ENV=0
KEEP_DATA=0
[[ -f "$ROOT/.env" ]] && KEEP_ENV=1
[[ -d "$ROOT/.data" ]] && KEEP_DATA=1

sync_tree "$STAGE/app" "$ROOT"

if [[ "$KEEP_ENV" != 1 ]]; then
  if [[ -f "$STAGE/meta/.env.example" ]]; then
    cp "$STAGE/meta/.env.example" "$ROOT/.env"
    # Generate seed password into .env without printing it
    if ! grep -q '^COACH_SEED_PASSWORD=.\+' "$ROOT/.env" 2>/dev/null; then
      PW="$(openssl rand -base64 18 | tr -d '/+=' | head -c 20)"
      # shellcheck disable=SC2016
      if grep -q '^COACH_SEED_PASSWORD=' "$ROOT/.env"; then
        sed -i "s|^COACH_SEED_PASSWORD=.*|COACH_SEED_PASSWORD=${PW}|" "$ROOT/.env"
      else
        printf '\nCOACH_SEED_PASSWORD=%s\n' "$PW" >> "$ROOT/.env"
      fi
      unset PW
      echo "Generated COACH_SEED_PASSWORD into $ROOT/.env (not printed)"
    fi
  fi
fi

mkdir -p "$ROOT/.data"
cp -n "$STAGE/meta/001_coach_accounts.sql" "$ROOT/001_coach_accounts.sql" 2>/dev/null || \
  cp "$STAGE/meta/001_coach_accounts.sql" "$ROOT/001_coach_accounts.sql"
cp "$STAGE/meta/seed-nange.mjs" "$ROOT/seed-nange.mjs"
cp "$STAGE/meta/seed-admin.mjs" "$ROOT/seed-admin.mjs" 2>/dev/null || true
echo "$(cat "$STAGE/BUILD_ID")" > "$ROOT/BUILD_ID"
echo "$SERVER_REL" > "$ROOT/SERVER_JS_REL"

# systemd unit: run node against server.js with PORT
UNIT_SRC="$KIT_DIR/systemd/coach-admin.service"
if [[ -f "$UNIT_SRC" ]]; then
  install -m 644 "$UNIT_SRC" /etc/systemd/system/coach-admin.service
  # Rewrite ExecStart / WorkingDirectory for standalone layout
  SERVER_ABS="$ROOT/$SERVER_REL"
  WORK_DIR="$(dirname "$SERVER_ABS")"
  cat > /etc/systemd/system/coach-admin.service <<EOF
[Unit]
Description=涨球乐 Coach admin (Next standalone)
After=network.target

[Service]
Type=simple
WorkingDirectory=$WORK_DIR
EnvironmentFile=-$ROOT/.env
Environment=PORT=43128
Environment=HOSTNAME=127.0.0.1
Environment=COACH_DATA_DIR=$ROOT/.data
Environment=COACH_STUDENT_PUBLISH_JSON=/opt/tennis-ai/.data/coach-publish.json
Environment=COACH_COOKIE_SECURE=1
ExecStart=/usr/bin/node $SERVER_ABS
Restart=on-failure
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
  systemctl daemon-reload
  systemctl enable coach-admin.service
  systemctl restart coach-admin.service
  sleep 2
  systemctl --no-pager --full status coach-admin.service || true
fi

# Seed from .env only (never echo passwords)
if [[ -f "$ROOT/.env" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ROOT/.env"
  set +a
  if [[ -n "${COACH_ADMIN_PASSWORD:-}" && -f "$ROOT/seed-admin.mjs" ]]; then
    COACH_DATA_DIR="$ROOT/.data" node "$ROOT/seed-admin.mjs" || true
  fi
  if [[ -n "${COACH_SEED_PASSWORD:-}" && -f "$ROOT/seed-nange.mjs" ]]; then
    COACH_DATA_DIR="$ROOT/.data" node "$ROOT/seed-nange.mjs" || true
  fi
fi

code="$(curl -sS -o /dev/null -w '%{http_code}' http://127.0.0.1:43128/coach/api/health || true)"
echo "local_health=$code BUILD_ID=$(cat "$ROOT/BUILD_ID")"
echo "NOTE: prod coach_accounts SQL migrate NOT run (needs Yanqing OK). Local JSON only."
echo "Add nginx location /coach then nginx -t && reload. Snippet: $KIT_DIR/nginx-coach.conf.snippet"
