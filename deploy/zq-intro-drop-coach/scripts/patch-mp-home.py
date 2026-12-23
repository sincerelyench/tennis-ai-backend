#!/usr/bin/env python3
"""ZQ-212: drop coach selling card from mini-program home intro, if present."""
from __future__ import annotations

import sys
from pathlib import Path

REPLACEMENTS = [
    ("教练与 AI 建议", "赛后看排名变化"),
    (
        "向真实教练留言请教，或用 AI 问答解决训练疑问。",
        "排名按与对手水平相近程度计算，打完就能看到升降。",
    ),
    ("找教练", "看排名"),
]


def patch_file(path: Path) -> bool:
    text = path.read_text(encoding="utf-8")
    orig = text
    for old, new in REPLACEMENTS:
        if old in text:
            text = text.replace(old, new)
    if text != orig:
        path.write_text(text, encoding="utf-8")
        print("patched", path)
        return True
    print("OK already", path)
    return False


def main() -> int:
    root = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
    home = root / "pages" / "home" / "home.wxml"
    if not home.exists():
        # Allow passing the home.wxml file itself.
        if root.is_file() and root.name == "home.wxml":
            home = root
        else:
            print("SKIP: no pages/home/home.wxml under", root)
            return 0
    patch_file(home)
    text = home.read_text(encoding="utf-8")
    if "教练与 AI 建议" in text or "找教练" in text:
        print("FAIL: coach selling copy still in", home)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
