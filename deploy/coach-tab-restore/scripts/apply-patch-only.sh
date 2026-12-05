#!/usr/bin/env bash
# Patch sources on prod without touching .next / without building.
set -euo pipefail

ROOT="${1:-${ROOT:-/opt/tennis-ai}}"
PATCH_DIR="$(cd "$(dirname "$0")/.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="$ROOT/.coach-tab-restore-backup-$STAMP"

echo "==> Backup source -> $BACKUP"
mkdir -p "$BACKUP/lib"
if [[ -e "$ROOT/lib/feature-flags.ts" ]]; then
  cp -a "$ROOT/lib/feature-flags.ts" "$BACKUP/lib/feature-flags.ts"
fi

echo "==> Install opt-patch"
mkdir -p "$ROOT/lib"
cp -a "$PATCH_DIR/opt-patch/lib/feature-flags.ts" "$ROOT/lib/feature-flags.ts"
chown tennis:tennis "$ROOT/lib/feature-flags.ts" 2>/dev/null || true

echo "BACKUP=$BACKUP"
grep -n 'SHOW_COACH_TAB\|SHOW_ANALYSIS_TAB' "$ROOT/lib/feature-flags.ts"
echo "OK: sources patched; build off-box then sync-next-artifact."
