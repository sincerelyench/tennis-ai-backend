#!/usr/bin/env bash
# Install leftover-route redirect layouts. Detect live coaches path.
set -euo pipefail
ROOT="${1:-/opt/tennis-ai}"
PATCH_DIR="$(cd "$(dirname "$0")/.." && pwd)"

install_layout() {
  local dest_dir="$1"
  local src="$2"
  mkdir -p "$dest_dir"
  cp -a "$src" "$dest_dir/layout.tsx"
  chown tennis:tennis "$dest_dir/layout.tsx" 2>/dev/null || true
  echo "installed $dest_dir/layout.tsx"
}

install_layout "$ROOT/app/(main)/coach" "$PATCH_DIR/opt-patch/app/(main)/coach/layout.tsx"

if [[ -d "$ROOT/app/(main)/coaches" || -f "$ROOT/app/(main)/coaches/page.tsx" ]]; then
  install_layout "$ROOT/app/(main)/coaches" "$PATCH_DIR/opt-patch/app/(main)/coaches/layout.tsx"
elif [[ -d "$ROOT/app/coaches" || -f "$ROOT/app/coaches/page.tsx" ]]; then
  mkdir -p "$ROOT/app/coaches"
  cp -a "$PATCH_DIR/opt-patch/app/(main)/coaches/layout.tsx" "$ROOT/app/coaches/layout.tsx"
  chown tennis:tennis "$ROOT/app/coaches/layout.tsx" 2>/dev/null || true
  echo "installed $ROOT/app/coaches/layout.tsx"
else
  # Still drop under (main) so a later coaches page inherits the redirect.
  install_layout "$ROOT/app/(main)/coaches" "$PATCH_DIR/opt-patch/app/(main)/coaches/layout.tsx"
fi

if [[ -d "$ROOT/app/guest/coach" || -f "$ROOT/app/guest/coach/page.tsx" ]]; then
  install_layout "$ROOT/app/guest/coach" "$PATCH_DIR/opt-patch/app/guest/coach/layout.tsx"
fi
if [[ -d "$ROOT/app/guest/leaderboard" || -f "$ROOT/app/guest/leaderboard/page.tsx" ]]; then
  install_layout "$ROOT/app/guest/leaderboard" "$PATCH_DIR/opt-patch/app/guest/leaderboard/layout.tsx"
fi
