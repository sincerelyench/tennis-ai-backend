#!/usr/bin/env python3
"""ZQ-211: extend AppShell client redirect to leftover coach paths."""
from __future__ import annotations

import sys
from pathlib import Path

MARK = "ZQ-211 hide leftover coach paths"

OLD = '''    if (pathname === "/coach" || pathname.startsWith("/coach/")) {
      router.replace(COACH_HIDDEN_REDIRECT);
    }'''

NEW = f'''    if (
      pathname === "/coach" ||
      pathname.startsWith("/coach/") ||
      pathname === "/coaches" ||
      pathname.startsWith("/coaches/") ||
      pathname === "/guest/coach" ||
      pathname.startsWith("/guest/coach/") ||
      pathname === "/guest/leaderboard" ||
      pathname.startsWith("/guest/leaderboard/")
    ) {{
      router.replace(COACH_HIDDEN_REDIRECT);
    }}
    // {MARK}'''


def main() -> int:
    root = Path(sys.argv[1] if len(sys.argv) > 1 else "/opt/tennis-ai")
    path = root / "components" / "app-shell.tsx"
    if not path.exists():
        print("WARN: missing", path, "(guest pages may not use AppShell)")
        return 0
    text = path.read_text(encoding="utf-8")
    if MARK in text:
        print("OK already patched", path)
        return 0
    if OLD in text:
        text = text.replace(OLD, NEW, 1)
        path.write_text(text, encoding="utf-8")
        print("OK patched", path)
        return 0
    import re

    pat = re.compile(
        r'if \(pathname === "/coach" \|\| pathname\.startsWith\("/coach/"\)\) \{\s*'
        r"router\.replace\(COACH_HIDDEN_REDIRECT\);\s*"
        r"\}",
        re.M,
    )
    new, n = pat.subn(NEW, text, count=1)
    if n:
        path.write_text(new, encoding="utf-8")
        print("OK patched", path)
        return 0
    # Already customized: still append nothing if SHOW_COACH_TAB filter exists.
    if 'item.key === "coach"' in text and "SHOW_COACH_TAB" in text:
        print("OK coach tab already filtered; leftover routes handled by middleware")
        return 0
    print("WARN: expected ZQ-202 coach redirect snippet not found in", path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
