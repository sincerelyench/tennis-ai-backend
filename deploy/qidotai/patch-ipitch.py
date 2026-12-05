#!/usr/bin/env python3
"""Include the qidotai snippet before every `location /` in ipitch.conf."""
from __future__ import annotations

import sys
from pathlib import Path

MARKER = "# qidotai (managed)"
INCLUDE = "    include /etc/nginx/snippets/qidotai.locations;"
NEEDLE = "    location / {"


def patch(text: str) -> str:
    if MARKER in text or "snippets/qidotai.locations" in text:
        return text
    if NEEDLE not in text:
        raise SystemExit("ipitch.conf has no '    location / {' to anchor the qidotai include")
    block = f"    {MARKER}\n{INCLUDE}\n\n"
    return text.replace(NEEDLE, block + NEEDLE)


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("usage: patch-ipitch.py /etc/nginx/conf.d/ipitch.conf")
    path = Path(sys.argv[1])
    original = path.read_text(encoding="utf-8")
    updated = patch(original)
    if updated == original:
        print(f"qidotai include already present: {path}")
        return
    path.write_text(updated, encoding="utf-8")
    print(f"inserted qidotai include x{updated.count(MARKER)}: {path}")


if __name__ == "__main__":
    main()
