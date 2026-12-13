#!/usr/bin/env bash
# ZQ-200g · Annual points season reset (Asia/Shanghai calendar year).
# Run on/after Jan 1 00:00 CST (cron), or any time to recompute current year.
# Does NOT run next build. Prefer after offbox .next is already live.
set -euo pipefail

ROOT="${1:-/opt/tennis-ai}"
PATCH_DIR="$(cd "$(dirname "$0")/.." && pwd)"

echo "==> Season: Asia/Shanghai calendar year (Jan 1 00:00 reset)"
echo "    Boundary: 12/31 23:59:59.999 CST stays old year; 1/1 00:00:00 CST is new year."

if [[ -x "$ROOT/scripts/backup-db.sh" ]]; then
  echo "==> Backup before reset"
  bash "$ROOT/scripts/backup-db.sh" "$ROOT"
fi

export ROOT
export CONFIRM_BACKFILL="${CONFIRM_BACKFILL:-燕青}"
export WRITE="${WRITE:-1}"

bash "$PATCH_DIR/scripts/run-backfill-v2-on-server.sh" "$ROOT"

echo "==> Done. Points now = sum of gains from confirmed public matches in the current Shanghai year only."
