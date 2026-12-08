#!/usr/bin/env bash
# ZQ-183/195: refuse default on-box cold builds on prod.
# Prefer: build elsewhere → deploy/prod-offbox-build/scripts/sync-next-artifact.sh
#
# Emergency only (explicit):
#   ALLOW_ONBOX_BUILD=1 bash scripts/atomic-next-rebuild.sh /opt/tennis-ai
# which wraps guarded-next-build / systemd-run MemoryMax=2G MemorySwapMax=0.
set -euo pipefail

ROOT="${1:-/opt/tennis-ai}"
LOG="${ATOMIC_NEXT_LOG:-/tmp/tennis-ai-atomic-build-$(date +%Y%m%d-%H%M%S).log}"

refuse() {
  cat <<EOF | tee -a "$LOG" >&2
REFUSED: on-box next build is banned on this host (ZQ-195 / prod off-box model).

Do this instead:
  1) On a build machine with enough RAM: cd <app> && npm ci && npm run build
     (package.json build → scripts/guarded-next-build.sh with heap 1536)
  2) Confirm .next/BUILD_ID exists on the build machine
  3) Sync the completed .next to $ROOT and restart tennis-ai:
       bash deploy/prod-offbox-build/scripts/sync-next-artifact.sh \\
         --from /path/to/.next --root $ROOT

Never: rm -rf $ROOT/.next/*
Never: start a second build while one is running
Never: cp -a .next .next.bak-* before every apply

Emergency on-box cold build ONLY when SSH works, free RAM is healthy, and
ALLOW_ONBOX_BUILD=1 is set. Example:
  ALLOW_ONBOX_BUILD=1 bash $ROOT/scripts/atomic-next-rebuild.sh $ROOT
EOF
  exit 75
}

cd "$ROOT"
echo "ATOMIC_BUILD_PROBE $(date -Iseconds) ROOT=$ROOT ALLOW_ONBOX_BUILD=${ALLOW_ONBOX_BUILD:-}" | tee "$LOG"

if [[ "${ALLOW_ONBOX_BUILD:-}" != "1" ]]; then
  refuse
fi

if pgrep -af 'next build' >/dev/null 2>&1; then
  echo "REFUSED: a next build process is already running:" | tee -a "$LOG" >&2
  pgrep -af 'next build' | tee -a "$LOG" >&2 || true
  exit 76
fi

echo "WARN: emergency on-box build starting under MemoryMax=2G (ZQ-195)" | tee -a "$LOG"
systemctl stop tennis-ai || true

# Do NOT wipe .next/* — keep Turbopack/webpack cache; only replace after a good BUILD_ID.
chown -R tennis:tennis "$ROOT/.next" 2>/dev/null || true
mkdir -p "$ROOT/.next"
chown tennis:tennis "$ROOT/.next"

# Prefer systemd-run + real next entry (skip .bin wrap; dist/bin is what systemd uses for start).
BUILD_CMD="export ALLOW_ONBOX_BUILD=1 NODE_OPTIONS='--max-old-space-size=1536'; "
if [[ -e "$ROOT/node_modules/.bin/next.realshim" ]]; then
  BUILD_CMD+="exec '$ROOT/node_modules/.bin/next.realshim' build"
elif [[ -f "$ROOT/node_modules/next/dist/bin/next" ]]; then
  BUILD_CMD+="exec node '$ROOT/node_modules/next/dist/bin/next' build"
else
  BUILD_CMD+="exec npm run build"
fi
if command -v systemd-run >/dev/null 2>&1; then
  systemd-run --uid=tennis --working-directory="$ROOT" \
    -p MemoryMax=2G -p MemorySwapMax=0 \
    --wait --collect \
    -- bash -lc "cd '$ROOT' && $BUILD_CMD" 2>&1 | tee -a "$LOG"
else
  echo "WARN: systemd-run missing; falling back to sudo -u tennis guarded build" | tee -a "$LOG"
  sudo -u tennis -H bash -lc "cd '$ROOT' && ALLOW_ONBOX_BUILD=1 npm run build" 2>&1 | tee -a "$LOG"
fi

test -f "$ROOT/.next/BUILD_ID"
chown -R tennis:tennis "$ROOT/.next"
systemctl start tennis-ai
systemctl is-active tennis-ai | tee -a "$LOG"
echo "ATOMIC_BUILD_DONE $(date -Iseconds) BUILD_ID=$(cat "$ROOT/.next/BUILD_ID")" | tee -a "$LOG"
