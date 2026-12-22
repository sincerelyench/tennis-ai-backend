#!/usr/bin/env python3
"""ZQ-211: redirect leftover coach routes (incl. guest) to /ladder before auth."""
from __future__ import annotations

import re
import sys
from pathlib import Path

MARK = "ZQ-211: hide leftover coach routes before auth wall"

PATH_CHECKS = """
      pathname === "/coach" ||
      pathname.startsWith("/coach/") ||
      pathname === "/tennis/coach" ||
      pathname.startsWith("/tennis/coach/") ||
      pathname === "/coaches" ||
      pathname.startsWith("/coaches/") ||
      pathname === "/tennis/coaches" ||
      pathname.startsWith("/tennis/coaches/") ||
      pathname === "/guest/coach" ||
      pathname.startsWith("/guest/coach/") ||
      pathname === "/tennis/guest/coach" ||
      pathname.startsWith("/tennis/guest/coach/") ||
      pathname === "/guest/leaderboard" ||
      pathname.startsWith("/guest/leaderboard/") ||
      pathname === "/tennis/guest/leaderboard" ||
      pathname.startsWith("/tennis/guest/leaderboard/")
""".strip(
    "\n"
)

BLOCK = f"""  const {{ pathname }} = request.nextUrl;
  // {MARK} (layout never runs for guests).
  if (
    !SHOW_COACH_TAB &&
    (
{PATH_CHECKS}
    )
  ) {{
    const url = request.nextUrl.clone();
    const dest = COACH_HIDDEN_REDIRECT.startsWith("/")
      ? COACH_HIDDEN_REDIRECT
      : `/${{COACH_HIDDEN_REDIRECT}}`;
    url.pathname = pathname.startsWith("/tennis/") ? `/tennis${{dest}}` : dest;
    url.search = "";
    return NextResponse.redirect(url);
  }}
"""


def ensure_imports(text: str) -> str:
    if "SHOW_COACH_TAB" in text and "COACH_HIDDEN_REDIRECT" in text:
        m = re.search(r'import \{([^}]+)\} from "@/lib/feature-flags";', text)
        if m:
            names = [n.strip() for n in m.group(1).split(",") if n.strip()]
            changed = False
            for name in ("SHOW_COACH_TAB", "COACH_HIDDEN_REDIRECT"):
                if name not in names:
                    names.append(name)
                    changed = True
            if changed:
                text = (
                    text[: m.start()]
                    + f'import {{ {", ".join(names)} }} from "@/lib/feature-flags";'
                    + text[m.end() :]
                )
            return text
    insert = 'import { COACH_HIDDEN_REDIRECT, SHOW_COACH_TAB } from "@/lib/feature-flags";\n'
    old = (
        'import { NextResponse } from "next/server";\n'
        'import type { NextRequest } from "next/server";\n'
    )
    if old in text:
        return text.replace(old, old + insert, 1)
    m = re.search(r"(?:^import[^\n]+\n)+", text, flags=re.M)
    if m:
        return text[: m.end()] + insert + text[m.end() :]
    return insert + text


def upgrade_zq202_block(text: str) -> str | None:
    """Expand the existing ZQ-202 /coach-only redirect if present."""
    if 'pathname === "/guest/coach"' in text and "SHOW_COACH_TAB" in text:
        return text
    pat = re.compile(
        r"if \(\s*!SHOW_COACH_TAB &&\s*\(\s*"
        r'pathname === "/coach" \|\|\s*'
        r'pathname\.startsWith\("/coach/"\) \|\|\s*'
        r'pathname === "/tennis/coach" \|\|\s*'
        r'pathname\.startsWith\("/tennis/coach/"\)\s*'
        r"\)\s*\)",
        re.M,
    )
    repl = (
        "if (\n"
        "    !SHOW_COACH_TAB &&\n"
        "    (\n"
        f"{PATH_CHECKS}\n"
        "    )\n"
        "  )"
    )
    new, n = pat.subn(repl, text, count=1)
    if n:
        if MARK not in new:
            new = new.replace(
                "ZQ-202: hide-coach redirect before auth wall",
                "ZQ-202: hide-coach redirect before auth wall; " + MARK,
                1,
            )
        return new
    return None


def main() -> int:
    root = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
    path = root / "middleware.ts"
    if not path.exists():
        print("FAIL: missing", path)
        return 1
    text = path.read_text(encoding="utf-8")
    if MARK in text and 'pathname === "/guest/coach"' in text:
        print("OK: middleware already has ZQ-211 leftover coach redirects")
        return 0

    text = ensure_imports(text)
    upgraded = upgrade_zq202_block(text)
    if upgraded is not None:
        path.write_text(upgraded, encoding="utf-8")
        print(f"OK: expanded hide-coach middleware in {path}")
        return 0

    anchor = "  const { pathname } = request.nextUrl;\n"
    if anchor not in text:
        print("FAIL: pathname anchor missing")
        return 1
    if MARK not in text:
        text = text.replace(anchor, BLOCK, 1)
    path.write_text(text, encoding="utf-8")
    print(f"OK: injected leftover coach redirects into {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
