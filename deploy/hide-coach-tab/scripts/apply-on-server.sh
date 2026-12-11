#!/usr/bin/env bash
# ZQ-202: hide bottom-nav 「教练」(SHOW_COACH_TAB=false).
# Patches /opt/tennis-ai sources only — NEVER runs next build on this host.
set -euo pipefail

ROOT="${1:-${ROOT:-/opt/tennis-ai}}"
PATCH_DIR="$(cd "$(dirname "$0")/.." && pwd)"

bash "$PATCH_DIR/scripts/apply-patch-only.sh" "$ROOT"

# shellcheck disable=SC1091
if [[ -f "$(cd "$(dirname "$0")/../.." && pwd)/scripts/forbid-onbox-build.sh" ]]; then
  source "$(cd "$(dirname "$0")/../.." && pwd)/scripts/forbid-onbox-build.sh"
elif [[ -f "$ROOT/../tennis-ai-backend/deploy/scripts/forbid-onbox-build.sh" ]]; then
  source "$ROOT/../tennis-ai-backend/deploy/scripts/forbid-onbox-build.sh"
else
  finish_apply_next_or_refuse() {
    local root="${1:-/opt/tennis-ai}"
    if [[ -n "${OFFBOX_NEXT_ARTIFACT:-}" ]]; then
      local sync
      if [[ -x "$root/scripts/sync-next-artifact.sh" ]]; then
        sync="$root/scripts/sync-next-artifact.sh"
      elif [[ -f "$(cd "$(dirname "$0")/../.." && pwd)/scripts/sync-next-artifact.sh" ]]; then
        sync="$(cd "$(dirname "$0")/../.." && pwd)/scripts/sync-next-artifact.sh"
      else
        echo "missing sync-next-artifact.sh" >&2
        return 1
      fi
      bash "$sync" --from "$OFFBOX_NEXT_ARTIFACT" --root "$root"
      return 0
    fi
    cat <<EOF >&2
REFUSED: ZQ-202 apply does not run on-box next build.
Patch done at: $root/lib/feature-flags.ts (SHOW_COACH_TAB=false)
Build off-box, then:
  OFFBOX_NEXT_ARTIFACT=/path/to/.next bash $0 $root
  # or: bash deploy/scripts/sync-next-artifact.sh --from /path/to/.next --root $root
EOF
    return 75
  }
fi

echo "==> Finish via off-box artifact (or refuse)"
finish_apply_next_or_refuse "$ROOT"
echo "SHOW_COACH_TAB=$(grep -E 'SHOW_COACH_TAB' "$ROOT/lib/feature-flags.ts" | head -1)"
