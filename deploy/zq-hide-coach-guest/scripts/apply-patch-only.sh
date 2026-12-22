#!/usr/bin/env bash
# ZQ-211: hide leftover guest/login/coach surfaces — patch sources only.
set -euo pipefail

ROOT="${1:-${ROOT:-/opt/tennis-ai}}"
PATCH_DIR="$(cd "$(dirname "$0")/.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="$ROOT/.zq-hide-coach-guest-backup-$STAMP"

if [[ ! -d "$ROOT" || ! -f "$ROOT/package.json" ]]; then
  echo "Not a tennis-ai app root: $ROOT" >&2
  exit 1
fi

echo "==> Backup source -> $BACKUP"
mkdir -p "$BACKUP/lib" "$BACKUP/components" "$BACKUP/app"
for rel in \
  lib/feature-flags.ts \
  lib/i18n/messages.ts \
  lib/messages.ts \
  middleware.ts \
  components/app-shell.tsx \
  app/layout.tsx
 do
  if [[ -e "$ROOT/$rel" ]]; then
    mkdir -p "$BACKUP/$(dirname "$rel")"
    cp -a "$ROOT/$rel" "$BACKUP/$rel"
  fi
done

echo "==> Keep SHOW_COACH_TAB=false (surgical)"
python3 "$PATCH_DIR/scripts/ensure-show-coach-false.py" "$ROOT"

echo "==> Redirect layouts for leftover coach routes"
bash "$PATCH_DIR/scripts/install-redirect-layouts.sh" "$ROOT"

echo "==> Middleware: leftover coach/guest-coach/coaches → ladder"
python3 "$PATCH_DIR/scripts/inject-middleware-hide-coach-guest.py" "$ROOT"

echo "==> AppShell client fallback redirect"
python3 "$PATCH_DIR/scripts/inject-app-shell-hide-coach-guest.py" "$ROOT"

echo "==> Visible copy: meta / leftover guest coach pages (keep login onboarding)"
python3 "$PATCH_DIR/scripts/patch-visible-coach-copy.py" "$ROOT"

# Optional mini-program tree if present next to the web root.
for mp in "$ROOT/../mp-weixin" "/var/www/apk/mp-weixin" "$ROOT/mp-weixin"; do
  if [[ -f "$mp/pages/home/home.wxml" ]]; then
    echo "==> Patch mini-program home copy at $mp"
    python3 "$PATCH_DIR/scripts/patch-visible-coach-copy.py" "$mp"
  fi
done

echo "BACKUP=$BACKUP"
grep -n 'SHOW_COACH_TAB' "$ROOT/lib/feature-flags.ts" | head -3 || true
echo "OK: sources patched; build off-box then sync-next-artifact."
echo "Do NOT next build on this host. Do NOT rm -rf .next/*."
