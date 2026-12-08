#!/usr/bin/env bash
# ZQ-195: npm run build entrypoint. Blocks cold next build under /opt/tennis-ai
# unless ALLOW_ONBOX_BUILD=1. Off-box trees (e.g. /tmp/tennis-ai-offbox-build) are allowed.
set -euo pipefail

ROOT="$(pwd -P)"

# Always cap the Node heap for this build (idempotent if already set).
case " ${NODE_OPTIONS:-} " in
  *" --max-old-space-size="*|*" -max-old-space-size="*) ;;
  *) export NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--max-old-space-size=1536" ;;
esac

refuse_prod() {
  cat <<EOF >&2
REFUSED: next build is banned on the production tree ($ROOT) (ZQ-195).

Build elsewhere, then sync .next:
  bash deploy/prod-offbox-build/scripts/sync-next-artifact.sh \\
    --from /path/to/.next --root /opt/tennis-ai

Never: rm -rf .next/*
Never: start a second build while one is running
Never: cp -a .next .next.bak-* before every apply

Emergency only (SSH healthy, free RAM ok):
  ALLOW_ONBOX_BUILD=1 npm run build
  # prefers systemd-run -p MemoryMax=2G -p MemorySwapMax=0
EOF
  exit 75
}

# Prod live tree only — Mac/CI off-box checkouts under /tmp or other paths may build.
if [[ "$ROOT" == /opt/tennis-ai || "$ROOT" == /opt/tennis-ai/* ]]; then
  if [[ "${ALLOW_ONBOX_BUILD:-}" != "1" ]]; then
    refuse_prod
  fi
fi

# Only look for an actual next build (not this npm lifecycle / guard script).
if pgrep -af 'next build' >/dev/null 2>&1; then
  echo "REFUSED: a next build process is already running:" >&2
  pgrep -af 'next build' >&2 || true
  exit 76
fi

if [[ "$ROOT" == /opt/tennis-ai || "$ROOT" == /opt/tennis-ai/* ]] \
  && [[ "${ALLOW_ONBOX_BUILD:-}" == "1" ]] \
  && command -v systemd-run >/dev/null 2>&1; then
  echo "WARN: emergency on-box build under MemoryMax=2G (ZQ-195)" >&2
  exec systemd-run --uid=tennis --working-directory="$ROOT" \
    -p MemoryMax=2G -p MemorySwapMax=0 \
    --wait --collect \
    -- bash -lc "export NODE_OPTIONS=$(printf %q "$NODE_OPTIONS"); exec next build"
fi

exec next build
