#!/usr/bin/env bash
# ZQ-204: twin-name score attribution — source only, no on-box next build.
set -euo pipefail
ROOT="${1:-${ROOT:-/opt/tennis-ai}}"
PATCH_DIR="$(cd "$(dirname "$0")/.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="$ROOT/.zq204-yanqing-ladder-miss-backup-$STAMP"
mkdir -p "$BACKUP"
cp -a "$ROOT/lib/match-scores.ts" "$BACKUP/match-scores.ts"
cp -a "$PATCH_DIR/opt-patch/lib/match-scores.ts" "$ROOT/lib/match-scores.ts"
grep -n "ZQ-204" "$ROOT/lib/match-scores.ts" | head
echo "BACKUP=$BACKUP"
echo "Next: off-box next build + sync-next-artifact.sh"
