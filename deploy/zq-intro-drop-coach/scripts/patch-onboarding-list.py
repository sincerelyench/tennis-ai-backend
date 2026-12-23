#!/usr/bin/env python3
"""ZQ-212: stop the login intro modal from rendering the fourth coach point.

Keeps the first three items:
  onboard.level / onboard.score / onboard.analyze
Drops onboard.history (+ historyDesc). Does not change skip/start or timing.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

MARK = "ZQ-212 drop coach intro point"

FOURTH_PATTERNS = [
    re.compile(
        r""",?\s*\{\s*titleKey:\s*["']onboard\.history["']\s*,\s*descKey:\s*["']onboard\.historyDesc["']\s*\}""",
        re.M,
    ),
    re.compile(
        r""",?\s*\{\s*"titleKey"\s*:\s*"onboard\.history"\s*,\s*"descKey"\s*:\s*"onboard\.historyDesc"\s*\}""",
        re.M,
    ),
]

SKIP_DIR_NAMES = {"node_modules", ".next", ".git", "coverage"}


def skip_path(path: Path) -> bool:
    for part in path.parts:
        if part in SKIP_DIR_NAMES or part.startswith(".next"):
            return True
        if "backup" in part.lower() or part.startswith(".zq-"):
            return True
    return False


def patch_text(text: str) -> tuple[str, int]:
    n = 0
    for pat in FOURTH_PATTERNS:
        text, c = pat.subn("", text)
        n += c
    return text, n


def main() -> int:
    root = Path(sys.argv[1] if len(sys.argv) > 1 else "/opt/tennis-ai")
    if not root.exists():
        print("FAIL: missing", root)
        return 1
    changed = 0
    still = []
    scanned = 0
    for path in root.rglob("*"):
        if not path.is_file() or skip_path(path):
            continue
        if path.suffix.lower() not in {".ts", ".tsx", ".js", ".jsx"}:
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        if "onboard.history" not in text:
            continue
        scanned += 1
        new, n = patch_text(text)
        if n:
            if MARK not in new:
                new = new.rstrip() + f"\n// {MARK}\n"
            path.write_text(new, encoding="utf-8")
            changed += 1
            print("patched", path, "removed", n)
            text = new
        if re.search(r"""titleKey:\s*["']onboard\.history["']""", text):
            still.append(str(path))
    print(f"OK onboarding list files={changed} scanned_with_history={scanned}")
    if still:
        print("FAIL: fourth intro item still listed in:")
        for item in still:
            print(" ", item)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
