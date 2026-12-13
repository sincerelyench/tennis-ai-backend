#!/usr/bin/env python3
"""
ZQ-200f: i18n keys for 积分 / Points (en + zh). Updates help body to v2 cumulative rules.
"""
from __future__ import annotations

import pathlib
import re
import sys

MARK = "ZQ-200 ladder-points"

EN_HELP = (
    '"Points are separate from the UTR-style rating (cumulative v2).\\n\\n'
    "Ladder columns: Rank, Name, Points, Rating. Record text sits under the name. "
    "Tap Points/Rating headers to sort (default: Points descending).\\n\\n"
    "Never played → 0. After the opponent confirms a ladder score, "
    "both sides gain non-negative points based on result and rating gap: "
    "beat stronger opponents for large gains; lose to stronger still gains some; "
    "accepting weaker challengers still earns a win floor; farming losses slows gains.\\n"
    "Season: Asia/Shanghai calendar year — totals reset at Jan 1 00:00; only that year's "
    'confirmed public matches count. Points display as integers."'
)

ZH_HELP = (
    '"积分与等级分（UTR 风格评分）分开累计（v2 累计型）。\\n\\n'
    "排行榜四列：排名、名字、积分、评分。战绩文案在名字下方。"
    "点「积分」「评分」列头排序（默认按积分降序）。\\n\\n"
    "没打过比赛积分为 0。对方确认且计入排行的比分后，双方按强弱与胜负获得非负积分："
    "战胜强手涨得多；输给强手也有一定分；接低手挑战获胜仍有底分；狂输则涨得慢。\\n"
    "赛季：按 Asia/Shanghai 自然年，每年 1 月 1 日 00:00 清零重算，只计当年已确认公开赛。"
    '积分展示为整数。"'
)

EN_KEYS = f"""      // {MARK}
      metricAria: "Sort ladder by column",
      metricRating: "Rating",
      metricPoints: "Points",
      colRank: "Rank",
      colName: "Name",
      pointsProvisional: "Provisional",
      pointsHelpTitle: "Ladder points",
      pointsHelpBody:
        {EN_HELP},
"""

ZH_KEYS = f"""      // {MARK}
      metricAria: "按列排序排行榜",
      metricRating: "评分",
      metricPoints: "积分",
      colRank: "排名",
      colName: "名字",
      pointsProvisional: "暂定",
      pointsHelpTitle: "排行榜积分",
      pointsHelpBody:
        {ZH_HELP},
"""

COL_KEYS_EN = '      colRank: "Rank",\n      colName: "Name",\n'
COL_KEYS_ZH = '      colRank: "排名",\n      colName: "名字",\n'


def upgrade_seed_only(src: str) -> str:
    """评分暂定文案（积分列不使用）— 燕青：评分暂定 · 需比赛验证."""
    replacements = [
        (
            'seedOnly: "Rating not yet proven by matches"',
            'seedOnly: "Rating provisional · needs match proof"',
        ),
        (
            'seedOnly: "Not yet tested by matches"',
            'seedOnly: "Rating provisional · needs match proof"',
        ),
        (
            'seedOnly: "评分未经比赛证明"',
            'seedOnly: "评分暂定 · 需比赛验证"',
        ),
        (
            'seedOnly: "尚未经过比赛考验"',
            'seedOnly: "评分暂定 · 需比赛验证"',
        ),
        (
            'seedOnly: "尚未经比赛考验"',
            'seedOnly: "评分暂定 · 需比赛验证"',
        ),
    ]
    for old, new in replacements:
        if old in src:
            src = src.replace(old, new)
    return src


def upgrade_help(src: str) -> str:
    """Replace Elo / old v2 help bodies with current copy (points: no 暂定; annual season)."""
    patterns_en = [
        r'(pointsHelpBody:\s*\n\s*)"[^"]*(?:Starting points come from self-level|Provisional|Never played)[^"]*"',
        r'pointsHelpBody:\s*"[^"]*(?:Starting points come from self-level|Provisional)[^"]*"',
    ]
    patterns_zh = [
        r'(pointsHelpBody:\s*\n\s*)"[^"]*(?:初始积分按自评|暂定|没打过比赛积分)[^"]*"',
        r'pointsHelpBody:\s*"[^"]*(?:初始积分按自评|暂定)[^"]*"',
    ]
    for pat in patterns_en:
        if re.search(pat, src):
            if pat.startswith("(pointsHelpBody"):
                src = re.sub(pat, r"\1" + EN_HELP, src, count=1)
            else:
                src = re.sub(pat, "pointsHelpBody:\n        " + EN_HELP, src, count=1)
            break
    for pat in patterns_zh:
        if re.search(pat, src):
            if pat.startswith("(pointsHelpBody"):
                src = re.sub(pat, r"\1" + ZH_HELP, src, count=1)
            else:
                src = re.sub(pat, "pointsHelpBody:\n        " + ZH_HELP, src, count=1)
            break
    return src


def inject_locale(src: str, singles_line: str, block: str) -> str:
    idx = src.find(singles_line)
    if idx < 0:
        raise SystemExit(f"inject-messages-points: missing anchor {singles_line!r}")
    window = src[idx : idx + 800]
    if "metricPoints:" in window and "pointsProvisional:" in window:
        if "colRank:" in window and "colName:" in window:
            return src
        mp = "metricPoints:"
        mpos = src.find(mp, idx)
        if mpos < 0:
            return src
        line_end = src.find("\n", mpos)
        line = src[mpos:line_end]
        extra = COL_KEYS_EN if '"Points"' in line else COL_KEYS_ZH
        return src[: line_end + 1] + extra + src[line_end + 1 :]
    return src[:idx] + singles_line + "\n" + block + src[idx + len(singles_line) :]


def main() -> int:
    if len(sys.argv) < 2:
        print("usage: inject-messages-points.py <messages.ts>", file=sys.stderr)
        return 2
    path = pathlib.Path(sys.argv[1])
    src = path.read_text(encoding="utf-8")
    out = inject_locale(src, '      singles: "Singles",\n', EN_KEYS)
    out = inject_locale(out, '      singles: "单打",\n', ZH_KEYS)
    out = upgrade_help(out)
    out = upgrade_seed_only(out)
    if "评分暂定 · 需比赛验证" not in out and 'seedOnly:' in out:
        # Soft warn via stdout; apply still succeeds if locale keys differ
        print("WARN: zh seedOnly may not have been upgraded", file=sys.stderr)
    if out != src:
        path.write_text(out, encoding="utf-8")
        print(f"patched {path}")
    else:
        print(f"already patched {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
