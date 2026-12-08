#!/usr/bin/env bash
# Run on yanqingMacBook Pro (Keychain voice-diary-prod-ssh + sshpass).
# Uploads offbox tarball to 8.216.53.29 and applies — no next build on prod.
# Usage:
#   bash deploy/coach-admin/scripts/mac-apply-offbox.sh [/path/to/coach-admin-standalone.tgz]
set -euo pipefail

HOST="${COACH_DEPLOY_HOST:-8.216.53.29}"
ROOT="${COACH_DEPLOY_ROOT:-/opt/coach-admin}"
REPO_ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
TGZ="${1:-$REPO_ROOT/outputs/coach-admin-standalone.tgz}"

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "REFUSED: mac-apply-offbox.sh must run on Mac worker (Darwin), got $(uname -s)" >&2
  exit 70
fi

[[ -f "$TGZ" ]] || { echo "missing tarball $TGZ — pack on Linux/Mac first" >&2; exit 1; }

# Prefer file secret, else Keychain account voice-diary-prod-ssh
if [[ -z "${SSHPASS:-}" ]]; then
  if [[ -f "$HOME/.ssh/voice-diary-prod" ]]; then
    SSHPASS="$(tr -d '\n' < "$HOME/.ssh/voice-diary-prod")"
    export SSHPASS
  elif command -v security >/dev/null 2>&1; then
    SSHPASS="$(security find-generic-password -a voice-diary-prod-ssh -w 2>/dev/null || true)"
    export SSHPASS
  fi
fi
[[ -n "${SSHPASS:-}" ]] || { echo "SSHPASS / Keychain voice-diary-prod-ssh missing" >&2; exit 1; }
command -v sshpass >/dev/null || { echo "sshpass required" >&2; exit 1; }

SSH=(sshpass -e ssh -o StrictHostKeyChecking=accept-new "root@$HOST")
SCP=(sshpass -e scp -o StrictHostKeyChecking=accept-new)

echo "==> Upload kit + tarball → root@$HOST"
"${SSH[@]}" "rm -rf /tmp/coach-admin-kit /tmp/coach-admin-standalone.tgz && mkdir -p /tmp/coach-admin-kit"
tar czf - -C "$REPO_ROOT/deploy" coach-admin | "${SSH[@]}" "tar xzf - -C /tmp/coach-admin-kit"
"${SCP[@]}" "$TGZ" "root@$HOST:/tmp/coach-admin-standalone.tgz"

echo "==> Apply standalone (no on-box build)"
"${SSH[@]}" "bash /tmp/coach-admin-kit/coach-admin/scripts/apply-standalone-on-server.sh /tmp/coach-admin-standalone.tgz $ROOT"

echo "==> Ensure nginx /coach (idempotent insert before location / if missing)"
"${SSH[@]}" bash -s <<'REMOTE'
set -euo pipefail
CONF=""
for c in /etc/nginx/conf.d/ipitch.conf /etc/nginx/sites-enabled/default /etc/nginx/nginx.conf; do
  if [[ -f "$c" ]] && grep -q 'yqchen\|43127\|tennis' "$c" 2>/dev/null; then
    CONF="$c"
    break
  fi
done
# Prefer conf.d ipitch
[[ -f /etc/nginx/conf.d/ipitch.conf ]] && CONF=/etc/nginx/conf.d/ipitch.conf
if [[ -z "$CONF" ]]; then
  echo "nginx conf not found — skip; install snippet manually"
  exit 0
fi
if grep -q 'location /coach' "$CONF"; then
  echo "nginx already has location /coach in $CONF"
else
  STAMP=$(date +%Y%m%d-%H%M%S)
  cp "$CONF" "${CONF}.bak.coach-${STAMP}"
  python3 - <<'PY'
from pathlib import Path
conf = Path("/etc/nginx/conf.d/ipitch.conf")
if not conf.exists():
    raise SystemExit(0)
text = conf.read_text()
snippet = """
    location /coach {
        proxy_pass http://127.0.0.1:43128;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection "";
        client_max_body_size 220m;
    }
"""
# Insert before the first "location /" that is not /tennis
import re
m = re.search(r'\n\s*location\s+/\s*\{', text)
if not m:
    text = text.rstrip() + "\n" + snippet + "\n"
else:
    text = text[:m.start()] + "\n" + snippet + text[m.start():]
conf.write_text(text)
print("inserted location /coach into", conf)
PY
  nginx -t
  systemctl reload nginx
  echo "nginx reloaded"
fi
REMOTE

echo "==> Probe"
"${SSH[@]}" "curl -sS http://127.0.0.1:43128/coach/api/health; echo; systemctl is-active coach-admin"
curl -sS -o /dev/null -w "public_health=%{http_code}\n" "https://yqchen.blog/coach/api/health" || true
echo "DONE — migrate coach_accounts still needs Yanqing OK (not run)."
