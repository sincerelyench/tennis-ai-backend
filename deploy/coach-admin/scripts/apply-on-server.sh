#!/usr/bin/env bash
# DEPRECATED for on-box build. Coach must be applied from an offbox standalone tarball.
# See apply-standalone-on-server.sh + mac-apply-offbox.sh / pack-offbox.sh.
set -euo pipefail
echo "REFUSED: on-box Coach next/npm build is forbidden on prod (ZQ-191 option B / offbox)." >&2
echo "Use: bash deploy/coach-admin/scripts/pack-offbox.sh && bash deploy/coach-admin/scripts/mac-apply-offbox.sh" >&2
echo "On server: bash apply-standalone-on-server.sh /path/to/coach-admin-standalone.tgz /opt/coach-admin" >&2
exit 77
