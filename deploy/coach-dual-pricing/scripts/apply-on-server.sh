#!/usr/bin/env bash
# ZQ-190: side-by-side AI + real coach + draft price tags + dual-send checkbox.
# Copies source only. Do NOT run next build on the prod box — off-box build then sync.
set -euo pipefail

ROOT="${1:-${ROOT:-/opt/tennis-ai}}"
PATCH_DIR="$(cd "$(dirname "$0")/.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="$ROOT/.coach-dual-pricing-backup-$STAMP"

echo "==> Backup source -> $BACKUP"
mkdir -p "$BACKUP"/{components,lib}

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

echo "==> Install opt-patch (no next build here)"
mkdir -p "$ROOT/components" "$ROOT/lib"
cp -a "$PATCH_DIR/opt-patch/components/coach-view.tsx" "$ROOT/components/coach-view.tsx"
cp -a "$PATCH_DIR/opt-patch/components/coach-chat-personas.tsx" "$ROOT/components/coach-chat-personas.tsx"
cp -a "$PATCH_DIR/opt-patch/lib/coach-pricing-draft.ts" "$ROOT/lib/coach-pricing-draft.ts"
cp -a "$PATCH_DIR/opt-patch/lib/coach-free-quota.ts" "$ROOT/lib/coach-free-quota.ts"

echo "==> Publish 南哥 catalog-only (no auth user)"
if [[ -f "$PATCH_DIR/scripts/publish-nange-catalog-only.cjs" ]]; then
  cp -a "$PATCH_DIR/scripts/publish-nange-catalog-only.cjs" "$ROOT/scripts/publish-nange-catalog-only.cjs"
  cp -a "$PATCH_DIR/scripts/nange-bio.json" "$ROOT/scripts/nange-bio.json"
  if [[ "$(id -un)" == "tennis" ]]; then
    node "$ROOT/scripts/publish-nange-catalog-only.cjs"
  else
    sudo -u tennis bash -lc "cd '$ROOT' && node scripts/publish-nange-catalog-only.cjs"
  fi
fi

echo "==> Done. Next: off-box next build + sync .next artifact."
echo "BACKUP=$BACKUP"
echo "NOTE=no payment rails / no money DB tables / no nange auth user in this kit"
