#!/usr/bin/env bash
# ZQ-197: ladder/约球 subscribe resume + initiator invite_accepted WeChat push
# Copies source only. Do NOT run next build on the prod box — off-box build then sync.
set -euo pipefail

ROOT="${1:-${ROOT:-/opt/tennis-ai}}"
PATCH_DIR="$(cd "$(dirname "$0")/.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="$ROOT/.zq197-ladder-invite-subscribe-resume-backup-$STAMP"

if [[ -f "$(cd "$(dirname "$0")/../../scripts" && pwd)/forbid-onbox-build.sh" ]]; then
  # shellcheck disable=SC1091
  source "$(cd "$(dirname "$0")/../../scripts" && pwd)/forbid-onbox-build.sh" || true
fi

echo "==> Backup source -> $BACKUP"
mkdir -p "$BACKUP/lib" "$BACKUP/components" "$BACKUP/app/api/auth/wechat-subscribe"

copy_bak() {
  local rel="$1"
  if [[ -e "$ROOT/$rel" ]]; then
    mkdir -p "$BACKUP/$(dirname "$rel")"
    cp -a "$ROOT/$rel" "$BACKUP/$rel"
  fi
}

copy_bak lib/mp-subscribe-client.ts
copy_bak lib/wechat-subscribe.ts
copy_bak lib/match-intros.ts
copy_bak components/friends-view.tsx
copy_bak app/api/auth/wechat-subscribe/route.ts

echo "==> Install opt-patch (no next build here)"
mkdir -p "$ROOT/lib" "$ROOT/components" "$ROOT/app/api/auth/wechat-subscribe"
cp -a "$PATCH_DIR/opt-patch/lib/mp-subscribe-client.ts" "$ROOT/lib/mp-subscribe-client.ts"
cp -a "$PATCH_DIR/opt-patch/lib/wechat-subscribe.ts" "$ROOT/lib/wechat-subscribe.ts"
cp -a "$PATCH_DIR/opt-patch/app/api/auth/wechat-subscribe/route.ts" \
  "$ROOT/app/api/auth/wechat-subscribe/route.ts"

echo "==> Surgical inject friends-view (resume + after-invite subscribe)"
python3 "$PATCH_DIR/scripts/inject-friends-invite-resume.py" "$ROOT/components/friends-view.tsx"

echo "==> Surgical inject match-intros accept → initiator WeChat notify payload"
python3 "$PATCH_DIR/scripts/inject-accept-notify.py" "$ROOT/lib/match-intros.ts"

echo "==> Env example (invite_accepted may reuse INVITE id)"
DROPIN_DIR="/etc/systemd/system/tennis-ai.service.d"
mkdir -p "$DROPIN_DIR"
if [[ -f "$PATCH_DIR/wechat-subscribe-tmpl.env.example" ]]; then
  cp -a "$PATCH_DIR/wechat-subscribe-tmpl.env.example" \
    "$DROPIN_DIR/wechat-subscribe-tmpl-zq197.env.example"
fi

echo "==> MP patch note (Yanqing local mp-weixin)"
mkdir -p /var/www/apk 2>/dev/null || true
if [[ -f "$PATCH_DIR/mp-patch/ZQ197-NOTE.txt" ]]; then
  cp -a "$PATCH_DIR/mp-patch/ZQ197-NOTE.txt" /var/www/apk/ZQ197-NOTE.txt 2>/dev/null || true
fi

echo "==> Sanity"
grep -n "requestSubscribeBeforeInvite\|PENDING_INVITE\|requestSubscribeAfterInvite" \
  "$ROOT/lib/mp-subscribe-client.ts" | head -12
grep -n "inviteAcceptedUsesInviteTemplate\|invite_accepted" \
  "$ROOT/lib/wechat-subscribe.ts" | head -12
grep -n "ZQ-197\|before-nav removed\|requestSubscribeAfterInvite\|savePendingInvite" \
  "$ROOT/components/friends-view.tsx" | head -16
grep -n "ZQ-197 invite-accepted\|邀请已接受" "$ROOT/lib/match-intros.ts" | head -8

echo "==> Done. Next: off-box next build + sync .next artifact."
echo "BACKUP=$BACKUP"
echo "NOTE=no on-box next build; sync mp-patch to Yanqing mp-weixin for navigateBack"
echo "NOTE=WECHAT_MP_TMPL_INVITE_ACCEPTED may stay empty — server falls back to INVITE template"
