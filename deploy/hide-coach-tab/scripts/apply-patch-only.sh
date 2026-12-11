#!/usr/bin/env bash
# ZQ-202: hide bottom-nav 「教练」 — patch sources only (no build / no .next touch).
set -euo pipefail

ROOT="${1:-${ROOT:-/opt/tennis-ai}}"
PATCH_DIR="$(cd "$(dirname "$0")/.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="$ROOT/.hide-coach-tab-backup-$STAMP"

if [[ ! -d "$ROOT" || ! -f "$ROOT/package.json" ]]; then
  echo "Not a tennis-ai app root: $ROOT" >&2
  exit 1
fi

echo "==> Backup source -> $BACKUP"
mkdir -p "$BACKUP/lib" "$BACKUP/components" "$BACKUP/app/(main)/coach"
if [[ -e "$ROOT/lib/feature-flags.ts" ]]; then
  cp -a "$ROOT/lib/feature-flags.ts" "$BACKUP/lib/feature-flags.ts"
fi
if [[ -e "$ROOT/components/app-shell.tsx" ]]; then
  cp -a "$ROOT/components/app-shell.tsx" "$BACKUP/components/app-shell.tsx"
fi
if [[ -e "$ROOT/app/(main)/coach/layout.tsx" ]]; then
  cp -a "$ROOT/app/(main)/coach/layout.tsx" "$BACKUP/app/(main)/coach/layout.tsx"
fi

echo "==> Install feature-flags (SHOW_COACH_TAB=false)"
mkdir -p "$ROOT/lib"
cp -a "$PATCH_DIR/opt-patch/lib/feature-flags.ts" "$ROOT/lib/feature-flags.ts"
chown tennis:tennis "$ROOT/lib/feature-flags.ts" 2>/dev/null || true

echo "==> Install coach layout redirect"
mkdir -p "$ROOT/app/(main)/coach"
cp -a "$PATCH_DIR/opt-patch/app/(main)/coach/layout.tsx" "$ROOT/app/(main)/coach/layout.tsx"
chown tennis:tennis "$ROOT/app/(main)/coach/layout.tsx" 2>/dev/null || true

echo "==> Inject app-shell SHOW_COACH_TAB filter (surgical)"
python3 "$PATCH_DIR/scripts/inject-app-shell-hide-coach.py" "$ROOT"

echo "==> Inject middleware /coach → ladder before auth wall"
if [[ -e "$ROOT/middleware.ts" ]]; then
  mkdir -p "$BACKUP"
  cp -a "$ROOT/middleware.ts" "$BACKUP/middleware.ts"
fi
python3 "$PATCH_DIR/scripts/inject-middleware-hide-coach.py" "$ROOT"

echo "BACKUP=$BACKUP"
grep -n 'SHOW_COACH_TAB\|SHOW_ANALYSIS_TAB\|COACH_HIDDEN_REDIRECT' "$ROOT/lib/feature-flags.ts" || true
echo "OK: sources patched; build off-box then sync-next-artifact."
echo "Re-open later: set SHOW_COACH_TAB=true in lib/feature-flags.ts + off-box rebuild + sync."
