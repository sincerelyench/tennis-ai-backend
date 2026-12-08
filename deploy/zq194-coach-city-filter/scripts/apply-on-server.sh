#!/usr/bin/env bash
# ZQ-194: city filter for published real coaches (AI not filtered).
# Copies source only. Do NOT run next build on the prod box — off-box build then sync.
# Apply AFTER ZQ-193 compose-first kit (or on a tree that already has it).
set -euo pipefail

ROOT="${1:-${ROOT:-/opt/tennis-ai}}"
PATCH_DIR="$(cd "$(dirname "$0")/.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="$ROOT/.zq194-coach-city-filter-backup-$STAMP"

if [[ -f "$(cd "$(dirname "$0")/../../scripts" && pwd)/forbid-onbox-build.sh" ]]; then
  # shellcheck disable=SC1091
  source "$(cd "$(dirname "$0")/../../scripts" && pwd)/forbid-onbox-build.sh" || true
fi

echo "==> Backup source -> $BACKUP"
mkdir -p "$BACKUP"

copy_bak() {
  local rel="$1"
  if [[ -e "$ROOT/$rel" ]]; then
    mkdir -p "$BACKUP/$(dirname "$rel")"
    cp -a "$ROOT/$rel" "$BACKUP/$rel"
  fi
}

copy_bak components/coach-view.tsx
copy_bak components/coach-chat-personas.tsx
copy_bak components/player-coach-picker.tsx
copy_bak components/coach-select-section.tsx
copy_bak lib/coach-city.ts
copy_bak lib/coach-selection.ts
copy_bak lib/coach-publish.ts
copy_bak app/api/coaches/route.ts
copy_bak app/api/player/coach/route.ts

echo "==> Install opt-patch (no next build here)"
mkdir -p "$ROOT/components" "$ROOT/lib" \
  "$ROOT/app/api/coaches" \
  "$ROOT/app/api/player/coach"

cp -a "$PATCH_DIR/opt-patch/components/coach-view.tsx" "$ROOT/components/coach-view.tsx"
cp -a "$PATCH_DIR/opt-patch/components/coach-chat-personas.tsx" "$ROOT/components/coach-chat-personas.tsx"
cp -a "$PATCH_DIR/opt-patch/components/player-coach-picker.tsx" "$ROOT/components/player-coach-picker.tsx"
cp -a "$PATCH_DIR/opt-patch/components/coach-select-section.tsx" "$ROOT/components/coach-select-section.tsx"
cp -a "$PATCH_DIR/opt-patch/lib/coach-city.ts" "$ROOT/lib/coach-city.ts"
cp -a "$PATCH_DIR/opt-patch/lib/coach-selection.ts" "$ROOT/lib/coach-selection.ts"
cp -a "$PATCH_DIR/opt-patch/lib/coach-publish.ts" "$ROOT/lib/coach-publish.ts"
cp -a "$PATCH_DIR/opt-patch/app/api/coaches/route.ts" "$ROOT/app/api/coaches/route.ts"
cp -a "$PATCH_DIR/opt-patch/app/api/player/coach/route.ts" "$ROOT/app/api/player/coach/route.ts"

echo "==> Done. Next: off-box next build + sync .next artifact."
echo "BACKUP=$BACKUP"
echo "NOTE=requires @/lib/cities on prod (ladder already ships it); no payment / no user DB writes beyond optional profile cityId PATCH from UI"
