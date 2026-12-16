#!/usr/bin/env bash
# ZQ-210 · 积分/评分列头升降序切换（整表高→低 / 低→高）
#
# Patches:
#   components/friends-view.tsx  — toggle asc/desc + optimistic + order= query
#   app/api/friends/ladder/route.ts — parseOrder + sort both metrics
#   lib/ladder-response-cache.ts — cache key includes order
#
# MUST stack on the live same tree that already has:
#   - #196 动态 Tab
#   - #193/#199 评分暂定 + 积分列
#   - #200 / ZQ-206 半秒缓存
#   - ZQ-209 列头立刻排序 (one-shot + optimistic)
#   - ZQ-208 赢球权重 (BUILD tip qBr3lIQJ…)
# Never sync a single-kit .next — that previously wiped 动态.
#
# Do NOT next build / rm -rf .next on 8.216.53.29.
# Off-box build → sync-next-artifact.sh → systemctl restart tennis-ai.
set -euo pipefail

ROOT="${1:-${ROOT:-/opt/tennis-ai}}"
PATCH_DIR="$(cd "$(dirname "$0")/.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="$ROOT/.zq-points-sort-direction-backup-$STAMP"

if [[ -f "$(cd "$(dirname "$0")/../../scripts" && pwd)/forbid-onbox-build.sh" ]]; then
  # shellcheck disable=SC1091
  source "$(cd "$(dirname "$0")/../../scripts" && pwd)/forbid-onbox-build.sh" || true
fi

FV="$ROOT/components/friends-view.tsx"
ROUTE="$ROOT/app/api/friends/ladder/route.ts"
CACHE="$ROOT/lib/ladder-response-cache.ts"

if [[ ! -f "$FV" ]]; then
  echo "FAIL: missing $FV" >&2
  exit 1
fi
if [[ ! -f "$ROUTE" ]]; then
  echo "FAIL: missing $ROUTE" >&2
  exit 1
fi

echo "==> Backup -> $BACKUP"
mkdir -p "$BACKUP/components" "$BACKUP/app/api/friends/ladder" "$BACKUP/lib"
cp -a "$FV" "$BACKUP/components/friends-view.tsx"
cp -a "$ROUTE" "$BACKUP/app/api/friends/ladder/route.ts"
if [[ -f "$CACHE" ]]; then
  cp -a "$CACHE" "$BACKUP/lib/ladder-response-cache.ts"
fi

echo "==> Inject ZQ-210 API order=asc|desc"
python3 "$PATCH_DIR/scripts/inject-fix-sort-direction-api.py" "$ROOT"

echo "==> Inject ZQ-210 UI toggle + optimistic dir"
python3 "$PATCH_DIR/scripts/inject-fix-sort-direction-ui.py" "$FV"

echo "==> Sanity"
grep -n "ZQ-210\|ladderSortDir\|order: ladderSortDir\|parseOrder\|dirMul\|data-ladder-sort-dir" \
  "$FV" "$ROUTE" ${CACHE:+"$CACHE"} 2>/dev/null | head -60

if ! grep -q 'ladderSortDir' "$FV"; then
  echo "FAIL: ladderSortDir missing in friends-view" >&2
  exit 1
fi
if ! grep -q 'order: ladderSortDir' "$FV"; then
  echo "FAIL: order param missing in friends-view fetch" >&2
  exit 1
fi
if ! grep -q 'ZQ-210 optimistic-sort-direction' "$FV"; then
  echo "FAIL: optimistic dir mark missing" >&2
  exit 1
fi
if ! grep -q 'ZQ-210 sync-onclick-sort' "$FV"; then
  echo "FAIL: sync onClick sort missing (paint-race fix)" >&2
  exit 1
fi
if ! grep -q 'useLayoutEffect' "$FV"; then
  echo "FAIL: useLayoutEffect missing (paint-race fix)" >&2
  exit 1
fi
if ! grep -q 'sortLadderRowsByMetric' "$FV"; then
  echo "FAIL: sortLadderRowsByMetric helper missing" >&2
  exit 1
fi
if ! grep -q 'ZQ-210 display-sort-respect-dir' "$FV"; then
  echo "FAIL: display-sort-respect-dir missing (self-inject must not force rating order)" >&2
  exit 1
fi
if ! grep -q 'applyLadderDir' "$FV"; then
  echo "FAIL: applyLadderDir missing in friends-view display list" >&2
  exit 1
fi
if ! grep -q 'parseOrder' "$ROUTE"; then
  echo "FAIL: parseOrder missing in ladder route" >&2
  exit 1
fi
if ! grep -q 'dirMul' "$ROUTE"; then
  echo "FAIL: dirMul sort missing in ladder route" >&2
  exit 1
fi

# Coexist guards (warn)
if [[ -f "$ROOT/components/app-shell.tsx" ]]; then
  if ! grep -qE 'key: "moments"|nav.moments' "$ROOT/components/app-shell.tsx"; then
    echo "WARN: moments nav missing — re-apply zq-moments-tab before offbox sync" >&2
  fi
fi
if [[ -f "$CACHE" ]] && ! grep -q 'order' "$CACHE"; then
  echo "WARN: ladder cache key may lack order — ascending/descending could collide" >&2
fi
if ! grep -qE 'ZQ-209 one-shot-ssr-defer|ZQ-207 one-shot-ssr-defer|ladderSsrDeferDoneRef' "$FV"; then
  echo "WARN: one-shot SSR defer missing — column clicks may lag ~2.5s; re-apply ZQ-209" >&2
fi

echo "==> MP note"
mkdir -p /var/www/apk 2>/dev/null || true
if [[ -f "$PATCH_DIR/mp-patch/ZQ-POINTS-SORT-DIRECTION-NOTE.txt" ]]; then
  cp -a "$PATCH_DIR/mp-patch/ZQ-POINTS-SORT-DIRECTION-NOTE.txt" \
    /var/www/apk/ZQ-POINTS-SORT-DIRECTION-NOTE.txt 2>/dev/null || true
fi

echo "OK ZQ-210 applied to $ROOT (backup $BACKUP)"
echo "NEXT: offbox next build of THIS stacked tree → sync-next-artifact.sh → restart tennis-ai"
echo "Do NOT next build / rm -rf .next on 8.216.53.29"
