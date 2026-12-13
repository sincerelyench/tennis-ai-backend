#!/usr/bin/env python3
"""ZQ-206: bare / → /ladder before auth, so open-default works for guests too."""
from __future__ import annotations

import re
import sys
from pathlib import Path

MARK = "ZQ-206 default-ladder middleware"


def patch(path: Path) -> None:
    text = path.read_text(encoding="utf-8")
    if MARK in text:
        print(f"OK already: {path}")
        return

    # Insert at start of middleware function body after pathname bind.
    # Live forms vary; prefer after `const { pathname } = request.nextUrl;`
    anchor = re.search(
        r"(export function middleware\(request: NextRequest\)\s*\{)",
        text,
    )
    if not anchor:
        raise SystemExit(f"FAIL: middleware export not found in {path}")

    snippet = (
        anchor.group(1)
        + f"\n  /* {MARK}: 打开默认进排行榜 */\n"
        + "  {\n"
        + "    const p0 = request.nextUrl.pathname;\n"
        + '    if (p0 === "/" || p0 === "") {\n'
        + "      const url = request.nextUrl.clone();\n"
        + '      url.pathname = "/ladder";\n'
        + "      return NextResponse.redirect(url);\n"
        + "    }\n"
        + "  }\n"
    )
    text = text[: anchor.start()] + snippet + text[anchor.end() :]
    path.write_text(text, encoding="utf-8")
    print(f"OK middleware default → /ladder in {path}")


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("usage: inject-middleware-default-ladder.py <middleware.ts>")
    patch(Path(sys.argv[1]))


if __name__ == "__main__":
    main()
