#!/usr/bin/env bash
# ZQ-193: network coach message upload progress + multi-coach + split free quota.
# Copies source only. Do NOT run next build on the prod box — off-box build then sync.
set -euo pipefail

ROOT="${1:-${ROOT:-/opt/tennis-ai}}"
PATCH_DIR="$(cd "$(dirname "$0")/.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="$ROOT/.zq193-network-coach-upload-backup-$STAMP"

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
copy_bak lib/coach-pricing-draft.ts
copy_bak lib/coach-free-quota.ts
copy_bak lib/network-coach-board.ts
copy_bak lib/network-coach-messages.ts
copy_bak app/api/coach/messages/route.ts
copy_bak app/api/coach/messages/upload/route.ts

echo "==> Install opt-patch (no next build here)"
mkdir -p "$ROOT/components" "$ROOT/lib" \
  "$ROOT/app/api/coach/messages/upload"

cp -a "$PATCH_DIR/opt-patch/components/coach-view.tsx" "$ROOT/components/coach-view.tsx"
cp -a "$PATCH_DIR/opt-patch/components/coach-chat-personas.tsx" "$ROOT/components/coach-chat-personas.tsx"
cp -a "$PATCH_DIR/opt-patch/lib/coach-pricing-draft.ts" "$ROOT/lib/coach-pricing-draft.ts"
cp -a "$PATCH_DIR/opt-patch/lib/coach-free-quota.ts" "$ROOT/lib/coach-free-quota.ts"
cp -a "$PATCH_DIR/opt-patch/lib/network-coach-board.ts" "$ROOT/lib/network-coach-board.ts"
cp -a "$PATCH_DIR/opt-patch/lib/network-coach-messages.ts" "$ROOT/lib/network-coach-messages.ts"
cp -a "$PATCH_DIR/opt-patch/app/api/coach/messages/route.ts" "$ROOT/app/api/coach/messages/route.ts"
cp -a "$PATCH_DIR/opt-patch/app/api/coach/messages/upload/route.ts" "$ROOT/app/api/coach/messages/upload/route.ts"

echo "==> Done. Next: off-box next build + sync .next artifact."
echo "BACKUP=$BACKUP"
echo "NOTE=no payment / no cert-review changes / no money DB tables"
