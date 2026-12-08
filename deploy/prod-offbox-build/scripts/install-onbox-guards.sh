#!/usr/bin/env bash
# ZQ-194/195: hard guards against on-box next build thrashing a ~7.3GiB / no-swap host.
# Safe to re-run. Does NOT build. Does NOT touch live .next contents.
#
#   bash deploy/prod-offbox-build/scripts/install-onbox-guards.sh /opt/tennis-ai
set -euo pipefail

ROOT="${1:-${ROOT:-/opt/tennis-ai}}"
KIT="$(cd "$(dirname "$0")/.." && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"

echo "==> Block rogue /tmp clean-build scripts"
shopt -s nullglob
for f in /tmp/zq_clean_build.sh /tmp/zq_clean_build.sh.* /tmp/*clean*build*.sh /tmp/zq_clean_build*; do
  [[ -e "$f" ]] || continue
  chmod a-x "$f" 2>/dev/null || true
  mv "$f" "${f}.blocked-zq195-$STAMP" 2>/dev/null || true
  echo "blocked $f"
done
shopt -u nullglob

echo "==> Wrap node_modules/.bin/next (build → exit 76); leave dist/bin/next alone for systemd"
SHIM="$ROOT/node_modules/.bin/next"
REAL="$ROOT/node_modules/.bin/next.realshim"
if [[ -e "$SHIM" || -L "$SHIM" ]]; then
  if [[ ! -e "$REAL" ]]; then
    mv "$SHIM" "$REAL"
  fi
  cat >"$SHIM" <<'WRAP'
#!/usr/bin/env bash
# ZQ-195: refuse on-box next build on prod (unless ALLOW_ONBOX_BUILD=1)
if [[ "${1:-}" == "build" && "${ALLOW_ONBOX_BUILD:-}" != "1" ]]; then
  echo "REFUSED: on-box next build blocked (ZQ-195 / prod-offbox). Sync a prebuilt .next instead." >&2
  echo "Emergency only: ALLOW_ONBOX_BUILD=1 (prefer systemd-run MemoryMax=2G)." >&2
  exit 76
fi
exec "$(dirname "$0")/next.realshim" "$@"
WRAP
  chmod +x "$SHIM"
  echo "wrapped $SHIM"
else
  echo "WARN: missing $SHIM (node_modules not installed?)"
fi

# If someone previously wrapped the JS entry systemd uses, restore .real
if [[ -f "$ROOT/node_modules/next/dist/bin/next.real" ]]; then
  mv -f "$ROOT/node_modules/next/dist/bin/next.real" "$ROOT/node_modules/next/dist/bin/next"
  echo "restored dist/bin/next from .real"
fi

if [[ "$(id -u)" -eq 0 ]]; then
  echo "==> Install MemoryMax drop-in (non-infinity)"
  mkdir -p /etc/systemd/system/tennis-ai.service.d
  cp -a "$KIT/systemd/tennis-ai-memorymax.conf" \
    /etc/systemd/system/tennis-ai.service.d/memorymax.conf
  systemctl daemon-reload
  echo "MemoryMax drop-in installed (restart tennis-ai separately when ready)"
else
  echo "WARN: not root — skip MemoryMax drop-in; copy $KIT/systemd/tennis-ai-memorymax.conf manually"
fi

echo "==> Ensure package.json build points at guarded-next-build (or heap fallback)"
if [[ -f "$ROOT/package.json" ]]; then
  if [[ -f "$ROOT/scripts/guarded-next-build.sh" ]] \
    && ! grep -q "guarded-next-build.sh" "$ROOT/package.json"; then
    python3 "$KIT/scripts/patch-package-build.py" "$ROOT"
  elif ! grep -q "guarded-next-build.sh" "$ROOT/package.json" \
    && ! grep -q "max-old-space-size=1536" "$ROOT/package.json"; then
    python3 "$KIT/scripts/patch-package-build.py" "$ROOT"
  fi
fi

cat >"$ROOT/DO_NOT_NEXT_BUILD_ON_PROD.txt" <<EOF
ZQ-195 / ZQ-183: DO NOT run next build / npm run build / rm -rf .next/* on this host.
Host has ~7.3GiB RAM and no swap. Cold builds have repeatedly hung sshd and nginx.

Build off-box, then:
  bash $ROOT/scripts/sync-next-artifact.sh --from /path/to/.next --root $ROOT

Never: cp -a .next .next.bak-* before every apply
Never: parallel next build

Emergency only:
  ALLOW_ONBOX_BUILD=1 bash $ROOT/scripts/atomic-next-rebuild.sh $ROOT
  (uses systemd-run MemoryMax=2G MemorySwapMax=0)
EOF
chown tennis:tennis "$ROOT/DO_NOT_NEXT_BUILD_ON_PROD.txt" 2>/dev/null || true

echo ONBOX_GUARDS_OK
