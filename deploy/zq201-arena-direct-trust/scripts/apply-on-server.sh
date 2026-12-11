#!/usr/bin/env bash
# ZQ-201: 擂台 + 允许直接挑战成功 + 信任对方比分
# Copies source only. Do NOT run next build on the prod box — off-box build then sync.
set -euo pipefail

ROOT="${1:-${ROOT:-/opt/tennis-ai}}"
PATCH_DIR="$(cd "$(dirname "$0")/.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="$ROOT/.zq201-arena-direct-trust-backup-$STAMP"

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

copy_bak lib/auth-store.ts
copy_bak lib/session-role.ts
copy_bak lib/match-intros.ts
copy_bak lib/match-scores.ts
copy_bak lib/i18n/messages.ts
copy_bak components/profile-view.tsx
copy_bak components/friends-view.tsx
copy_bak app/api/auth/profile/route.ts
copy_bak app/api/auth/session/route.ts
copy_bak app/api/friends/scores/route.ts
copy_bak app/api/friends/arena/route.ts

echo "==> Install opt-patch (no next build here)"
mkdir -p \
  "$ROOT/lib/i18n" \
  "$ROOT/components" \
  "$ROOT/app/api/auth/profile" \
  "$ROOT/app/api/auth/session" \
  "$ROOT/app/api/friends/scores" \
  "$ROOT/app/api/friends/arena"

cp -a "$PATCH_DIR/opt-patch/lib/auth-store.ts" "$ROOT/lib/auth-store.ts"
cp -a "$PATCH_DIR/opt-patch/lib/session-role.ts" "$ROOT/lib/session-role.ts"
cp -a "$PATCH_DIR/opt-patch/lib/match-intros.ts" "$ROOT/lib/match-intros.ts"
cp -a "$PATCH_DIR/opt-patch/lib/match-scores.ts" "$ROOT/lib/match-scores.ts"
cp -a "$PATCH_DIR/opt-patch/lib/i18n/messages.ts" "$ROOT/lib/i18n/messages.ts"
cp -a "$PATCH_DIR/opt-patch/components/profile-view.tsx" "$ROOT/components/profile-view.tsx"
cp -a "$PATCH_DIR/opt-patch/app/api/auth/profile/route.ts" "$ROOT/app/api/auth/profile/route.ts"
cp -a "$PATCH_DIR/opt-patch/app/api/auth/session/route.ts" "$ROOT/app/api/auth/session/route.ts"
cp -a "$PATCH_DIR/opt-patch/app/api/friends/scores/route.ts" "$ROOT/app/api/friends/scores/route.ts"
cp -a "$PATCH_DIR/opt-patch/app/api/friends/arena/route.ts" "$ROOT/app/api/friends/arena/route.ts"

echo "==> Surgical inject friends-view (擂台 tab; keep other live edits)"
python3 "$PATCH_DIR/scripts/inject-friends-arena.py" "$ROOT/components/friends-view.tsx"
echo "==> Restructure IA: 匹配 keeps results; 擂台 = 摆擂 + public board"
python3 "$PATCH_DIR/scripts/restructure-match-arena-ia.py" "$ROOT/components/friends-view.tsx"
echo "==> Arena success title in 约球成功 list"
python3 "$PATCH_DIR/scripts/patch-arena-success-title.py" "$ROOT"
echo "==> Strip 约球 intro/explanatory copy"
python3 "$PATCH_DIR/scripts/strip-yueqiu-intro-copy.py" "$ROOT"

echo "==> MP patch note (WebView inherits H5; no native page change required)"
mkdir -p /var/www/apk 2>/dev/null || true
if [[ -f "$PATCH_DIR/mp-patch/ZQ201-NOTE.txt" ]]; then
  cp -a "$PATCH_DIR/mp-patch/ZQ201-NOTE.txt" /var/www/apk/ZQ201-NOTE.txt 2>/dev/null || true
fi

echo "==> Sanity"
grep -n "allowDirectChallengeSuccess\|trustOpponentScore\|isAllowDirectChallengeSuccess" \
  "$ROOT/lib/auth-store.ts" | head -12
grep -n "createArenaChallenge\|acceptArenaChallenge\|directByPreference\|kind === \"arena\"" \
  "$ROOT/lib/match-intros.ts" | head -16
grep -n "autoConfirmed\|isTrustOpponentScoreForPhone" "$ROOT/lib/match-scores.ts" | head -8
grep -n "data-settings-allow-direct-challenge\|data-settings-trust-opponent-score" \
  "$ROOT/components/profile-view.tsx" | head -8
grep -n "ZQ-201-arena\|ZQ-201-ia-tabs\|data-match-submode-tabs\|data-arena-host\|data-match-results-panel" \
  "$ROOT/components/friends-view.tsx" | head -20
! grep -q 'data-match-flow-hint\|data-arena-host-hint\|friends.arenaBoardHint' \
  "$ROOT/components/friends-view.tsx"
test -f "$ROOT/app/api/friends/arena/route.ts"
grep -n "listArenaBoard\|arenaBoardPhase" "$ROOT/lib/match-intros.ts" | head -8

echo "==> Done. Next: off-box next build + sync .next artifact."
echo "BACKUP=$BACKUP"
echo "NOTE=no on-box next build; no prod DB seed/backfill without 燕青"
echo "NOTE=defaults off for both settings — existing users unchanged until they toggle"
