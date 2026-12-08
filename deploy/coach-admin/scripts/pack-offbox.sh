#!/usr/bin/env bash
# Off-box pack for apps/coach (Next standalone). Never run on 8.216.53.29.
# Usage (from repo root or apps/coach):
#   bash deploy/coach-admin/scripts/pack-offbox.sh [/path/to/out.tgz]
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
APP="$REPO_ROOT/apps/coach"
OUT_IN="${1:-$REPO_ROOT/outputs/coach-admin-standalone.tgz}"
# Resolve OUT before any cd (relative paths are vs caller cwd)
if [[ "$OUT_IN" = /* ]]; then
  OUT="$OUT_IN"
else
  OUT="$(pwd)/$OUT_IN"
fi
STAGE="$(mktemp -d /tmp/coach-pack-XXXXXX)"
trap 'rm -rf "$STAGE"' EXIT

[[ -f "$APP/package.json" ]] || { echo "missing $APP" >&2; exit 1; }

echo "==> Build apps/coach (off-box)"
cd "$APP"
if [[ ! -d node_modules ]]; then
  npm ci
fi
NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=1536}" npm run build

[[ -f "$APP/.next/BUILD_ID" ]] || { echo "no BUILD_ID" >&2; exit 1; }
[[ -d "$APP/.next/standalone" ]] || { echo "standalone output missing — check next.config output" >&2; exit 1; }

echo "==> Assemble standalone tree"
# next standalone may nest as standalone/apps/coach or standalone/
STANDALONE="$APP/.next/standalone"
if [[ -f "$STANDALONE/apps/coach/server.js" ]]; then
  SERVER_ROOT="$STANDALONE/apps/coach"
elif [[ -f "$STANDALONE/server.js" ]]; then
  SERVER_ROOT="$STANDALONE"
else
  echo "cannot find server.js under standalone" >&2
  find "$STANDALONE" -name server.js | head
  exit 1
fi

mkdir -p "$STAGE/app"
# Copy whole standalone node runtime (includes nested node_modules)
if command -v rsync >/dev/null 2>&1; then
  rsync -a "$STANDALONE"/ "$STAGE/app/"
else
  cp -a "$STANDALONE"/. "$STAGE/app/"
fi

# static + public must sit next to the server entry's .next/
if [[ -f "$STAGE/app/apps/coach/server.js" ]]; then
  DEST="$STAGE/app/apps/coach"
else
  DEST="$STAGE/app"
fi
mkdir -p "$DEST/.next/static" "$DEST/public"
if command -v rsync >/dev/null 2>&1; then
  rsync -a "$APP/.next/static"/ "$DEST/.next/static"/
  rsync -a "$APP/public"/ "$DEST/public"/
else
  cp -a "$APP/.next/static"/. "$DEST/.next/static/"
  cp -a "$APP/public"/. "$DEST/public/"
fi
# ship schema + seed helper for ops (no secrets)
mkdir -p "$STAGE/meta"
cp "$APP/schema/001_coach_accounts.sql" "$STAGE/meta/"
cp "$APP/scripts/seed-nange.mjs" "$STAGE/meta/"
cp "$APP/scripts/seed-admin.mjs" "$STAGE/meta/"
cp "$APP/.env.example" "$STAGE/meta/"
echo "$(cat "$APP/.next/BUILD_ID")" > "$STAGE/BUILD_ID"
# record where server.js lives relative to STAGE/app
python3 - <<PY
from pathlib import Path
root = Path("$STAGE/app")
hits = list(root.rglob("server.js"))
print("server_js_candidates:", [str(h.relative_to(root)) for h in hits[:5]])
rel = None
for h in hits:
    if h.name == "server.js":
        rel = str(h.relative_to(root))
        break
Path("$STAGE/SERVER_JS_REL").write_text(rel or "server.js")
print("SERVER_JS_REL=", rel)
PY

mkdir -p "$(dirname "$OUT")"
tar -C "$STAGE" -czf "$OUT" app meta BUILD_ID SERVER_JS_REL
echo "PACKED=$OUT"
echo "BUILD_ID=$(cat "$STAGE/BUILD_ID")"
ls -lh "$OUT"
