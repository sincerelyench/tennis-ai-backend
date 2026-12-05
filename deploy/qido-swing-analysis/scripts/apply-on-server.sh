#!/usr/bin/env bash
# ZQ-184: 涨球乐挥拍测评。页面在东京，分析转发到 QIDO。不在本机 next build。
set -euo pipefail

ROOT="${1:-${ROOT:-/opt/tennis-ai}}"
PATCH_DIR="$(cd "$(dirname "$0")/.." && pwd)"
KIT="$PATCH_DIR/opt-patch"

echo "==> Install swing API, page, and lib"
mkdir -p \
  "$ROOT/lib" \
  "$ROOT/app/api/swing/analyze" \
  "$ROOT/app/api/swing/health" \
  "$ROOT/app/api/swing/jobs/[id]/report" \
  "$ROOT/app/api/swing/jobs/[id]/ai" \
  "$ROOT/app/api/swing/media" \
  "$ROOT/app/(main)/analysis/swing" \
  "$ROOT/data"

cp -a "$KIT/lib/qido-swing.ts" "$ROOT/lib/qido-swing.ts"
cp -a "$KIT/app/api/swing/analyze/route.ts" "$ROOT/app/api/swing/analyze/route.ts"
cp -a "$KIT/app/api/swing/health/route.ts" "$ROOT/app/api/swing/health/route.ts"
cp -a "$KIT/app/api/swing/jobs/route.ts" "$ROOT/app/api/swing/jobs/route.ts"
cp -a "$KIT/app/api/swing/jobs/[id]/route.ts" "$ROOT/app/api/swing/jobs/[id]/route.ts"
cp -a "$KIT/app/api/swing/jobs/[id]/report/route.ts" "$ROOT/app/api/swing/jobs/[id]/report/route.ts"
cp -a "$KIT/app/api/swing/jobs/[id]/ai/route.ts" "$ROOT/app/api/swing/jobs/[id]/ai/route.ts"
cp -a "$KIT/app/api/swing/media/route.ts" "$ROOT/app/api/swing/media/route.ts"
cp -a "$KIT/app/(main)/analysis/swing/page.tsx" "$ROOT/app/(main)/analysis/swing/page.tsx"

python3 "$PATCH_DIR/scripts/patch-entry.py" "$ROOT" "$KIT/app/(main)/analysis/layout.tsx"

if [[ -f "$ROOT/.env" ]] && ! grep -q '^QIDO_API_BASE=' "$ROOT/.env"; then
  printf '\nQIDO_API_BASE=https://qido.47.93.203.28.sslip.io\n' >> "$ROOT/.env"
  echo "QIDO_API_BASE appended to .env"
fi

if id tennis >/dev/null 2>&1; then
  chown -R tennis:tennis \
    "$ROOT/lib/qido-swing.ts" \
    "$ROOT/app/api/swing" \
    "$ROOT/app/(main)/analysis/swing" \
    "$ROOT/app/(main)/analysis/layout.tsx" \
    "$ROOT/components/coach-view.tsx"
fi

# shellcheck disable=SC1091
source "$PATCH_DIR/../scripts/forbid-onbox-build.sh"
finish_apply_next_or_refuse "$ROOT"
