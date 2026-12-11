#!/usr/bin/env bash
# ZQ-200f · Backup + full points v2 replay on production host.
# Do NOT run next build here. Call after offbox .next sync.
set -euo pipefail

ROOT="${1:-/opt/tennis-ai}"
PATCH_DIR="$(cd "$(dirname "$0")/.." && pwd)"
WRITE="${WRITE:-0}"

echo "==> Backup Postgres (+ optional JSON freeze)"
if [[ -x "$ROOT/scripts/backup-db.sh" ]]; then
  bash "$ROOT/scripts/backup-db.sh" "$ROOT"
else
  echo "WARN: $ROOT/scripts/backup-db.sh missing — continue only if backup already taken" >&2
fi

export ROOT
cd "$ROOT"
if [[ -f "$ROOT/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source <(grep -E '^(TENNIS_DATABASE_URL|DATABASE_URL)=' "$ROOT/.env" | sed 's/^/export /')
  set +a
fi

run_node() {
  if command -v npx >/dev/null 2>&1; then
    npx --yes tsx "$PATCH_DIR/opt-patch/scripts/backfill-points-v2-server.mjs" "$@"
  else
    node "$PATCH_DIR/opt-patch/scripts/backfill-points-v2-server.mjs" "$@"
  fi
}

echo "==> Dry-run replay"
run_node

if [[ "$WRITE" == "1" ]]; then
  if [[ "${CONFIRM_BACKFILL:-}" != "燕青" ]]; then
    echo "ERROR: set CONFIRM_BACKFILL=燕青 WRITE=1 to commit" >&2
    exit 3
  fi
  echo "==> WRITE replay (CONFIRM_BACKFILL=燕青)"
  CONFIRM_BACKFILL=燕青 run_node --write
else
  echo "==> Skipped write. Re-run: CONFIRM_BACKFILL=燕青 WRITE=1 bash $0 $ROOT"
fi
