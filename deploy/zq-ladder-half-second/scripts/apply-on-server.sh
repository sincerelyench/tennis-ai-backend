#!/usr/bin/env bash
# ZQ-206 · 排行榜半秒加载
# Copies cache module + ladder route; surgical injects for invalidate / default
# nav / defer SSR refetch. Do NOT run next build on the prod box — off-box
# build then sync .next (workflows/prod-offbox-next-build.md).
#
# MUST stack with live 动态 Tab (#196) + 评分暂定 (#193) in the SAME offbox tree
# before sync — a points/ladder-only .next previously wiped 动态.
set -euo pipefail

ROOT="${1:-${ROOT:-/opt/tennis-ai}}"
PATCH_DIR="$(cd "$(dirname "$0")/.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="$ROOT/.zq-ladder-half-second-backup-$STAMP"

if [[ -f "$(cd "$(dirname "$0")/../../scripts" && pwd)/forbid-onbox-build.sh" ]]; then
  # shellcheck disable=SC1091
  source "$(cd "$(dirname "$0")/../../scripts" && pwd)/forbid-onbox-build.sh" || true
fi

echo "==> Backup -> $BACKUP"
mkdir -p "$BACKUP/lib" "$BACKUP/components" "$BACKUP/app/api/friends/ladder" "$BACKUP/app/(main)"

copy_bak() {
  local rel="$1"
  if [[ -e "$ROOT/$rel" ]]; then
    mkdir -p "$BACKUP/$(dirname "$rel")"
    cp -a "$ROOT/$rel" "$BACKUP/$rel"
  fi
}

copy_bak lib/ladder-response-cache.ts
copy_bak app/api/friends/ladder/route.ts
copy_bak app/\(main\)/page.tsx
copy_bak app/\(main\)/profile/page.tsx
copy_bak components/friends-view.tsx
copy_bak components/app-shell.tsx
copy_bak lib/match-scores.ts
copy_bak lib/apply-ladder-points.ts
copy_bak lib/friends-ssr-seed.ts
copy_bak middleware.ts

echo "==> Install cache + ladder route + root redirect"
mkdir -p "$ROOT/lib" "$ROOT/app/api/friends/ladder" "$ROOT/app/(main)"
cp -a "$PATCH_DIR/opt-patch/lib/ladder-response-cache.ts" "$ROOT/lib/ladder-response-cache.ts"
cp -a "$PATCH_DIR/opt-patch/app/api/friends/ladder/route.ts" "$ROOT/app/api/friends/ladder/route.ts"
cp -a "$PATCH_DIR/opt-patch/app/(main)/page.tsx" "$ROOT/app/(main)/page.tsx"

echo "==> Default nav: move 我的 → /profile; root redirects to /ladder"
python3 "$PATCH_DIR/scripts/inject-default-ladder-nav.py" "$ROOT"
python3 "$PATCH_DIR/scripts/inject-middleware-default-ladder.py" "$ROOT/middleware.ts"

echo "==> Invalidate cache on confirm / points apply"
python3 "$PATCH_DIR/scripts/inject-invalidate-on-confirm.py" "$ROOT"

echo "==> Defer client ladder refetch when SSR seeded"
python3 "$PATCH_DIR/scripts/inject-defer-ssr-refetch.py" "$ROOT/components/friends-view.tsx"

echo "==> MP note"
mkdir -p /var/www/apk 2>/dev/null || true
if [[ -f "$PATCH_DIR/mp-patch/ZQ-LADDER-HALF-SECOND-NOTE.txt" ]]; then
  cp -a "$PATCH_DIR/mp-patch/ZQ-LADDER-HALF-SECOND-NOTE.txt" \
    /var/www/apk/ZQ-LADDER-HALF-SECOND-NOTE.txt 2>/dev/null || true
fi

echo "==> Sanity"
grep -n "ladder-response-cache\|getCachedLadderResponse\|ZQ-206" \
  "$ROOT/app/api/friends/ladder/route.ts" | head -20
grep -n "invalidateLadderResponseCache\|ZQ-206" \
  "$ROOT/lib/match-scores.ts" "$ROOT/lib/apply-ladder-points.ts" | head -20
grep -n "ZQ-206 defer-ssr-refetch\|initialLadderRows" \
  "$ROOT/components/friends-view.tsx" | head -20
grep -n 'href: "/profile"\|ZQ-206 default-ladder' \
  "$ROOT/components/app-shell.tsx" | head -12
grep -n 'redirect("/ladder")' "$ROOT/app/(main)/page.tsx" | head -5
test -f "$ROOT/app/(main)/profile/page.tsx"

# Preserve 动态 + 评分暂定 markers (do not require rebuild here)
if ! grep -q 'key: "moments"\|nav.moments' "$ROOT/components/app-shell.tsx"; then
  echo "WARN: moments nav missing in app-shell — re-apply zq-moments-tab before offbox sync" >&2
fi
if ! grep -q 'ratingProvisional\|isRatingProvisional' \
  "$ROOT/app/api/friends/ladder/route.ts" "$ROOT/components/friends-view.tsx"; then
  echo "WARN: ratingProvisional markers missing — re-apply zq-points-ranking tip before sync" >&2
fi

if [[ -f "$(cd "$(dirname "$0")/../../scripts" && pwd)/forbid-onbox-build.sh" ]]; then
  # shellcheck disable=SC1091
  source "$(cd "$(dirname "$0")/../../scripts" && pwd)/forbid-onbox-build.sh"
  finish_apply_next_or_refuse "$ROOT" || true
fi

echo "OK ZQ-206 source applied at $ROOT (offbox build + sync still required)"
echo "STACK: apply moments (#196) + points/rating (#193) + this kit in ONE tree before sync."
