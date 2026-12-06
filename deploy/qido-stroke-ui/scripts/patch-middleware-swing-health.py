#!/usr/bin/env python3
"""Allow anonymous GET/HEAD /api/swing/health (analyze still gated). Idempotent."""
from __future__ import annotations

import sys
from pathlib import Path

BLOCK = """
  // ZQ-189: public QIDO health probe for 动作指导 UI (analyze still requires login).
  if (
    (request.method === "GET" || request.method === "HEAD") &&
    (
      pathname === "/api/swing/health" ||
      pathname === "/tennis/api/swing/health"
    )
  ) {
    return withCors(request, NextResponse.next());
  }
"""


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("usage: patch-middleware-swing-health.py ROOT")
    path = Path(sys.argv[1]) / "middleware.ts"
    text = path.read_text(encoding="utf-8")
    if 'pathname === "/api/swing/health"' in text:
        print(f"middleware already allows swing health: {path}")
        return
    needle = "  // ZQ-182 guest coach read:"
    if needle not in text:
        raise SystemExit(f"ZQ-182 guest coach marker missing: {path}")
    text = text.replace(needle, BLOCK + "\n" + needle, 1)
    path.write_text(text, encoding="utf-8")
    print(f"middleware swing health allowed: {path}")


if __name__ == "__main__":
    main()
