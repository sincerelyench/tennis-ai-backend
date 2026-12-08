#!/usr/bin/env bash
# ZQ-183: install build-safety patches on /opt/tennis-ai WITHOUT running next build.
# - package.json build → NODE_OPTIONS heap cap
# - next.config*: drop transpilePackages mediabunny (or install kit next.config.ts)
# - lib/trim-file.ts → dynamic import("mediabunny")
# - scripts/atomic-next-rebuild.sh → refuse default on-box builds
# - install sync + cleanup helpers under /opt/tennis-ai/scripts/
set -euo pipefail

ROOT="${1:-${ROOT:-/opt/tennis-ai}}"
KIT="$(cd "$(dirname "$0")/.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="$ROOT/.prod-offbox-build-backup-$STAMP"

echo "==> Backup touched files -> $BACKUP"
mkdir -p "$BACKUP"/{lib,scripts}
for rel in package.json next.config.ts next.config.mjs next.config.js next.config.cjs \
  lib/trim-file.ts scripts/atomic-next-rebuild.sh; do
  if [[ -e "$ROOT/$rel" ]]; then
    mkdir -p "$BACKUP/$(dirname "$rel")"
    cp -a "$ROOT/$rel" "$BACKUP/$rel"
  fi
done

echo "==> Patch package.json build heap cap"
python3 "$KIT/scripts/patch-package-build.py" "$ROOT"

echo "==> Patch / install next.config without mediabunny transpilePackages"
python3 "$KIT/scripts/patch-next-config-mediabunny.py" "$ROOT" "$KIT/opt-patch/next.config.ts"

echo "==> Install dynamic-import trim-file.ts"
mkdir -p "$ROOT/lib"
cp -a "$KIT/opt-patch/lib/trim-file.ts" "$ROOT/lib/trim-file.ts"

echo "==> Install refuse-by-default atomic-next-rebuild + sync helpers"
mkdir -p "$ROOT/scripts"
REPO_ROOT="$(cd "$KIT/../.." && pwd)"
cp -a "$REPO_ROOT/scripts/atomic-next-rebuild.sh" "$ROOT/scripts/atomic-next-rebuild.sh"
cp -a "$REPO_ROOT/deploy/scripts/sync-next-artifact.sh" "$ROOT/scripts/sync-next-artifact.sh"
cp -a "$KIT/scripts/cleanup-next-leftovers.sh" "$ROOT/scripts/cleanup-next-leftovers.sh"
chmod +x \
  "$ROOT/scripts/atomic-next-rebuild.sh" \
  "$ROOT/scripts/sync-next-artifact.sh" \
  "$ROOT/scripts/cleanup-next-leftovers.sh"

echo "==> Sanity"
python3 - <<PY
from pathlib import Path
import re
root = Path("$ROOT")
pkg = (root / "package.json").read_text()
assert "max-old-space-size=1536" in pkg
trim = (root / "lib/trim-file.ts").read_text()
assert 'import("mediabunny")' in trim
assert not re.search(r'from\s+["\']mediabunny["\']', trim)
cfg = None
for name in ("next.config.ts", "next.config.mjs", "next.config.js", "next.config.cjs"):
    p = root / name
    if p.is_file():
        cfg = p.read_text()
        break
assert cfg is not None
assert not re.search(r"transpilePackages[\s\S]{0,200}mediabunny", cfg)
atomic = (root / "scripts/atomic-next-rebuild.sh").read_text()
assert "ALLOW_ONBOX_BUILD" in atomic
assert "rm -rf .next/*" not in atomic
print("SANITY_OK")
PY

chown -R tennis:tennis \
  "$ROOT/package.json" \
  "$ROOT/lib/trim-file.ts" \
  "$ROOT/scripts/atomic-next-rebuild.sh" \
  "$ROOT/scripts/sync-next-artifact.sh" \
  "$ROOT/scripts/cleanup-next-leftovers.sh" \
  2>/dev/null || true
for name in next.config.ts next.config.mjs next.config.js next.config.cjs; do
  [[ -f "$ROOT/$name" ]] && chown tennis:tennis "$ROOT/$name" 2>/dev/null || true
done

echo "==> Install runtime guards (wrap .bin/next, block zq_clean_build, MemoryMax drop-in)"
bash "$KIT/scripts/install-onbox-guards.sh" "$ROOT"

cat <<EOF

HYGIENE_INSTALLED backup=$BACKUP

Next steps (off-box):
  1) Build on another machine (never default on this host).
  2) bash $ROOT/scripts/sync-next-artifact.sh --from /path/to/.next --root $ROOT
  3) Optional once SSH is healthy:
       bash $ROOT/scripts/cleanup-next-leftovers.sh --root $ROOT --dry-run
       bash $ROOT/scripts/cleanup-next-leftovers.sh --root $ROOT
  4) After tennis-ai is 200: systemctl restart tennis-ai  # pick up MemoryMax drop-in if not yet

This script did NOT run npm run build and did NOT touch the live .next tree.
EOF
