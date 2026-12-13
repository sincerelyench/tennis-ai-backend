#!/usr/bin/env bash
# ZQ-203 「动态」底栏 Tab（第3个；路由 moments）— patch sources only. NEVER next build on prod.
set -euo pipefail

ROOT="${1:-${ROOT:-/opt/tennis-ai}}"
PATCH_DIR="$(cd "$(dirname "$0")/.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="$ROOT/.zq-moments-tab-backup-$STAMP"

echo "==> Backup -> $BACKUP"
mkdir -p "$BACKUP"

copy_bak() {
  local rel="$1"
  if [[ -e "$ROOT/$rel" ]]; then
    mkdir -p "$BACKUP/$(dirname "$rel")"
    cp -a "$ROOT/$rel" "$BACKUP/$rel"
  fi
}

copy_bak components/app-shell.tsx
copy_bak middleware.ts
copy_bak lib/i18n/messages.ts
copy_bak lib/feature-flags.ts
copy_bak components/moments-view.tsx
copy_bak lib/moments-feed.ts
copy_bak app/\(main\)/moments/page.tsx
copy_bak app/api/guest/moments/route.ts

echo "==> Install new files"
mkdir -p \
  "$ROOT/lib" \
  "$ROOT/lib/i18n" \
  "$ROOT/components" \
  "$ROOT/app/(main)/moments" \
  "$ROOT/app/api/guest/moments"

cp -a "$PATCH_DIR/opt-patch/lib/moments-feed.ts" "$ROOT/lib/moments-feed.ts"
cp -a "$PATCH_DIR/opt-patch/components/moments-view.tsx" "$ROOT/components/moments-view.tsx"
cp -a "$PATCH_DIR/opt-patch/app/(main)/moments/page.tsx" "$ROOT/app/(main)/moments/page.tsx"
cp -a "$PATCH_DIR/opt-patch/app/api/guest/moments/route.ts" "$ROOT/app/api/guest/moments/route.ts"

echo "==> Surgical inject app-shell / middleware / i18n"
python3 "$PATCH_DIR/scripts/inject-app-shell-moments.py" "$ROOT/components/app-shell.tsx"
python3 "$PATCH_DIR/scripts/inject-middleware-moments.py" "$ROOT/middleware.ts"
python3 "$PATCH_DIR/scripts/inject-messages-moments.py" "$ROOT/lib/i18n/messages.ts"
echo "==> Ensure Chinese Tab label is 动态 (3rd)"
python3 "$PATCH_DIR/scripts/rename-zh-dongtai.py" "$ROOT"

echo "==> Sanity"
grep -n 'key: "moments"\|nav.moments\|GUEST_OK' "$ROOT/components/app-shell.tsx" | head -20
grep -n 'isGuestMoments\|/moments\|/api/guest/moments\|/ladder' "$ROOT/middleware.ts" | head -24
grep -n 'moments:\|kindHighlight\|nav:.*moments' "$ROOT/lib/i18n/messages.ts" | head -30
test -f "$ROOT/lib/moments-feed.ts"
test -f "$ROOT/components/moments-view.tsx"
test -f "$ROOT/app/(main)/moments/page.tsx"
test -f "$ROOT/app/api/guest/moments/route.ts"
# Coach still hidden
grep -E 'SHOW_COACH_TAB\s*=\s*false' "$ROOT/lib/feature-flags.ts" >/dev/null

echo "==> Patch-only done. BACKUP=$BACKUP"
echo "NOTE=no on-box next build; off-box build + sync-next-artifact next"
echo "NOTE=no DB backfill / no points formula change"
