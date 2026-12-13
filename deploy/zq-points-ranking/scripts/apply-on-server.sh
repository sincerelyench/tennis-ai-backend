#!/usr/bin/env bash
# ZQ-200f · 排行榜积分 v2（累计型）
# Copies source + surgical injects. Do NOT run next build on the prod box —
# off-box build then sync .next (see workflows/prod-offbox-next-build.md).
#
# After sync, full historical recompute:
#   bash scripts/backup-db.sh /opt/tennis-ai
#   CONFIRM_BACKFILL=燕青 WRITE=1 bash .../run-backfill-v2-on-server.sh /opt/tennis-ai
set -euo pipefail

ROOT="${1:-${ROOT:-/opt/tennis-ai}}"
PATCH_DIR="$(cd "$(dirname "$0")/.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="$ROOT/.zq-points-ranking-backup-$STAMP"

if [[ -f "$(cd "$(dirname "$0")/../../scripts" && pwd)/forbid-onbox-build.sh" ]]; then
  # shellcheck disable=SC1091
  source "$(cd "$(dirname "$0")/../../scripts" && pwd)/forbid-onbox-build.sh" || true
fi

echo "==> Backup source -> $BACKUP"
mkdir -p "$BACKUP/lib" "$BACKUP/components" "$BACKUP/app/api/friends/ladder" "$BACKUP/lib/i18n"

copy_bak() {
  local rel="$1"
  if [[ -e "$ROOT/$rel" ]]; then
    mkdir -p "$BACKUP/$(dirname "$rel")"
    cp -a "$ROOT/$rel" "$BACKUP/$rel"
  fi
}

copy_bak lib/ladder-points.ts
copy_bak lib/apply-ladder-points.ts
copy_bak lib/auth-store.ts
copy_bak lib/match-scores.ts
copy_bak lib/local-ladder.ts
copy_bak lib/i18n/messages.ts
copy_bak components/friends-view.tsx
copy_bak app/api/friends/ladder/route.ts

echo "==> Install new opt-patch modules + ladder route"
mkdir -p "$ROOT/lib" "$ROOT/app/api/friends/ladder"
cp -a "$PATCH_DIR/opt-patch/lib/ladder-points.ts" "$ROOT/lib/ladder-points.ts"
cp -a "$PATCH_DIR/opt-patch/lib/apply-ladder-points.ts" "$ROOT/lib/apply-ladder-points.ts"
cp -a "$PATCH_DIR/opt-patch/app/api/friends/ladder/route.ts" "$ROOT/app/api/friends/ladder/route.ts"

echo "==> Surgical injects (auth / confirm / friends UI / local-ladder 3dp / i18n)"
python3 "$PATCH_DIR/scripts/inject-auth-points.py" "$ROOT/lib/auth-store.ts"
python3 "$PATCH_DIR/scripts/inject-confirm-points.py" "$ROOT/lib/match-scores.ts"
python3 "$PATCH_DIR/scripts/inject-friends-points-ui.py" "$ROOT/components/friends-view.tsx"
python3 "$PATCH_DIR/scripts/inject-local-ladder-rating3.py" "$ROOT/lib/local-ladder.ts"
python3 "$PATCH_DIR/scripts/inject-messages-points.py" "$ROOT/lib/i18n/messages.ts"

echo "==> MP note (H5 WebView inherits; native shell unchanged)"
mkdir -p /var/www/apk 2>/dev/null || true
if [[ -f "$PATCH_DIR/mp-patch/ZQ-POINTS-RANKING-NOTE.txt" ]]; then
  cp -a "$PATCH_DIR/mp-patch/ZQ-POINTS-RANKING-NOTE.txt" /var/www/apk/ZQ-POINTS-RANKING-NOTE.txt 2>/dev/null || true
fi

echo "==> Sanity"
grep -n "ladder points\|applyUserPointsDelta\|peekUserPoints" "$ROOT/lib/auth-store.ts" | head -12
grep -n "ZQ-200\|applyLadderPointsAfterConfirm" "$ROOT/lib/match-scores.ts" | head -12
grep -n "ladderSort\|four-cols\|name-actions\|points-col\|metricPoints\|pointsProvisional\|toFixed(3)" \
  "$ROOT/components/friends-view.tsx" | head -32
# Must NOT keep the old metric Tab toggle
if grep -q 'data-ladder-metric-toggle="true"' "$ROOT/components/friends-view.tsx"; then
  echo "ERROR: metric Tab toggle still present" >&2
  exit 1
fi
if ! grep -q 'data-ladder-four-cols="true"' "$ROOT/components/friends-view.tsx"; then
  echo "ERROR: four-cols header missing" >&2
  exit 1
fi
if ! grep -q 'data-ladder-name-actions="true"' "$ROOT/components/friends-view.tsx"; then
  echo "ERROR: challenge must sit under name (name-actions)" >&2
  exit 1
fi
if ! grep -q 'const ratingLabel = row.rating.toFixed(3)' "$ROOT/components/friends-view.tsx"; then
  echo "ERROR: 评分列须 toFixed(3)" >&2
  exit 1
fi
if ! grep -q 'String(Math.round(pointsValue))' "$ROOT/components/friends-view.tsx"; then
  echo "ERROR: 积分列须 Math.round 整数显示" >&2
  exit 1
fi
if grep -q 'pointsValue.toFixed(1)' "$ROOT/components/friends-view.tsx"; then
  echo "ERROR: 积分列仍有 toFixed(1)" >&2
  exit 1
fi
if grep -q 'data-ladder-points-provisional\|provisionalNote' \
  "$ROOT/components/friends-view.tsx"; then
  echo "ERROR: 积分列暂定 UI 仍在" >&2
  exit 1
fi
if ! grep -q 'data-ladder-rating-provisional\|ratingProvisionalNote' \
  "$ROOT/components/friends-view.tsx"; then
  echo "ERROR: 评分列暂定 UI 缺失" >&2
  exit 1
fi
if ! grep -q 'isRatingProvisional\|RATING_PROVISIONAL_MATCH_THRESHOLD' \
  "$ROOT/lib/ladder-points.ts"; then
  echo "ERROR: 评分暂定阈值缺失" >&2
  exit 1
fi
if ! grep -q 'pointsSeasonYear\|matchInPointsSeason\|POINTS_TZ' "$ROOT/lib/ladder-points.ts"; then
  echo "ERROR: 赛季年过滤缺失" >&2
  exit 1
fi
if ! grep -Fq 'rating: round3(ratings[p.id])' "$ROOT/lib/local-ladder.ts"; then
  echo "ERROR: local-ladder published rating must use round3" >&2
  exit 1
fi
grep -n "round3\|ZQ-200d\|rating: round" "$ROOT/lib/local-ladder.ts" | head -12
grep -n "metricPoints\|pointsProvisional\|ZQ-200" "$ROOT/lib/i18n/messages.ts" | head -16
grep -n "metric\|pointsProvisional\|pointsFieldsForPlayer\|raw || \"points\"" \
  "$ROOT/app/api/friends/ladder/route.ts" | head -16
test -f "$ROOT/lib/ladder-points.ts"
test -f "$ROOT/lib/apply-ladder-points.ts"

echo "==> Done. Next: off-box next build + sync .next artifact, then v2 backfill."
echo "BACKUP=$BACKUP"
echo "NOTE=no on-box next build"
echo "NOTE=four-surface: web/APK/IPA WebView inherit; mp same H5"
echo "NOTE=评分列三位小数; 积分列整数; 未赛积分=0; 积分无暂定; 评分场次<3标评分暂定; 上海自然年赛季"
echo "NOTE=backfill: CONFIRM_BACKFILL=燕青 WRITE=1 bash $PATCH_DIR/scripts/run-backfill-v2-on-server.sh $ROOT"
echo "NOTE=annual: bash $PATCH_DIR/scripts/annual-points-reset.sh $ROOT  # Jan 1 00:00 CST"
