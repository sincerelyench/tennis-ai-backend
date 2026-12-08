#!/usr/bin/env bash
# ZQ-182 / ZQ-195: 真实网络教练 许曙东 + 留言视频附件 + 离线回复
# Source-file backup only. Never cp -a .next / never on-box next build (off-box sync).
set -euo pipefail

ROOT="${1:-${ROOT:-/opt/tennis-ai}}"
PATCH_DIR="$(cd "$(dirname "$0")/.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="$ROOT/.xu-shudong-network-coach-backup-$STAMP"
CREDS_OUT="/tmp/xu-shudong-creds-$STAMP.json"

echo "==> Backup source -> $BACKUP"
mkdir -p "$BACKUP"/{components,lib,app/api/coaches,app/api/player/coach,app/api/coach/messages/upload,scripts,.data}

copy_bak() {
  local rel="$1"
  if [[ -e "$ROOT/$rel" ]]; then
    mkdir -p "$BACKUP/$(dirname "$rel")"
    cp -a "$ROOT/$rel" "$BACKUP/$rel"
  fi
}

copy_bak components/coach-view.tsx
copy_bak components/coach-chat-personas.tsx
copy_bak components/player-coach-picker.tsx
copy_bak components/coach-select-section.tsx
copy_bak lib/coach-publish.ts
copy_bak lib/coach-selection.ts
copy_bak lib/network-coach-board.ts
copy_bak lib/network-coach-messages.ts
copy_bak app/api/coaches/route.ts
copy_bak app/api/player/coach/route.ts
copy_bak app/api/coach/messages/route.ts
copy_bak app/api/coach/messages/upload/route.ts
copy_bak middleware.ts
copy_bak .data/coach-publish.json
copy_bak data/coach-publish.json
copy_bak data/network-coach-messages.json
copy_bak .data/network-coach-messages.json

echo "==> Skip whole-tree .next bak (ZQ-195: no cp -a .next .next.bak-*)"

if [[ -f "$ROOT/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  . "$ROOT/.env"
  set +a
fi

run_as_tennis() {
  if [[ "$(id -un)" == "tennis" ]]; then
    bash -lc "$*"
  else
    sudo -u tennis bash -lc "$*"
  fi
}

echo "==> Install opt-patch"
mkdir -p \
  "$ROOT/components" \
  "$ROOT/lib" \
  "$ROOT/app/api/coaches" \
  "$ROOT/app/api/player/coach" \
  "$ROOT/app/api/coach/messages/upload" \
  "$ROOT/scripts" \
  "$ROOT/public/network-coach-media"

cp -a "$PATCH_DIR/opt-patch/components/coach-view.tsx" "$ROOT/components/coach-view.tsx"
cp -a "$PATCH_DIR/opt-patch/components/coach-chat-personas.tsx" "$ROOT/components/coach-chat-personas.tsx"
cp -a "$PATCH_DIR/opt-patch/components/player-coach-picker.tsx" "$ROOT/components/player-coach-picker.tsx"
cp -a "$PATCH_DIR/opt-patch/components/coach-select-section.tsx" "$ROOT/components/coach-select-section.tsx"
cp -a "$PATCH_DIR/opt-patch/lib/coach-publish.ts" "$ROOT/lib/coach-publish.ts"
cp -a "$PATCH_DIR/opt-patch/lib/coach-selection.ts" "$ROOT/lib/coach-selection.ts"
cp -a "$PATCH_DIR/opt-patch/lib/network-coach-board.ts" "$ROOT/lib/network-coach-board.ts"
cp -a "$PATCH_DIR/opt-patch/lib/network-coach-messages.ts" "$ROOT/lib/network-coach-messages.ts"
cp -a "$PATCH_DIR/opt-patch/app/api/coaches/route.ts" "$ROOT/app/api/coaches/route.ts"
cp -a "$PATCH_DIR/opt-patch/app/api/player/coach/route.ts" "$ROOT/app/api/player/coach/route.ts"
cp -a "$PATCH_DIR/opt-patch/app/api/coach/messages/route.ts" "$ROOT/app/api/coach/messages/route.ts"
cp -a "$PATCH_DIR/opt-patch/app/api/coach/messages/upload/route.ts" "$ROOT/app/api/coach/messages/upload/route.ts"
cp -a "$PATCH_DIR/scripts/seed-xu-shudong.cjs" "$ROOT/scripts/seed-xu-shudong.cjs"
cp -a "$PATCH_DIR/scripts/fill-xu-shudong-bio.cjs" "$ROOT/scripts/fill-xu-shudong-bio.cjs"
cp -a "$PATCH_DIR/scripts/xu-shudong-bio.json" "$ROOT/scripts/xu-shudong-bio.json"
cp -a "$PATCH_DIR/scripts/patch-middleware-guest-coach-read.py" "$ROOT/scripts/patch-middleware-guest-coach-read.py"
cp -a "$PATCH_DIR/opt-patch/lib/xu-shudong-bio.ts" "$ROOT/lib/xu-shudong-bio.ts"
chmod +x "$ROOT/scripts/seed-xu-shudong.cjs" "$ROOT/scripts/fill-xu-shudong-bio.cjs"
chown -R tennis:tennis "$ROOT/public/network-coach-media" 2>/dev/null || true

echo "==> Patch middleware guest GET coaches / player/coach"
python3 "$ROOT/scripts/patch-middleware-guest-coach-read.py" "$ROOT"

echo "==> Sanity markers"
python3 - <<PY
from pathlib import Path
root = Path("$ROOT")
coach = (root / "components/coach-view.tsx").read_text()
assert 'data-zq="182"' in coach
assert "data-network-video-attach" in coach
assert "附视频" in coach
assert "uploadNetworkAttach" in coach
personas = (root / "components/coach-chat-personas.tsx").read_text()
assert "data-coach-achievements" in personas
assert "COACH_SELECTED_EVENT" in personas or "tennis-coach-selected" in personas
assert "typicalReplyWindow" in personas or "一般 24 小时内回复" in personas
picker = (root / "components/player-coach-picker.tsx").read_text()
assert "data-coach-achievements" in picker
assert "真实网络教练" in picker
assert "一般回复时间" in picker or "typicalReplyWindow" in picker
assert "tennis-coach-selected" in picker or "COACH_SELECTED_EVENT" in picker
assert "data-offline-qa" in coach or "向教练离线提问" in coach
sel = (root / "components/coach-select-section.tsx").read_text()
assert "PublishedCoachCard" in sel
player = (root / "app/api/player/coach/route.ts").read_text()
assert "typicalReplyWindow" in player
assert "session.phone" in player
mw = (root / "middleware.ts").read_text()
assert "ZQ-182 guest coach read" in mw
board = (root / "lib/network-coach-board.ts").read_text()
assert "videoUrl" in board
msgs = (root / "lib/network-coach-messages.ts").read_text()
assert "xu_shudong" in msgs
upload = (root / "app/api/coach/messages/upload/route.ts").read_text()
assert "network-coach-media" in upload
bio = (root / "scripts/xu-shudong-bio.json").read_text()
assert "GPTCA B级教练员认证" in bio
assert "ITF MT400 MS30组 男单亚军" in bio
assert "高炉家" in bio
assert "一般 24 小时内回复" in bio
assert "SwingVision" not in coach
print("SANITY_OK")
PY

echo "==> Seed 许曙东 (auth + publish; no other users)"
SEED_ARGS=(--write-creds="$CREDS_OUT")
if [[ -n "${XU_SHUDONG_PASSWORD:-}" ]]; then
  SEED_ARGS+=(--password="$XU_SHUDONG_PASSWORD")
fi
# shellcheck disable=SC2016
run_as_tennis "cd '$ROOT' && set -a && [[ -f ./.env ]] && . ./.env; set +a && node scripts/seed-xu-shudong.cjs ${SEED_ARGS[*]}" \
  | tee "$BACKUP/seed-result.json"
if [[ -f "$CREDS_OUT" ]]; then
  cp -a "$CREDS_OUT" "$BACKUP/xu-shudong-creds.json"
  chmod 600 "$BACKUP/xu-shudong-creds.json" || true
  rm -f "$CREDS_OUT"
fi

echo "==> Fill bio from kit (Yanqing screenshot verbatim)"
run_as_tennis "cd '$ROOT' && set -a && [[ -f ./.env ]] && . ./.env; set +a && node scripts/fill-xu-shudong-bio.cjs --from-kit" \
  | tee "$BACKUP/fill-bio-result.json"

echo "==> Four-surface note"
if [[ -f "$PATCH_DIR/mp-patch/XU-SHUDONG-NETWORK-COACH-NOTE.txt" ]]; then
  mkdir -p /var/www/apk
  cp -a "$PATCH_DIR/mp-patch/XU-SHUDONG-NETWORK-COACH-NOTE.txt" /var/www/apk/ 2>/dev/null || true
fi

echo "==> Publish .next via off-box artifact only (ZQ-195)"
cd "$ROOT"
# shellcheck disable=SC1091
source "$PATCH_DIR/../scripts/forbid-onbox-build.sh"
finish_apply_next_or_refuse "$ROOT"

sleep 2
systemctl is-active tennis-ai | tee "$BACKUP/service-status.txt" || true
BUILD_ID="$(cat "$ROOT/.next/BUILD_ID" 2>/dev/null || true)"
echo "BUILD_ID=${BUILD_ID:-unknown}" | tee "$BACKUP/build-id.txt"

echo "==> Local probes"
curl -sf -o /dev/null -w "coaches:%{http_code}\n" \
  "http://127.0.0.1:43127/tennis/api/coaches?published=1" || true
curl -sf -o /dev/null -w "player_coach:%{http_code}\n" \
  "http://127.0.0.1:43127/tennis/api/player/coach" || true
curl -sf -o /dev/null -w "messages:%{http_code}\n" \
  "http://127.0.0.1:43127/tennis/api/coach/messages" || true
curl -sf "http://127.0.0.1:43127/tennis/api/coaches?published=1" \
  | tee "$BACKUP/coaches-published.json" >/dev/null || true

python3 - "$BACKUP/coaches-published.json" <<'PY'
import json, sys
path = sys.argv[1]
try:
    data = json.load(open(path))
except Exception as e:
    print("coaches probe unreadable:", e)
    sys.exit(0)
ids = [c.get("coachId") for c in data.get("coaches") or []]
print("published ids:", ids)
if "xu_shudong" not in ids:
    print("WARN: xu_shudong missing from published list — check TENNIS_DATA_DIR vs .data")
else:
    print("OK xu_shudong listed")
xu = next((c for c in (data.get("coaches") or []) if c.get("coachId") == "xu_shudong"), None)
if xu:
    name = xu.get("displayName")
    print("displayName:", name)
    if name != "许曙东":
        raise SystemExit("FAIL: expected displayName 许曙东, got %r" % (name,))
    if "GPTCA" not in str(xu.get("specialty") or ""):
        raise SystemExit("FAIL: specialty missing GPTCA cert")
    if "ITF MT400" not in str(xu.get("achievements") or ""):
        raise SystemExit("FAIL: achievements missing ITF line")
    reply = str(xu.get("typicalReplyWindow") or "")
    print("typicalReplyWindow:", reply)
    if "24" not in reply:
        raise SystemExit("FAIL: typicalReplyWindow missing")
names = [c.get("displayName") for c in data.get("coaches") or []]
if "林凯教练" in names or "林凯" in names:
    raise SystemExit("FAIL: fake 林凯 still listed")
print("OK fake 林凯 filtered")
PY

echo "DONE ZQ-182 xu-shudong-network-coach backup=$BACKUP"
echo "CREDS (Yanqing only, chmod 600): $CREDS_OUT"
echo "Fill bio later: node scripts/fill-xu-shudong-bio.cjs --specialty='…' --achievements='…'"
