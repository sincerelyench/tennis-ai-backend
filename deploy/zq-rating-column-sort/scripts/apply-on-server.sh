#!/usr/bin/env bash
# ZQ-207 · Fix ladder 「评分」 column header → immediate whole-table sort.
#
# Surgical inject on components/friends-view.tsx only.
# Do NOT run next build on the prod box — off-box build then sync .next
# (workflows/prod-offbox-next-build.md / deploy/prod-offbox-build/).
#
# MUST stack on a tree that already has:
#   - #196 动态 Tab (zq-moments-tab)
#   - #193 评分暂定 / 积分列 (zq-points-ranking)
#   - #200 / ZQ-206 半秒缓存 (zq-ladder-half-second) — BUILD tip 7YPgRF9QyLlteOBPNXltU
# A points/ladder-only .next previously wiped 动态 — never sync a single-kit build.
set -euo pipefail

ROOT="${1:-${ROOT:-/opt/tennis-ai}}"
PATCH_DIR="$(cd "$(dirname "$0")/.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="$ROOT/.zq-rating-column-sort-backup-$STAMP"

if [[ -f "$(cd "$(dirname "$0")/../../scripts" && pwd)/forbid-onbox-build.sh" ]]; then
  # shellcheck disable=SC1091
  source "$(cd "$(dirname "$0")/../../scripts" && pwd)/forbid-onbox-build.sh" || true
fi

FV="$ROOT/components/friends-view.tsx"
if [[ ! -f "$FV" ]]; then
  echo "FAIL: missing $FV" >&2
  exit 1
fi

echo "==> Backup -> $BACKUP"
mkdir -p "$BACKUP/components"
cp -a "$FV" "$BACKUP/components/friends-view.tsx"

echo "==> Inject ZQ-207 one-shot SSR defer + optimistic column sort"
python3 "$PATCH_DIR/scripts/inject-fix-rating-column-sort.py" "$FV"

echo "==> Sanity"
grep -n "ZQ-207\|ladderSsrDeferDoneRef\|optimistic-column-sort\|one-shot-ssr-defer\|data-ladder-sort=\"rating\"\|metric: ladderSort" \
  "$FV" | head -40

if ! grep -q 'ZQ-207 one-shot-ssr-defer' "$FV"; then
  echo "FAIL: one-shot defer mark missing" >&2
  exit 1
fi
if ! grep -q 'ZQ-207 optimistic-column-sort' "$FV"; then
  echo "FAIL: optimistic sort mark missing" >&2
  exit 1
fi
if ! grep -q 'data-ladder-sort="rating"' "$FV"; then
  echo "FAIL: rating column header missing — re-apply zq-points-ranking first" >&2
  exit 1
fi

# Coexist guards (warn only — deploy worker must verify before sync)
if [[ -f "$ROOT/components/app-shell.tsx" ]]; then
  if ! grep -qE 'key: "moments"|nav.moments' "$ROOT/components/app-shell.tsx"; then
    echo "WARN: moments nav missing in app-shell — re-apply zq-moments-tab before offbox sync" >&2
  fi
fi
if [[ -f "$ROOT/app/api/friends/ladder/route.ts" ]]; then
  if ! grep -q 'getCachedLadderResponse\|ladder-response-cache' "$ROOT/app/api/friends/ladder/route.ts"; then
    echo "WARN: ladder response cache missing — re-apply zq-ladder-half-second before offbox sync" >&2
  fi
  if ! grep -q 'ratingProvisional\|isRatingProvisional' "$ROOT/app/api/friends/ladder/route.ts"; then
    echo "WARN: ratingProvisional missing — re-apply zq-points-ranking before offbox sync" >&2
  fi
fi

echo "==> MP note"
mkdir -p /var/www/apk 2>/dev/null || true
if [[ -f "$PATCH_DIR/mp-patch/ZQ-RATING-COLUMN-SORT-NOTE.txt" ]]; then
  cp -a "$PATCH_DIR/mp-patch/ZQ-RATING-COLUMN-SORT-NOTE.txt" \
    /var/www/apk/ZQ-RATING-COLUMN-SORT-NOTE.txt 2>/dev/null || true
fi

echo "OK ZQ-207 applied to $ROOT (backup $BACKUP)"
echo "NEXT: offbox next build of THIS stacked tree → sync-next-artifact.sh → restart tennis-ai"
echo "Do NOT next build / rm -rf .next on 8.216.53.29"
