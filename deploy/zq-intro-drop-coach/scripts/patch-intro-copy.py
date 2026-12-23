#!/usr/bin/env python3
"""ZQ-212: drop coach selling points from 涨球乐 login intro copy.

Surgical string replace only. Does not rewrite whole message files,
ladder columns, rating-provisional copy, or tab flags.
"""
from __future__ import annotations

import sys
from pathlib import Path

OLD_LEAD_ZH = "多打球、约对手、看排名、找教练——让我们大家一起涨球。"
NEW_LEAD_ZH = "多打球、约对手、看排名——让我们大家一起涨球。"

OLD_LEAD_EN = (
    "Play more, find rivals, track your rank, and get coaching — "
    "let's all level up together."
)
NEW_LEAD_EN = "Play more, find rivals, track your rank — let's all level up together."

# Fourth selling-point strings. Leave unused keys in messages if present;
# the onboarding list patch stops rendering them.
OLD_HISTORY_ZH = "AI 教练与真实网络教练"
OLD_HISTORY_DESC_ZH = "日常训练有疑问，可获 AI 教练与真实网络教练指导。"
OLD_HISTORY_EN = "AI coach and real network coaches"
OLD_HISTORY_DESC_EN = (
    "Ask questions in daily training and get guidance from the AI coach "
    "and real network coaches."
)

REPLACEMENTS = [
    (OLD_LEAD_ZH, NEW_LEAD_ZH),
    (OLD_LEAD_EN, NEW_LEAD_EN),
    # Older lead variants that still mention 找教练.
    (
        "多打球、约对手、看排名、找教练——让我们大家一起涨球乐。",
        NEW_LEAD_ZH,
    ),
    (
        "涨球可以帮助你，有AI教练和真实教练帮助你提高水平，还能让你约到合适的球友，通过比赛提高水平。让我们大家一起涨球。",
        NEW_LEAD_ZH,
    ),
]

SKIP_DIR_NAMES = {
    "node_modules",
    ".next",
    ".git",
    "coverage",
}

TEXT_SUFFIXES = {
    ".ts",
    ".tsx",
    ".js",
    ".jsx",
    ".json",
    ".html",
    ".wxml",
    ".md",
}


def skip_path(path: Path) -> bool:
    for part in path.parts:
        if part in SKIP_DIR_NAMES or part.startswith(".next"):
            return True
        if "backup" in part.lower() or part.startswith(".zq-"):
            return True
    return False


def iter_files(root: Path):
    for path in root.rglob("*"):
        if not path.is_file():
            continue
        if skip_path(path):
            continue
        if path.suffix.lower() not in TEXT_SUFFIXES:
            continue
        yield path


def main() -> int:
    root = Path(sys.argv[1] if len(sys.argv) > 1 else "/opt/tennis-ai")
    if not root.exists():
        print("FAIL: missing", root)
        return 1
    changed = 0
    leftover_lead = []
    for path in iter_files(root):
        try:
            text = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        orig = text
        for old, new in REPLACEMENTS:
            if old in text:
                text = text.replace(old, new)
        if text != orig:
            path.write_text(text, encoding="utf-8")
            changed += 1
            print("patched", path)
        if OLD_LEAD_ZH in text or "看排名、找教练" in text:
            leftover_lead.append(str(path))
    print(f"OK intro copy files={changed}")
    if leftover_lead:
        print("FAIL: leftover 找教练 lead in:")
        for item in leftover_lead:
            print(" ", item)
        return 1
    # Coach selling-point strings may remain as unused i18n keys; that is OK
    # as long as the onboarding list no longer renders a fourth item.
    _ = (
        OLD_HISTORY_ZH,
        OLD_HISTORY_DESC_ZH,
        OLD_HISTORY_EN,
        OLD_HISTORY_DESC_EN,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
