#!/usr/bin/env bash
# Publish QIDO at https://yqchen.blog/qidotai/
# Self-contained: ssh root@8.216.53.29 'bash -s' < deploy/qidotai/apply-on-server.sh
# Does not rebuild 涨球乐 and does not change location / or /tennis.
set -euo pipefail

CONF="${IPITCH_CONF:-/etc/nginx/conf.d/ipitch.conf}"
SNIPPET="/etc/nginx/snippets/qidotai.locations"
STAMP="$(date +%Y%m%d-%H%M%S)"

if [[ ! -f "$CONF" ]]; then
  echo "missing $CONF" >&2
  exit 1
fi

mkdir -p /etc/nginx/snippets
cp -a "$CONF" "$CONF.bak-qidotai-$STAMP"

cat > "$SNIPPET" <<'NGINX'
# QIDO 3.0 at https://yqchen.blog/qidotai/
# Analysis stays on the Beijing GPU host. This prefix only publishes it.

location = /qidotai {
    return 301 /qidotai/;
}

location ^~ /qidotai/ {
    client_max_body_size 400m;
    proxy_http_version 1.1;
    proxy_ssl_server_name on;
    proxy_ssl_name qido.47.93.203.28.sslip.io;
    proxy_set_header Host qido.47.93.203.28.sslip.io;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Accept-Encoding "";
    proxy_read_timeout 600s;
    proxy_send_timeout 600s;
    proxy_request_buffering off;

    sub_filter 'https://qido.47.93.203.28.sslip.io/' 'https://yqchen.blog/qidotai/';
    sub_filter 'http://qido.47.93.203.28.sslip.io/' 'https://yqchen.blog/qidotai/';
    sub_filter_once off;
    sub_filter_types text/html application/json text/css application/javascript;

    proxy_pass https://qido.47.93.203.28.sslip.io/;
}
NGINX

python3 - "$CONF" <<'PY'
import sys
from pathlib import Path
path = Path(sys.argv[1])
text = path.read_text(encoding="utf-8")
marker = "# qidotai (managed)"
include = "    include /etc/nginx/snippets/qidotai.locations;"
needle = "    location / {"
if marker in text or "snippets/qidotai.locations" in text:
    print(f"qidotai include already present: {path}")
else:
    if needle not in text:
        raise SystemExit("ipitch.conf has no '    location / {' to anchor the qidotai include")
    block = f"    {marker}\n{include}\n\n"
    path.write_text(text.replace(needle, block + needle), encoding="utf-8")
    print(f"inserted qidotai include: {path}")
PY

if nginx -t; then
  systemctl reload nginx
else
  echo "nginx -t failed, restoring $CONF" >&2
  cp -a "$CONF.bak-qidotai-$STAMP" "$CONF"
  exit 1
fi

resolve=( --resolve yqchen.blog:443:127.0.0.1 )
code="$(curl -skS "${resolve[@]}" -o /tmp/qidotai-body.html -w '%{http_code}' https://yqchen.blog/qidotai/ || true)"
echo "qidotai=$code"
grep -q "QIDO TENNIS AI" /tmp/qidotai-body.html
health="$(curl -skS "${resolve[@]}" -o /dev/null -w '%{http_code}' https://yqchen.blog/qidotai/api/health || true)"
echo "qidotai_health=$health"
test "$health" = "200"
home="$(curl -skS "${resolve[@]}" -o /dev/null -w '%{http_code}' https://yqchen.blog/ || true)"
tennis="$(curl -skS "${resolve[@]}" -o /dev/null -w '%{http_code}' https://yqchen.blog/tennis || true)"
echo "home=$home tennis=$tennis"
echo "live: https://yqchen.blog/qidotai/"
