#!/usr/bin/env python3
"""Point package.json build at guarded-next-build.sh (heap + prod refuse) (ZQ-195)."""
from __future__ import annotations

import json
import sys
from pathlib import Path

# Prefer the guard script so `npm run build` under /opt/tennis-ai fails closed.
BUILD = "bash scripts/guarded-next-build.sh"
# Fallback string used only when the guard file is missing (should not happen after hygiene).
FALLBACK = "NODE_OPTIONS='--max-old-space-size=1536' next build"


def main() -> int:
    root = Path(sys.argv[1] if len(sys.argv) > 1 else "/opt/tennis-ai")
    path = root / "package.json"
    if not path.is_file():
        print(f"MISSING {path}", file=sys.stderr)
        return 1
    guard = root / "scripts" / "guarded-next-build.sh"
    data = json.loads(path.read_text())
    scripts = data.setdefault("scripts", {})
    before = scripts.get("build")
    scripts["build"] = BUILD if guard.is_file() else FALLBACK
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
    print(f"package.json build: {before!r} -> {scripts['build']!r}")
    if not guard.is_file():
        print(f"WARN: missing {guard}; installed heap-only fallback", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
