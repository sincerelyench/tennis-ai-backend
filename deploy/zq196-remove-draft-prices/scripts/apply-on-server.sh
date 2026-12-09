#!/usr/bin/env bash
# ZQ-196: remove draft price UI; AI video "send to coach" opt-in; trim long copy.
# Copies source only. Do NOT run next build on the prod box — off-box build then sync.
# Apply AFTER ZQ-193 + ZQ-194 kits (or on a tree that already has them).
set -euo pipefail

ROOT="${1:-${ROOT:-/opt/tennis-ai}}"
PATCH_DIR="$(cd "$(dirname "$0")/.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="$ROOT/.zq196-remove-draft-prices-backup-$STAMP"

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
copy_bak lib/coach-free-quota.ts
# Optional: leave coach-pricing-draft.ts on disk unused; UI no longer imports it.

echo "==> Install opt-patch (no next build here)"
mkdir -p "$ROOT/components" "$ROOT/lib"

cp -a "$PATCH_DIR/opt-patch/components/coach-view.tsx" "$ROOT/components/coach-view.tsx"
cp -a "$PATCH_DIR/opt-patch/components/coach-chat-personas.tsx" "$ROOT/components/coach-chat-personas.tsx"
cp -a "$PATCH_DIR/opt-patch/lib/coach-free-quota.ts" "$ROOT/lib/coach-free-quota.ts"

echo "==> Done. Next: off-box next build + sync .next artifact."
echo "BACKUP=$BACKUP"
echo "NOTE=no 【草案】 price tags; video coach multi-select only after checkbox; no payment; no on-box next build"
