#!/usr/bin/env bash
# ZQ-212 apply: patch sources, then off-box artifact only. Never on-box next build.
set -euo pipefail

ROOT="${1:-${ROOT:-/opt/tennis-ai}}"
PATCH_DIR="$(cd "$(dirname "$0")/.." && pwd)"

bash "$PATCH_DIR/scripts/apply-patch-only.sh" "$ROOT"

finish_apply_next_or_refuse() {
  local root="${1:-/opt/tennis-ai}"
  local sync=""
  if [[ -x "$root/scripts/sync-next-artifact.sh" ]]; then
    sync="$root/scripts/sync-next-artifact.sh"
  elif [[ -f /opt/tennis-ai/deploy/prod-offbox-build/scripts/sync-next-artifact.sh ]]; then
    sync="/opt/tennis-ai/deploy/prod-offbox-build/scripts/sync-next-artifact.sh"
  else
    local kit_dir kit_sync
    kit_dir="$(cd "$(dirname "$0")/../../prod-offbox-build/scripts" 2>/dev/null && pwd || true)"
    kit_sync="${kit_dir}/sync-next-artifact.sh"
    if [[ -n "$kit_dir" && -f "$kit_sync" ]]; then
      sync="$kit_sync"
    fi
  fi

  if [[ -n "${OFFBOX_NEXT_ARTIFACT:-}" ]]; then
    if [[ -z "$sync" ]]; then
      echo "missing sync-next-artifact.sh" >&2
      return 1
    fi
    bash "$sync" --from "$OFFBOX_NEXT_ARTIFACT" --root "$root"
    return 0
  fi

  cat <<EOF >&2
REFUSED: ZQ-212 apply does not run on-box next build.
Patch done under $root.
Build off-box (path is not /opt/tennis-ai), then:
  OFFBOX_NEXT_ARTIFACT=/path/to/.next bash $0 $root
Forbidden: next build / npm run build / rm -rf .next/* on production.
Stack on the live tree that already has 动态 Tab, 评分暂定, 积分列头升降序,
半秒缓存, 积分赢球权重. Do not rebuild from a stale single-kit branch.
EOF
  return 75
}

echo "==> Finish via off-box artifact (or refuse)"
finish_apply_next_or_refuse "$ROOT"
