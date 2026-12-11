#!/usr/bin/env python3
"""
ZQ-200: i18n keys for 积分 / Points metric (en + zh, no mixed copy).
"""
from __future__ import annotations

import pathlib
import sys

MARK = "ZQ-200 ladder-points"

EN_KEYS = f"""      // {MARK}
      metricAria: "Sort ladder by column",
      metricRating: "Rating",
      metricPoints: "Points",
      pointsProvisional: "Provisional",
      pointsHelpTitle: "Ladder points",
      pointsHelpBody:
        "Points are separate from the UTR-style rating.\\n\\nBoth Points and Rating columns always show. Tap a column header to sort (default: Points descending).\\n\\nAfter the opponent confirms a score that counts for the ladder, both sides gain or lose points:\\nE = 1 / (1 + 10^((R_opp − R_self) / 0.8))\\nΔ = 32 × (actual − E)\\nactual = 1 win / 0.5 draw / 0 loss.\\nR is the current ladder rating (or self-level seed).\\nStarting points come from self-level (2.0→1000 … 5.0→2700; default 1400).\\nRows below the match-count threshold show Provisional.",
"""

ZH_KEYS = f"""      // {MARK}
      metricAria: "按列排序排行榜",
      metricRating: "评分",
      metricPoints: "积分",
      pointsProvisional: "暂定",
      pointsHelpTitle: "排行榜积分",
      pointsHelpBody:
        "积分与等级分（UTR 风格评分）分开累计。\\n\\n「积分」「评分」两列始终显示；点列头按该列排序（默认按积分降序）。\\n\\n对方确认且计入排行的比分后，双方按下列公式增减积分：\\nE = 1 / (1 + 10^((对方等级分 − 己方等级分) / 0.8))\\nΔ = 32 × (实际得分 − E)\\n实际得分：胜 1 / 平 0.5 / 负 0。\\n等级分取当前排行评分；若无则用自评。\\n初始积分按自评（2.0→1000 … 5.0→2700；缺省 1400）。\\n场次未达门槛的行标注「暂定」。",
"""


def inject_locale(src: str, singles_line: str, block: str) -> str:
    idx = src.find(singles_line)
    if idx < 0:
        raise SystemExit(f"inject-messages-points: missing anchor {singles_line!r}")
    window = src[idx : idx + 500]
    if "metricPoints:" in window and "pointsProvisional:" in window:
        return src
    return src[:idx] + singles_line + "\n" + block + src[idx + len(singles_line) :]


def main() -> int:
    if len(sys.argv) < 2:
        print("usage: inject-messages-points.py <messages.ts>", file=sys.stderr)
        return 2
    path = pathlib.Path(sys.argv[1])
    src = path.read_text(encoding="utf-8")
    # Insert after singles key in friends section (appears twice: en then zh)
    out = inject_locale(src, '      singles: "Singles",\n', EN_KEYS)
    out = inject_locale(out, '      singles: "单打",\n', ZH_KEYS)
    if out != src:
        path.write_text(out, encoding="utf-8")
        print(f"patched {path}")
    else:
        print(f"already patched {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
