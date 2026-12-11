#!/usr/bin/env python3
"""ZQ-202: redirect /coach → COACH_HIDDEN_REDIRECT in middleware before auth wall."""
from __future__ import annotations

import re
import sys
from pathlib import Path

MARK = "ZQ-202: hide-coach redirect before auth wall"


def main() -> None:
    root = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
    path = root / "middleware.ts"
    text = path.read_text()
    if MARK in text:
        print("OK: middleware already has hide-coach redirect")
        return

    header, _, rest = text.partition("export function middleware")
    if "SHOW_COACH_TAB" not in header:
        old = (
            'import { NextResponse } from "next/server";\n'
            'import type { NextRequest } from "next/server";\n'
        )
        new = (
            old
            + 'import { COACH_HIDDEN_REDIRECT, SHOW_COACH_TAB } from "@/lib/feature-flags";\n'
        )
        if old not in text:
            raise SystemExit("FAIL: cannot find middleware imports")
        text = text.replace(old, new, 1)
    else:
        m = re.search(r'import \{([^}]+)\} from "@/lib/feature-flags";', text)
        if not m:
            raise SystemExit("FAIL: feature-flags import missing after partial inject")
        names = [n.strip() for n in m.group(1).split(",") if n.strip()]
        for name in ("SHOW_COACH_TAB", "COACH_HIDDEN_REDIRECT"):
            if name not in names:
                names.append(name)
        text = (
            text[: m.start()]
            + f'import {{ {", ".join(names)} }} from "@/lib/feature-flags";'
            + text[m.end() :]
        )

    anchor = "  const { pathname } = request.nextUrl;\n"
    insert = (
        "  const { pathname } = request.nextUrl;\n"
        f"  // {MARK} (layout never runs for guests).\n"
        "  if (\n"
        "    !SHOW_COACH_TAB &&\n"
        "    (\n"
        '      pathname === "/coach" ||\n'
        '      pathname.startsWith("/coach/") ||\n'
        '      pathname === "/tennis/coach" ||\n'
        '      pathname.startsWith("/tennis/coach/")\n'
        "    )\n"
        "  ) {\n"
        "    const url = request.nextUrl.clone();\n"
        '    const dest = COACH_HIDDEN_REDIRECT.startsWith("/")\n'
        "      ? COACH_HIDDEN_REDIRECT\n"
        "      : `/${COACH_HIDDEN_REDIRECT}`;\n"
        '    url.pathname = pathname.startsWith("/tennis/") ? `/tennis${dest}` : dest;\n'
        '    url.search = "";\n'
        "    return NextResponse.redirect(url);\n"
        "  }\n"
    )
    if anchor not in text:
        raise SystemExit("FAIL: pathname anchor missing")
    text = text.replace(anchor, insert, 1)
    path.write_text(text)
    print(f"OK: injected hide-coach redirect into {path}")


if __name__ == "__main__":
    main()
