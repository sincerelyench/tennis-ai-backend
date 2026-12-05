#!/usr/bin/env bash
# ZQ-187: restore bottom-nav 「教练」 (SHOW_COACH_TAB=true).
# Patches /opt/tennis-ai sources only — NEVER runs next build on this host.
set -euo pipefail

ROOT="${1:-${ROOT:-/opt/tennis-ai}}"
PATCH_DIR="$(cd "$(dirname "$0")/.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="$ROOT/.coach-tab-restore-backup-$STAMP"

echo "==> Backup source -> $BACKUP"
mkdir -p "$BACKUP/lib"
if [[ -e "$ROOT/lib/feature-flags.ts" ]]; then
  cp -a "$ROOT/lib/feature-flags.ts" "$BACKUP/lib/feature-flags.ts"
fi

echo "==> Install opt-patch (feature-flags only)"
mkdir -p "$ROOT/lib"
cp -a "$PATCH_DIR/opt-patch/lib/feature-flags.ts" "$ROOT/lib/feature-flags.ts"
chown tennis:tennis "$ROOT/lib/feature-flags.ts" 2>/dev/null || true

# shellcheck disable=SC1091
if [[ -f "$(cd "$(dirname "$0")/../.." && pwd)/scripts/forbid-onbox-build.sh" ]]; then
  # Prefer repo kit forbid helper when present next to this tree.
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
REFUSED: ZQ-187 apply does not run on-box next build.
Patch done at: $ROOT/lib/feature-flags.ts
Build off-box, then:
  OFFBOX_NEXT_ARTIFACT=/path/to/.next bash $0 $ROOT
  # or: bash deploy/scripts/sync-next-artifact.sh --from /path/to/.next --root $ROOT
EOF
    return 75
  }
fi

echo "==> Finish via off-box artifact (or refuse)"
finish_apply_next_or_refuse "$ROOT"
echo "BACKUP=$BACKUP"
echo "SHOW_COACH_TAB=$(grep -E 'SHOW_COACH_TAB' "$ROOT/lib/feature-flags.ts" | head -1)"
