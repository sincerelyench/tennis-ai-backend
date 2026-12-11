#!/usr/bin/env python3
"""Remove 约球 intro/explanatory copy; keep titles + action controls only.

Strips:
- matchFlowHint (匹配流程说明)
- arenaHostHint (摆擂说明)
- arenaBoardHint (擂台列表旁解释)

Idempotent. Usage: strip-yueqiu-intro-copy.py <ROOT|/opt/tennis-ai|friends-view.tsx>
"""
from __future__ import annotations

import pathlib
import re
import sys

PATTERNS = [
    (
        "matchFlowHint",
        re.compile(
            r'\n\s*<p className="mt-1 text-xs leading-5 text-muted-foreground" data-match-flow-hint="true">\s*'
            r'\{t\("friends\.matchFlowHint"\)\}\s*</p>',
        ),
    ),
    (
        "arenaHostHint",
        re.compile(
            r'\n\s*<p className="mt-1 text-xs leading-5 text-muted-foreground" data-arena-host-hint="true">\s*'
            r'\{t\("friends\.arenaHostHint"\)\}\s*</p>',
        ),
    ),
    (
        "arenaBoardHint",
        re.compile(
            r'\n\s*<p className="mt-1 text-xs leading-5 text-muted-foreground">\{t\("friends\.arenaBoardHint"\)\}</p>',
        ),
    ),
]


def blank_message_hints(path: pathlib.Path) -> None:
    text = path.read_text(encoding="utf-8")
    replacements = [
        (
            'matchFlowHint: "Match a player first, then message or meet offline to set time and court.",',
            'matchFlowHint: "",',
        ),
        (
            'arenaHostHint: "Set time and/or venue and preferred level, then wait for a challenger.",',
            'arenaHostHint: "",',
        ),
        (
            'arenaBoardHint: "Open, upcoming, and finished arenas in this city — visible to everyone.",',
            'arenaBoardHint: "",',
        ),
        (
            'matchFlowHint: "先匹配到人，再通过站内留言或线下沟通约定时间和场地。",',
            'matchFlowHint: "",',
        ),
        (
            'arenaHostHint: "先定时间和/或场地，以及想匹配的水平，然后等人来应战。",',
            'arenaHostHint: "",',
        ),
        (
            'arenaBoardHint: "本城进行中、未来与已结束的擂台及结果，全员可见。",',
            'arenaBoardHint: "",',
        ),
    ]
    changed = 0
    for old, new in replacements:
        if old in text:
            text = text.replace(old, new, 1)
            changed += 1
    if changed:
        path.write_text(text, encoding="utf-8")
        print(f"blanked {changed} hint strings in {path}")
    else:
        print(f"messages hints already blank/absent: {path}")


def strip_friends(path: pathlib.Path) -> None:
    text = path.read_text(encoding="utf-8")
    changed = []
    for name, pat in PATTERNS:
        new, n = pat.subn("", text, count=1)
        if n:
            text = new
            changed.append(name)
    if not changed:
        if all(
            x not in text
            for x in (
                "data-match-flow-hint",
                "data-arena-host-hint",
                't("friends.arenaBoardHint")',
            )
        ):
            print(f"already stripped: {path}")
            return
        raise SystemExit(f"expected hint blocks not found in {path}")
    path.write_text(text, encoding="utf-8")
    print(f"stripped {', '.join(changed)} from {path}")


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("usage: strip-yueqiu-intro-copy.py <ROOT|/opt/tennis-ai|friends-view.tsx>")
    arg = pathlib.Path(sys.argv[1]).resolve()
    if arg.name == "friends-view.tsx":
        strip_friends(arg)
        return
    strip_friends(arg / "components/friends-view.tsx")
    blank_message_hints(arg / "lib/i18n/messages.ts")


if __name__ == "__main__":
    main()
