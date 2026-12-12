#!/usr/bin/env bash
# ZQ-204: twin-name score attribution + guest ladder middleware — source only.
set -euo pipefail
ROOT="${1:-${ROOT:-/opt/tennis-ai}}"
PATCH_DIR="$(cd "$(dirname "$0")/.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="$ROOT/.zq204-yanqing-ladder-miss-backup-$STAMP"
mkdir -p "$BACKUP"
cp -a "$ROOT/lib/match-scores.ts" "$BACKUP/match-scores.ts" 2>/dev/null || true
cp -a "$ROOT/middleware.ts" "$BACKUP/middleware.ts" 2>/dev/null || true
cp -a "$PATCH_DIR/opt-patch/lib/match-scores.ts" "$ROOT/lib/match-scores.ts"
cp -a "$PATCH_DIR/opt-patch/middleware.ts" "$ROOT/middleware.ts"
grep -n "ZQ-204\|friends/ladder\|tennis/ladder" "$ROOT/lib/match-scores.ts" "$ROOT/middleware.ts" | head -20
echo "BACKUP=$BACKUP"
echo "Next: off-box next build + sync-next-artifact.sh"
