#!/usr/bin/env bash
# Source from apply-on-server.sh instead of calling npm run build / atomic rebuild.
# Example:
#   # shellcheck disable=SC1091
#   source "$(dirname "$0")/../../scripts/forbid-onbox-build.sh"
#   finish_apply_next_or_refuse "$ROOT"
#
# Or set OFFBOX_NEXT_ARTIFACT=/path/to/.next (or .tgz) before apply.
#
# ZQ-195: also refuse whole-tree .next bak and any accidental on-box build path.

finish_apply_next_or_refuse() {
  local root="${1:-/opt/tennis-ai}"
  local sync
  if [[ -x "$root/scripts/sync-next-artifact.sh" ]]; then
    sync="$root/scripts/sync-next-artifact.sh"
  else
    sync="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/sync-next-artifact.sh"
  fi

  if pgrep -af 'next build' >/dev/null 2>&1; then
    echo "REFUSED: next build already running; will not swap .next" >&2
    pgrep -af 'next build' >&2 || true
    return 76
  fi

  if [[ -n "${OFFBOX_NEXT_ARTIFACT:-}" ]]; then
    bash "$sync" --from "$OFFBOX_NEXT_ARTIFACT" --root "$root"
    return 0
  fi

  cat <<EOF >&2
REFUSED: this apply kit no longer runs on-box next build (ZQ-195).

Patch/seed steps may already be done. To publish UI changes:
  1) Build off-box (npm run build → scripts/guarded-next-build.sh) until .next/BUILD_ID exists
  2) OFFBOX_NEXT_ARTIFACT=/path/to/.next bash <apply-on-server.sh> …
     or: bash $sync --from /path/to/.next --root $root

Never on prod: npm run build / atomic-next-rebuild / rm -rf .next/* / cp -a .next .next.bak-*

Emergency on-box cold build is documented in deploy/prod-offbox-build/README.md
and requires ALLOW_ONBOX_BUILD=1 with systemd-run MemoryMax=2G.
EOF
  return 75
}
