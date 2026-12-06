#!/usr/bin/env bash
# ZQ-189: 动作指导 → QIDO GPU. UI in coach stroke subtab; analyze via /api/swing → QIDO.
# Never runs next build on the production host.
set -euo pipefail

ROOT="${1:-${ROOT:-/opt/tennis-ai}}"
PATCH_DIR="$(cd "$(dirname "$0")/.." && pwd)"
KIT="$PATCH_DIR/opt-patch"

echo "==> Install QIDO swing API + 动作指导 upload UI"
mkdir -p \
  "$ROOT/lib" \
  "$ROOT/components" \
  "$ROOT/app/api/swing/analyze" \
  "$ROOT/app/api/swing/health" \
  "$ROOT/app/api/swing/jobs/[id]/report" \
  "$ROOT/app/api/swing/jobs/[id]/ai" \
  "$ROOT/app/api/swing/media" \
  "$ROOT/data"

cp -a "$KIT/lib/qido-swing.ts" "$ROOT/lib/qido-swing.ts"
cp -a "$KIT/lib/qido-stroke-map.ts" "$ROOT/lib/qido-stroke-map.ts"
cp -a "$KIT/components/coach-video-upload.tsx" "$ROOT/components/coach-video-upload.tsx"
cp -a "$KIT/app/api/swing/analyze/route.ts" "$ROOT/app/api/swing/analyze/route.ts"
cp -a "$KIT/app/api/swing/health/route.ts" "$ROOT/app/api/swing/health/route.ts"
cp -a "$KIT/app/api/swing/jobs/route.ts" "$ROOT/app/api/swing/jobs/route.ts"
cp -a "$KIT/app/api/swing/jobs/[id]/route.ts" "$ROOT/app/api/swing/jobs/[id]/route.ts"
cp -a "$KIT/app/api/swing/jobs/[id]/report/route.ts" "$ROOT/app/api/swing/jobs/[id]/report/route.ts"
cp -a "$KIT/app/api/swing/jobs/[id]/ai/route.ts" "$ROOT/app/api/swing/jobs/[id]/ai/route.ts"
cp -a "$KIT/app/api/swing/media/route.ts" "$ROOT/app/api/swing/media/route.ts"

python3 "$PATCH_DIR/scripts/patch-middleware-swing-health.py" "$ROOT"

if [[ -f "$ROOT/.env" ]] && ! grep -q '^QIDO_API_BASE=' "$ROOT/.env"; then
  printf '\nQIDO_API_BASE=https://qido.47.93.203.28.sslip.io\n' >> "$ROOT/.env"
  echo "QIDO_API_BASE appended to .env"
fi

if id tennis >/dev/null 2>&1; then
  chown -R tennis:tennis \
    "$ROOT/lib/qido-swing.ts" \
    "$ROOT/lib/qido-stroke-map.ts" \
    "$ROOT/components/coach-video-upload.tsx" \
    "$ROOT/app/api/swing" \
    "$ROOT/middleware.ts" \
    "$ROOT/data" || true
fi

# shellcheck disable=SC1091
source "$PATCH_DIR/../scripts/forbid-onbox-build.sh"
finish_apply_next_or_refuse "$ROOT"
