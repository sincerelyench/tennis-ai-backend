#!/usr/bin/env python3
"""Keep SHOW_COACH_TAB=false without replacing the whole feature-flags file."""
from __future__ import annotations

import re
import sys
from pathlib import Path

FLAG_LINE = "export const SHOW_COACH_TAB = false;"
REDIRECT_LINE = 'export const COACH_HIDDEN_REDIRECT = "/ladder";'


def main() -> int:
    root = Path(sys.argv[1] if len(sys.argv) > 1 else "/opt/tennis-ai")
    path = root / "lib" / "feature-flags.ts"
    if not path.exists():
        print("FAIL: missing", path)
        return 1
    text = path.read_text(encoding="utf-8")
    orig = text
    if re.search(r"export const SHOW_COACH_TAB\s*=\s*(true|false)\s*;", text):
        text = re.sub(
            r"export const SHOW_COACH_TAB\s*=\s*(true|false)\s*;",
            FLAG_LINE,
            text,
            count=1,
        )
    else:
        text = text.rstrip() + "\n\n" + FLAG_LINE + "\n"
    if "COACH_HIDDEN_REDIRECT" not in text:
        text = text.rstrip() + "\n\n" + REDIRECT_LINE + "\n"
    if text != orig:
        path.write_text(text, encoding="utf-8")
        print("OK updated", path)
    else:
        print("OK already", path)
    if "SHOW_COACH_TAB = false" not in path.read_text(encoding="utf-8"):
        print("FAIL: SHOW_COACH_TAB is not false")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
