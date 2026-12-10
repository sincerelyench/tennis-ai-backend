#!/usr/bin/env python3
"""
ZQ-197: Enrich acceptIntro → invite_accepted WeChat notify payload so it
works when WECHAT_MP_TMPL_INVITE_ACCEPTED falls back to the invite template
(thing1 / thing2 / thing13).

Idempotent surgical patch of lib/match-intros.ts.
"""
from __future__ import annotations

import pathlib
import sys

MARK = "ZQ-197 invite-accepted notify"

OLD = '''  // ZQ-150: 发出的邀请被接受 → 发起方
  notifySubscribe({
    event: "invite_accepted",
    phone: intro.fromPhone,
    displayName: intro.fromName,
    page: "pages/web/web?next=%2Ffriends",
    data: {
      name: session.displayName || intro.toName,
      peerName: session.displayName || intro.toName,
      status: "已应战",
    },
  });
'''

NEW = f'''  // ZQ-150 + {MARK}: 发出的邀请被接受 → 发起方微信订阅消息（站内仍保留）
  {{
    const accepter = session.displayName || intro.toName || "球友";
    notifySubscribe({{
      event: "invite_accepted",
      phone: intro.fromPhone,
      displayName: intro.fromName,
      page: "pages/web/web?next=%2Fnotices",
      data: {{
        name: accepter,
        peerName: accepter,
        status: "已应战",
        title: intro.kind === "challenge" ? "挑战已应战" : "邀请已接受",
        detail: `${{accepter}}已应战，请打开涨球查看`,
        body: `${{accepter}}已应战，请打开涨球查看`,
        kind: intro.kind,
      }},
    }});
  }}
'''


def main() -> int:
    if len(sys.argv) < 2:
        print("usage: inject-accept-notify.py /opt/tennis-ai/lib/match-intros.ts", file=sys.stderr)
        return 2
    path = pathlib.Path(sys.argv[1])
    if not path.is_file():
        print(f"skip: missing {path}")
        return 0
    src = path.read_text(encoding="utf-8")
    if MARK in src:
        print("match-intros accept notify already ZQ-197 patched")
        return 0
    if OLD not in src:
        # Already partially different — try looser replace
        if 'event: "invite_accepted"' not in src:
            print("warn: invite_accepted notify not found", file=sys.stderr)
            return 1
        print("warn: exact accept notify block not found; leaving file", file=sys.stderr)
        return 1
    path.write_text(src.replace(OLD, NEW, 1), encoding="utf-8")
    print(f"patched {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
