#!/usr/bin/env python3
"""ZQ-206: when SSR already seeded ladder rows, defer client refreshLadder."""
from __future__ import annotations

import re
import sys
from pathlib import Path

MARK = "ZQ-206 defer-ssr-refetch"


def patch(path: Path) -> None:
    text = path.read_text(encoding="utf-8")
    if MARK in text:
        print(f"OK already: {path}")
        return

    # Replace the cityReady → refreshLadder effect. Live (post tab-switch) often:
    #   useEffect(() => {
    #     if (!cityReady) return;
    #     void refreshLadder();
    #   }, [format, cityId, cityReady]);
    # Older may still include directoryCount.
    pat = re.compile(
        r"useEffect\(\(\)\s*=>\s*\{\s*"
        r"if\s*\(!cityReady\)\s*return;\s*"
        r"void\s+refreshLadder\(\);\s*"
        r"\}\s*,\s*\[format,\s*cityId,\s*cityReady(?:,\s*directoryCount)?\]\s*\);",
        re.MULTILINE,
    )
    repl = (
        "useEffect(() => {\n"
        "    if (!cityReady) return;\n"
        f"    // {MARK}: SSR HTML already has rows — avoid stacking a cold API on first paint.\n"
        "    const seeded =\n"
        "      Array.isArray(initialLadderRows) && initialLadderRows.length > 0;\n"
        "    if (seeded) {\n"
        "      const t = window.setTimeout(() => {\n"
        "        void refreshLadder();\n"
        "      }, 2500);\n"
        "      return () => window.clearTimeout(t);\n"
        "    }\n"
        "    void refreshLadder();\n"
        "  }, [format, cityId, cityReady]);"
    )
    new_text, n = pat.subn(repl, text, count=1)
    if n != 1:
        raise SystemExit(
            f"FAIL: refreshLadder cityReady effect not found uniquely in {path} (n={n})"
        )
    path.write_text(new_text, encoding="utf-8")
    print(f"OK deferred SSR refetch in {path}")


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("usage: inject-defer-ssr-refetch.py <friends-view.tsx>")
    patch(Path(sys.argv[1]))


if __name__ == "__main__":
    main()
