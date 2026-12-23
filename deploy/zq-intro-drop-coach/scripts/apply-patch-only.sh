#!/usr/bin/env bash
# ZQ-212: drop 找教练 from login intro — patch sources only.
set -euo pipefail

ROOT="${1:-${ROOT:-/opt/tennis-ai}}"
PATCH_DIR="$(cd "$(dirname "$0")/.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="$ROOT/.zq-intro-drop-coach-backup-$STAMP"

if [[ ! -d "$ROOT" || ! -f "$ROOT/package.json" ]]; then
  echo "Not a tennis-ai app root: $ROOT" >&2
  exit 1
fi

echo "==> Backup intro sources -> $BACKUP"
mkdir -p "$BACKUP/lib/i18n" "$BACKUP/components" "$BACKUP/app"
for rel in \
  lib/i18n/messages.ts \
  lib/messages.ts \
  components/onboarding.tsx \
  components/login-view.tsx \
  app/login/page.tsx
 do
  if [[ -e "$ROOT/$rel" ]]; then
    mkdir -p "$BACKUP/$(dirname "$rel")"
    cp -a "$ROOT/$rel" "$BACKUP/$rel"
  fi
done

echo "==> Replace intro lead / drop 找教练 wording"
python3 "$PATCH_DIR/scripts/patch-intro-copy.py" "$ROOT"

echo "==> Drop fourth coach selling point from onboarding list"
python3 "$PATCH_DIR/scripts/patch-onboarding-list.py" "$ROOT"

# Optional mini-program tree if present next to the web root.
for mp in "$ROOT/../mp-weixin" "/var/www/apk/mp-weixin" "$ROOT/mp-weixin" "$ROOT/miniprogram"; do
  if [[ -f "$mp/pages/home/home.wxml" ]]; then
    echo "==> Patch mini-program home copy at $mp"
    python3 "$PATCH_DIR/scripts/patch-mp-home.py" "$mp"
  fi
done

echo "BACKUP=$BACKUP"
echo "OK: sources patched; build off-box then sync-next-artifact."
echo "Do NOT next build on this host. Do NOT rm -rf .next/*."
echo "Do NOT change ladder columns, 评分暂定 copy, or bottom tabs."
