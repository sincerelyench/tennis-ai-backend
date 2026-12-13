#!/usr/bin/env python3
"""
ZQ-200b: Ladder UI — dual columns 积分 | 评分, click header to sort.

燕青: 不要「评分/积分」Tab；两列始终显示；点列头排序；默认积分降序。

Idempotent. Also migrates away from the earlier metric-toggle inject (ZQ-200).
"""
from __future__ import annotations

import pathlib
import re
import sys

MARK = "ZQ-200 ladder-points"
MARK_B = "ZQ-200b dual-column"
MARK_C = "ZQ-200c four-cols"  # 排名 | 名字 | 积分 | 评分；战绩在名字下；无独立挑战列

SORT_STATE = f"""  // {MARK_B}: sort by points|rating (default points desc)
  const [ladderSort, setLadderSort] = useState<"points" | "rating">("points");
"""

REFRESH_NEW = (
    f"      // {MARK_B}: metric follows column sort (default points)\n"
    "      const q = new URLSearchParams({\n"
    "        format,\n"
    "        cityId: cityId || \"\",\n"
    "        metric: ladderSort,\n"
    "      });\n"
    "      const res = await fetch(`/tennis/api/friends/ladder?${q}`, { credentials: \"include\" });\n"
)

COLUMN_HEADER = f'''
        {{/* {MARK_C}: 4 cols — 排名 | 名字 | 积分 | 评分 */}}
        <div
          className="flex items-center gap-3 border-b border-border px-4 py-2 text-[11px] font-semibold text-muted-foreground"
          data-ladder-column-headers="true"
          data-ladder-four-cols="true"
          role="row"
        >
          <span className="w-6 shrink-0 tabular-nums">{{t("friends.colRank")}}</span>
          <span className="min-w-0 flex-1 font-medium normal-case tracking-normal">{{t("friends.colName")}}</span>
          <button
            type="button"
            role="columnheader"
            aria-sort={{ladderSort === "points" ? "descending" : "none"}}
            data-ladder-sort="points"
            data-ladder-sort-active={{ladderSort === "points" ? "true" : undefined}}
            onClick={{() => setLadderSort("points")}}
            className={{cn(
              "w-[4.25rem] shrink-0 text-right",
              ladderSort === "points" ? "text-primary" : "hover:text-foreground",
            )}}
          >
            {{t("friends.metricPoints")}}{{ladderSort === "points" ? " ↓" : ""}}
          </button>
          <button
            type="button"
            role="columnheader"
            aria-sort={{ladderSort === "rating" ? "descending" : "none"}}
            data-ladder-sort="rating"
            data-ladder-sort-active={{ladderSort === "rating" ? "true" : undefined}}
            onClick={{() => setLadderSort("rating")}}
            className={{cn(
              "w-[3.5rem] shrink-0 text-right",
              ladderSort === "rating" ? "text-primary" : "hover:text-foreground",
            )}}
          >
            {{t("friends.metricRating")}}{{ladderSort === "rating" ? " ↓" : ""}}
          </button>
        </div>
'''

# Challenge / 我 — under name, not its own column
CHALLENGE_UNDER_NAME = f'''
          {{/* {MARK_C}: challenge under name — not a 5th column */}}
          <div className="mt-1" data-ladder-name-actions="true">
            {{selfRow ? (
              <span
                className="text-[11px] font-medium text-muted-foreground"
                data-ladder-self-badge="true"
              >
                {{t("friends.matchYou")}}
              </span>
            ) : (
              <button
                type="button"
                data-ladder-challenge={{row.id}}
                disabled={{busy}}
                onClick={{onChallenge}}
                className="text-[11px] font-semibold text-primary underline-offset-2 hover:underline disabled:opacity-60"
              >
                {{t("friends.matchChallenge")}}
              </button>
            )}}
          </div>
'''

ROW_CALL_NEW = """            {ladder.map((row, index) => (
              <LadderRowView
                key={row.id}
                row={row}
                last={index === ladder.length - 1}
                selfRow={isSelfLadderRow(row)}
                busy={introBusy}
                onOpen={() => void openLadderPlayerDetail(row)}
                onChallenge={() => challengeLadderRow(row)}
              />
            ))}"""

ROW_FN_NEW = f"""function LadderRowView({{
  row,
  last,
  selfRow,
  busy,
  onOpen,
  onChallenge,
}}: {{
  row: LadderRow & {{
    rankDelta?: number | null;
    ratingDelta?: number | null;
    points?: number;
    pointsProvisional?: boolean;
  }};
  last: boolean;
  selfRow: boolean;
  busy: boolean;
  onOpen: () => void;
  onChallenge: () => void;
}}) {{"""

# Dual-column score block replacing the single rating block inside the name row.
# We rewrite the whole return of LadderRowView for clarity when MARK_B not present.


def strip_v1_toggle(src: str) -> str:
    """Remove ZQ-200 metric tab toggle if present."""
    if 'data-ladder-metric-toggle="true"' not in src:
        return src
    # Remove comment + div block
    src = re.sub(
        r"\n?\s*\{/\* ZQ-200 ladder-points: 评分 / 积分 \*/\}\s*"
        r'<div className="flex gap-2" data-ladder-metric-toggle="true"[\s\S]*?</div>\n',
        "\n",
        src,
        count=1,
    )
    if 'data-ladder-metric-toggle="true"' in src:
        src = re.sub(
            r'\n?\s*<div className="flex gap-2" data-ladder-metric-toggle="true"[\s\S]*?</div>\n',
            "\n",
            src,
            count=1,
        )
    return src


def strip_v1_state(src: str) -> str:
    src = re.sub(
        r"\n?\s*// ZQ-200 ladder-points\n\s*const \[ladderMetric, setLadderMetric\] = useState<\"rating\" \| \"points\">\(\"rating\"\);\n",
        "\n",
        src,
    )
    src = re.sub(
        r"\n?\s*const \[ladderMetric, setLadderMetric\] = useState<\"rating\" \| \"points\">\(\"rating\"\);\n",
        "\n",
        src,
    )
    return src


def strip_v1_metric_prop(src: str) -> str:
    src = re.sub(r"\n\s*metric=\{ladderMetric\}", "", src)
    return src


def inject_state(src: str) -> str:
    if "ladderSort" in src and MARK_B in src:
        return src
    if "const [ladderSort, setLadderSort]" in src:
        return src
    m = re.search(
        r'const \[format, setFormat\] = useState<LadderFormat>\("singles"\);\n',
        src,
    )
    if not m:
        raise SystemExit("inject-friends-points-ui: format state not found")
    return src[: m.end()] + SORT_STATE + src[m.end() :]


def inject_refresh(src: str) -> str:
    if "metric: ladderSort" in src:
        return src
    # Replace v1 metric: ladderMetric
    if "metric: ladderMetric" in src:
        return src.replace("metric: ladderMetric", "metric: ladderSort").replace(
            "// ZQ-200: include metric=rating|points",
            f"// {MARK_B}: metric follows column sort (default points)",
        )
    old = (
        '      const q = new URLSearchParams({ format, cityId: cityId || "" });\n'
        '      const res = await fetch(`/tennis/api/friends/ladder?${q}`, { credentials: "include" });\n'
    )
    if old in src:
        return src.replace(old, REFRESH_NEW, 1)
    pat = re.compile(
        r"const q = new URLSearchParams\(\{ format, cityId: cityId \|\| \"\" \}\);\n"
        r"\s*const res = await fetch\(`/tennis/api/friends/ladder\?\$\{q\}`, \{ credentials: \"include\" \}\);",
    )
    m = pat.search(src)
    if not m:
        raise SystemExit("inject-friends-points-ui: refreshLadder fetch not found")
    return src[: m.start()] + REFRESH_NEW + src[m.end() :]


def inject_effect_deps(src: str) -> str:
    # Prefer ladderSort; migrate ladderMetric → ladderSort in deps
    src = src.replace("cityReady, ladderMetric,", "cityReady, ladderSort,")
    src = src.replace("ladderMetric, directoryCount", "ladderSort, directoryCount")
    if re.search(
        r"\}, \[format, cityId, cityReady, ladderSort(?:, directoryCount)?\]\);",
        src,
    ):
        return src
    pat = re.compile(r"\}, \[format, cityId, cityReady(?:, directoryCount)?\]\);")

    def repl(m: re.Match[str]) -> str:
        return m.group(0).replace("cityReady", "cityReady, ladderSort", 1)

    return pat.subn(repl, src, count=3)[0]


def inject_column_headers(src: str) -> str:
    # Upgrade older dual-col header (with challenge spacer) → four-col header
    if 'data-ladder-four-cols="true"' in src:
        return src
    if 'data-ladder-column-headers="true"' in src:
        src = re.sub(
            r"\s*\{/\* ZQ-200b dual-column: sortable 积分 \| 评分 headers \*/\}\s*"
            r'<div\n'
            r'          className="flex items-center gap-3 border-b border-border px-4 py-2 text-\[11px\] font-semibold text-muted-foreground"\n'
            r'          data-ladder-column-headers="true"\n'
            r'          role="row"\n'
            r'        >[\s\S]*?'
            r'          <span className="w-\[4\.5rem\] shrink-0" aria-hidden />\n'
            r'        </div>',
            "\n" + COLUMN_HEADER,
            src,
            count=1,
        )
        if 'data-ladder-four-cols="true"' in src:
            return src
        # Looser: replace from data-ladder-column-headers through its closing div
        m = re.search(
            r'<div\n'
            r'          className="flex items-center gap-3 border-b border-border px-4 py-2 text-\[11px\] font-semibold text-muted-foreground"\n'
            r'          data-ladder-column-headers="true"\n'
            r'(?:          data-ladder-four-cols="true"\n)?'
            r'          role="row"\n'
            r'        >[\s\S]*?</div>',
            src,
        )
        if m:
            return src[: m.start()] + COLUMN_HEADER.strip() + src[m.end() :]
        raise SystemExit("inject-friends-points-ui: could not upgrade column headers")

    marker = "{ladder.length === 0 ? ("
    panel = src.find('data-friends-ladder-panel="true"')
    if panel < 0:
        panel = src.find('data-ladder={format}')
    search_from = panel if panel >= 0 else 0
    idx = src.find(marker, search_from)
    if idx < 0:
        raise SystemExit("inject-friends-points-ui: ladder empty check not found")
    return src[:idx] + COLUMN_HEADER + "\n        " + src[idx:]


def move_challenge_under_name(src: str) -> str:
    """ZQ-200c: remove trailing challenge column; put 挑战/我 under the name."""
    if 'data-ladder-name-actions="true"' in src:
        # Also drop any leftover trailing column challenge block
        src = re.sub(
            r"\n\s*\{selfRow \? \(\n"
            r"\s*<span\n"
            r'\s*className="shrink-0 rounded-md bg-muted px-2 py-1 text-\[11px\] font-medium text-muted-foreground"\n'
            r'\s*data-ladder-self-badge="true"\n'
            r"\s*>\n"
            r"\s*\{t\(\"friends\.matchYou\"\)\}\n"
            r"\s*</span>\n"
            r"\s*\) : \(\n"
            r"\s*<button\n"
            r'\s*type="button"\n'
            r"\s*data-ladder-challenge=\{row\.id\}\n"
            r"[\s\S]*?"
            r"\s*\{t\(\"friends\.matchChallenge\"\)\}\n"
            r"\s*</button>\n"
            r"\s*\)\}\n",
            "\n",
            src,
            count=1,
        )
        return src

    # Insert under-name actions after delta block (or after publicRecord / name button area)
    row_mark = src.find("data-ladder-row={row.id}")
    if row_mark < 0:
        raise SystemExit("inject-friends-points-ui: data-ladder-row missing for four-cols")

    points = src.find('data-ladder-points-col="true"', row_mark)
    if points < 0:
        raise SystemExit("inject-friends-points-ui: points-col missing before four-cols refine")
    region = src[row_mark:points]
    insert_at = -1
    m = re.search(r"\{deltaLabel \? \([\s\S]*?\) : null\}\n", region)
    if m:
        insert_at = row_mark + m.end()
    else:
        m2 = re.search(r"\{publicRecord \? \([\s\S]*?\) : null\}\n", region)
        if m2:
            insert_at = row_mark + m2.end()
        else:
            # After name button / justify-between close inside name column
            m3 = re.search(
                r'data-ladder-player-name=\{row\.id\}[\s\S]*?</button>\n\s*</div>\n',
                region,
            )
            if m3:
                insert_at = row_mark + m3.end()
            else:
                insert_at = src.rfind("</div>", row_mark, points)

    if insert_at < 0:
        raise SystemExit("inject-friends-points-ui: cannot find name-column insert point")

    src = src[:insert_at] + CHALLENGE_UNDER_NAME + src[insert_at:]

    # Remove trailing challenge column (after rating-col)
    src = re.sub(
        r"\n\s*\{selfRow \? \(\n"
        r"\s*<span\n"
        r'\s*className="shrink-0 rounded-md bg-muted px-2 py-1 text-\[11px\] font-medium text-muted-foreground"\n'
        r'\s*data-ladder-self-badge="true"\n'
        r"\s*>\n"
        r"\s*\{t\(\"friends\.matchYou\"\)\}\n"
        r"\s*</span>\n"
        r"\s*\) : \(\n"
        r"\s*<button\n"
        r'\s*type="button"\n'
        r"\s*data-ladder-challenge=\{row\.id\}\n"
        r"[\s\S]*?"
        r"\s*\{t\(\"friends\.matchChallenge\"\)\}\n"
        r"\s*</button>\n"
        r"\s*\)\}\n",
        "\n",
        src,
        count=1,
    )
    return src


def inject_row_call(src: str) -> str:
    # Ensure no metric= prop on LadderRowView calls in ladder list
    src = strip_v1_metric_prop(src)
    if ROW_CALL_NEW in src:
        return src
    # Already has LadderRowView without metric — ok
    if re.search(
        r"<LadderRowView\n\s*key=\{row\.id\}\n\s*row=\{row\}\n",
        src,
    ):
        return src
    raise SystemExit("inject-friends-points-ui: LadderRowView call not found")


def inject_row_fn_signature(src: str) -> str:
    """Ensure LadderRowView accepts points fields (no metric prop)."""
    if MARK_B + " dual columns" in src or (
        "pointsProvisional?: boolean" in src and 'metric = "rating"' not in src
        and "metric?: \"rating\" | \"points\"" not in src
        and "function LadderRowView" in src
    ):
        # May still have metric prop from v1 — strip it
        pass

    # Strip metric from destructuring / types if present
    src = re.sub(
        r"\n  metric = \"rating\",\n  onOpen,",
        "\n  onOpen,",
        src,
        count=1,
    )
    src = re.sub(
        r"\n  metric\?: \"rating\" \| \"points\";\n  onOpen:",
        "\n  onOpen:",
        src,
        count=1,
    )

    if "points?: number" in src and "pointsProvisional?: boolean" in src:
        return src

    old = """function LadderRowView({
  row,
  last,
  selfRow,
  busy,
  onOpen,
  onChallenge,
}: {
  row: LadderRow & { rankDelta?: number | null; ratingDelta?: number | null };
  last: boolean;
  selfRow: boolean;
  busy: boolean;
  onOpen: () => void;
  onChallenge: () => void;
}) {"""
    if old in src:
        return src.replace(old, ROW_FN_NEW, 1)
    # Already extended type without metric
    if "function LadderRowView({" in src and "points?: number" not in src:
        src = src.replace(
            "row: LadderRow & { rankDelta?: number | null; ratingDelta?: number | null };",
            "row: LadderRow & {\n    rankDelta?: number | null;\n    ratingDelta?: number | null;\n"
            "    points?: number;\n    pointsProvisional?: boolean;\n  };",
            1,
        )
    return src


POINTS_LABEL_INT = (
    '  const pointsLabel =\n'
    '    pointsValue == null ? "—" : String(Math.round(pointsValue));\n'
)

POINTS_LABEL_LEGACY = (
    "  const pointsLabel =\n"
    '    pointsValue == null\n'
    '      ? "—"\n'
    "      : Number.isInteger(pointsValue)\n"
    "        ? String(pointsValue)\n"
    "        : pointsValue.toFixed(1);\n"
)


RATING_PROVISIONAL_HELPERS = """  const ratingMatchCount =
    typeof (row as unknown as { ratingMatchCount?: number }).ratingMatchCount === "number"
      ? (row as unknown as { ratingMatchCount: number }).ratingMatchCount
      : typeof (row as unknown as { qualifiedMatches?: number }).qualifiedMatches === "number"
        ? (row as unknown as { qualifiedMatches: number }).qualifiedMatches
        : (row.wins ?? 0) + (row.losses ?? 0);
  const ratingProvisional =
    typeof (row as unknown as { ratingProvisional?: boolean }).ratingProvisional === "boolean"
      ? (row as unknown as { ratingProvisional: boolean }).ratingProvisional
      : ratingMatchCount < 3;
  const ratingProvisionalNote = t("friends.seedOnly");
"""


def inject_helpers(src: str) -> str:
    """Ensure pointsLabel + ratingLabel + 评分暂定 helpers in LadderRowView."""
    dual_helpers = f"""  // 积分整数 / 评分 3dp；评分场次不足标「评分暂定」（积分列不标暂定）
  // {MARK_B} dual columns: always show points + rating
  const pointsValue =
    typeof (row as {{ points?: number }}).points === "number"
      ? (row as {{ points: number }}).points
      : null;
{POINTS_LABEL_INT}  const ratingLabel = row.rating.toFixed(3);
{RATING_PROVISIONAL_HELPERS}"""

    # Already has full helpers (incl. rating provisional)
    if (
        "pointsLabel" in src
        and "const ratingLabel = row.rating.toFixed(3)" in src
        and "ratingProvisionalNote" in src
        and "data-ladder-points-provisional" not in src
    ):
        return src

    # Upgrade plain dual helpers → add rating provisional
    if (
        "pointsLabel" in src
        and "const ratingLabel = row.rating.toFixed(3)" in src
        and "ratingProvisionalNote" not in src
    ):
        # Insert after ratingLabel line
        src = re.sub(
            r"(  const ratingLabel = row\.rating\.toFixed\(3\);\n)",
            r"\1" + RATING_PROVISIONAL_HELPERS,
            src,
            count=1,
        )
        # Drop leftover points-only provisional helpers if any
        src = re.sub(
            r"\n\s*const pointsProvisional = \(row as \{ pointsProvisional\?: boolean \}\)\.pointsProvisional === true;\n",
            "\n",
            src,
        )
        src = re.sub(
            r'\n\s*const provisionalNote = t\("friends\.pointsProvisional"\);\n',
            "\n",
            src,
        )
        return src

    v1_label = re.compile(
        r"  // Plain numeric rating[^\n]*\n"
        r"(?:  // ZQ-200[^\n]*\n)?"
        r"  const pointsValue =[\s\S]*?(?:const provisionalNote = t\(\"friends\.pointsProvisional\"\);\n|const ratingProvisionalNote = t\(\"friends\.seedOnly\"\);\n|const ratingLabel = row\.rating\.toFixed\([13]\);\n)",
    )
    if v1_label.search(src):
        return v1_label.sub(dual_helpers, src, count=1)

    stock = (
        "  // Plain numeric rating (no trailing ?); unplayed → small caption under score.\n"
        "  const ratingLabel = row.rating.toFixed(1);\n"
    )
    if stock in src:
        return src.replace(stock, dual_helpers, 1)

    stock3 = (
        "  // Plain numeric rating (no trailing ?); unplayed → small caption under score.\n"
        "  const ratingLabel = row.rating.toFixed(3);\n"
    )
    if stock3 in src and "pointsLabel" not in src:
        return src.replace(stock3, dual_helpers, 1)

    needle = '  const unprovenNote = t("friends.seedOnly");\n'
    if needle in src and "pointsLabel" not in src:
        return src.replace(needle, dual_helpers, 1)

    if "pointsLabel" in src and "const ratingLabel = row.rating.toFixed(3)" in src:
        return src

    raise SystemExit("inject-friends-points-ui: rating helpers anchor not found")


def upgrade_rating_three_decimals(src: str) -> str:
    """Idempotent: 评分 display to 3dp + slightly wider column for 7.5xx."""
    src = src.replace(
        "const ratingLabel = row.rating.toFixed(1);",
        "const ratingLabel = row.rating.toFixed(3);",
    )
    # Detail sheet when present
    src = src.replace(
        "ladderDetail.rating.toFixed(1)",
        "ladderDetail.rating.toFixed(3)",
    )
    # Widen rating col for three decimals (4.300 / 7.512)
    src = src.replace(
        'className="flex w-[3.5rem] shrink-0 flex-col items-end gap-0.5"\n'
        '        data-ladder-rating-col="true"',
        'className="flex w-[4.5rem] shrink-0 flex-col items-end gap-0.5"\n'
        '        data-ladder-rating-col="true"',
    )
    src = src.replace(
        'className="max-w-[3.5rem] text-right text-[10px] font-normal leading-snug text-muted-foreground"\n'
        '            data-ladder-untested-hint="true"',
        'className="max-w-[4.5rem] text-right text-[10px] font-normal leading-snug text-muted-foreground"\n'
        '            data-ladder-untested-hint="true"',
    )
    return src


def upgrade_points_integer_display(src: str) -> str:
    """Idempotent: 积分列不要小数点 — Math.round 整数显示（燕青）。"""
    if POINTS_LABEL_LEGACY in src:
        src = src.replace(POINTS_LABEL_LEGACY, POINTS_LABEL_INT)
    src = re.sub(
        r"  const pointsLabel =\n"
        r'    pointsValue == null\n'
        r'      \? "—"\n'
        r"      : Number\.isInteger\(pointsValue\)\n"
        r"        \? String\(pointsValue\)\n"
        r"        : pointsValue\.toFixed\(1\);\n",
        POINTS_LABEL_INT,
        src,
        count=1,
    )
    src = src.replace(
        "ladderDetail.points.toFixed(1)",
        "String(Math.round(ladderDetail.points))",
    )
    src = src.replace(
        "Number(ladderDetail.points).toFixed(1)",
        "String(Math.round(Number(ladderDetail.points)))",
    )
    return src


def strip_points_provisional_ui(src: str) -> str:
    """Remove 积分列「暂定」only — 评分列暂定保留（燕青 2026-12-13 分列规则）."""
    src = re.sub(
        r"\n\s*\{pointsProvisional \? \(\s*"
        r"<p[\s\S]*?data-ladder-points-provisional=\"true\"[\s\S]*?</p>\s*"
        r"\) : null\}",
        "",
        src,
    )
    src = re.sub(
        r'\n\s*data-ladder-points-provisional=\{pointsProvisional \? "true" : "false"\}',
        "",
        src,
    )
    src = re.sub(
        r"\n\s*const pointsProvisional = \(row as \{ pointsProvisional\?: boolean \}\)\.pointsProvisional === true;\n",
        "\n",
        src,
    )
    src = re.sub(
        r'\n\s*const provisionalNote = t\("friends\.pointsProvisional"\);\n',
        "\n",
        src,
    )
    src = re.sub(
        r"\n\s*\{ladderDetail\.pointsProvisional \? \(\s*"
        r"<p[\s\S]{0,200}?pointsProvisional[\s\S]{0,80}?</p>\s*"
        r"\) : null\}",
        "",
        src,
    )
    return src


RATING_CAPTION_BLOCK = """
        {ratingProvisional ? (
          <p
            className="max-w-[4.5rem] text-right text-[10px] font-normal leading-snug text-muted-foreground"
            data-ladder-unproven-note="true"
            data-ladder-rating-provisional="true"
          >
            {ratingProvisionalNote}
          </p>
        ) : null}
"""


def ensure_rating_provisional_ui(src: str) -> str:
    """Ensure 评分列 shows「评分暂定 · 需比赛验证」when ratingProvisional."""
    src = inject_helpers(src)

    # Upgrade dual-col rating block attrs + caption
    if 'data-ladder-rating-col="true"' in src:
        # Use ratingProvisional for block/untested flags when helpers exist
        src = src.replace(
            'data-ladder-rating-block={unplayed ? "unproven" : "tested"}',
            'data-ladder-rating-block={ratingProvisional ? "unproven" : "tested"}',
        )
        src = src.replace(
            'data-ladder-untested={unplayed ? "true" : "false"}',
            'data-ladder-untested={ratingProvisional ? "true" : "false"}',
        )
        src = src.replace(
            "data-ladder-projected={!unplayed && row.projected ? \"true\" : \"false\"}",
            'data-ladder-projected={!ratingProvisional && row.projected ? "true" : "false"}',
        )
        src = src.replace(
            "aria-label={ratingLabel}",
            "aria-label={ratingProvisional ? `${ratingLabel} · ${ratingProvisionalNote}` : ratingLabel}",
        )
        src = src.replace(
            "aria-label={unplayed ? `${ratingLabel} · ${unprovenNote}` : ratingLabel}",
            "aria-label={ratingProvisional ? `${ratingLabel} · ${ratingProvisionalNote}` : ratingLabel}",
        )
        # Replace old unplayed-only caption with ratingProvisional caption
        src = re.sub(
            r"\n\s*\{unplayed \? \(\s*"
            r"<p[\s\S]*?data-ladder-unproven-note=\"true\"[\s\S]*?</p>\s*"
            r"\) : null\}",
            RATING_CAPTION_BLOCK,
            src,
        )
        src = re.sub(
            r"\n\s*\{unplayed \? \(\s*"
            r"<p[\s\S]*?data-ladder-untested-hint=\"true\"[\s\S]*?</p>\s*"
            r"\) : null\}",
            RATING_CAPTION_BLOCK,
            src,
        )
        if 'data-ladder-rating-provisional="true"' not in src:
            # Insert caption after rating <p>...</p> inside rating col
            m = re.search(
                r'(data-ladder-rating-col="true"[\s\S]*?'
                r'data-ladder-rating-display=\{ratingLabel\}[\s\S]*?</p>)',
                src,
            )
            if not m:
                # try simpler: after rating display paragraph closing
                m = re.search(
                    r'(data-ladder-rating=\{row\.rating\}[\s\S]*?</p>)',
                    src,
                )
            if m:
                insert_at = m.end()
                src = src[:insert_at] + RATING_CAPTION_BLOCK + src[insert_at:]
            else:
                raise SystemExit(
                    "inject-friends-points-ui: cannot insert rating provisional caption"
                )

    # Detail sheet: show seedOnly when rating provisional / unplayed
    if "ladderDetail" in src and 't("friends.seedOnly")' not in src.split("ladderDetail")[-1][:2500]:
        # best-effort: after detail rating display
        detail_cap = (
            '\n            {(ladderDetail as { ratingProvisional?: boolean }).ratingProvisional || '
            "!ladderDetail.played ? (\n"
            '              <p className="text-xs text-muted-foreground" data-ladder-detail-rating-provisional="true">\n'
            '                {t("friends.seedOnly")}\n'
            "              </p>\n"
            "            ) : null}"
        )
        # Only add once near detail rating toFixed
        if "ladderDetail.rating.toFixed(3)" in src and "data-ladder-detail-rating-provisional" not in src:
            src = src.replace(
                "ladderDetail.rating.toFixed(3)",
                "ladderDetail.rating.toFixed(3)",
                1,
            )
            # Insert after first occurrence of toFixed(3) closing tag nearby — soft
            src = re.sub(
                r"(ladderDetail\.rating\.toFixed\(3\)\}</[pPspanSPAN]+>)",
                r"\1" + detail_cap,
                src,
                count=1,
            )

    return src

def inject_dual_columns_in_row(src: str) -> str:
    """Replace single trailing rating block with 积分 + 评分 columns."""
    src = inject_helpers(src)
    return _replace_rating_with_dual(src)


def _replace_rating_with_dual(src: str) -> str:
    """Primary path: strip old score block from name row; insert dual cols before challenge."""
    if 'data-ladder-points-col="true"' in src:
        return src

    # Remove metric-era or stock rating block inside justify-between
    pat = re.compile(
        r'\n            <div\n'
        r'              className="flex shrink-0 flex-col items-end gap-0\.5"\n'
        r'              data-ladder-rating-block=\{unplayed \? "unproven" : "tested"\}\n'
        r'            >[\s\S]*?\n            </div>',
        re.M,
    )
    src2, n = pat.subn("", src, count=1)
    if n != 1:
        raise SystemExit(f"inject-friends-points-ui: expected 1 rating block to remove, got {n}")

    # Also simplify justify-between wrapper to just the name button (optional)
    # Insert dual columns before selfRow/challenge
    dual = f"""
      <div
        className="w-[4.25rem] shrink-0 text-right"
        data-ladder-points-col="true"
      >
        <p
          className="text-sm font-bold tabular-nums text-foreground"
          data-ladder-points={{pointsValue ?? ""}}
          data-ladder-points-display={{pointsLabel}}
        >
          {{pointsLabel}}
        </p>
      </div>
      <div
        className="flex w-[4.5rem] shrink-0 flex-col items-end gap-0.5"
        data-ladder-rating-col="true"
        data-ladder-rating-block={{ratingProvisional ? "unproven" : "tested"}}
      >
        <p
          className="text-sm font-bold tabular-nums text-foreground"
          data-ladder-rating={{row.rating}}
          data-ladder-rating-display={{ratingLabel}}
          data-ladder-untested={{ratingProvisional ? "true" : "false"}}
          data-ladder-projected={{!ratingProvisional && row.projected ? "true" : "false"}}
          aria-label={{ratingProvisional ? `${{ratingLabel}} · ${{ratingProvisionalNote}}` : ratingLabel}}
        >
          {{ratingLabel}}
        </p>
        {{ratingProvisional ? (
          <p
            className="max-w-[4.5rem] text-right text-[10px] font-normal leading-snug text-muted-foreground"
            data-ladder-unproven-note="true"
            data-ladder-rating-provisional="true"
          >
            {{ratingProvisionalNote}}
          </p>
        ) : null}}
      </div>
"""
    # Prefer inserting before `{selfRow ? (`
    anchor = "      {selfRow ? ("
    # Only the LadderRowView's challenge — last occurrence near end of function is fine;
    # use the one after data-ladder-row
    row_mark = src2.find('data-ladder-row={row.id}')
    if row_mark < 0:
        raise SystemExit("inject-friends-points-ui: data-ladder-row missing")
    idx = src2.find(anchor, row_mark)
    if idx < 0:
        raise SystemExit("inject-friends-points-ui: selfRow challenge anchor missing")
    return src2[:idx] + dual + "\n" + src2[idx:]


def main() -> int:
    if len(sys.argv) < 2:
        print("usage: inject-friends-points-ui.py <friends-view.tsx>", file=sys.stderr)
        return 2
    path = pathlib.Path(sys.argv[1])
    src = path.read_text(encoding="utf-8")

    out = src
    out = strip_v1_toggle(out)
    out = strip_v1_state(out)
    out = strip_v1_metric_prop(out)
    out = inject_state(out)
    out = inject_refresh(out)
    out = inject_effect_deps(out)
    out = inject_column_headers(out)
    out = inject_row_call(out)
    out = inject_row_fn_signature(out)
    out = inject_dual_columns_in_row(out)
    out = move_challenge_under_name(out)
    out = upgrade_rating_three_decimals(out)
    out = upgrade_points_integer_display(out)
    out = strip_points_provisional_ui(out)
    out = ensure_rating_provisional_ui(out)

    # Final cleanup: no metric toggle; four cols; 评分 3dp; 积分整数;
    # 积分无暂定；评分场次不足有暂定
    if 'data-ladder-metric-toggle="true"' in out:
        raise SystemExit("inject-friends-points-ui: metric toggle still present")
    if 'data-ladder-four-cols="true"' not in out:
        raise SystemExit("inject-friends-points-ui: four-cols header missing")
    if 'data-ladder-points-col="true"' not in out:
        raise SystemExit("inject-friends-points-ui: points column missing")
    if 'data-ladder-name-actions="true"' not in out:
        raise SystemExit("inject-friends-points-ui: name-actions (challenge under name) missing")
    if "const ratingLabel = row.rating.toFixed(3)" not in out:
        raise SystemExit("inject-friends-points-ui: rating must use toFixed(3)")
    if "const ratingLabel = row.rating.toFixed(1)" in out:
        raise SystemExit("inject-friends-points-ui: leftover toFixed(1) ratingLabel")
    if "String(Math.round(pointsValue))" not in out:
        raise SystemExit("inject-friends-points-ui: points must use Math.round")
    if "pointsValue.toFixed(1)" in out:
        raise SystemExit("inject-friends-points-ui: leftover points toFixed(1)")
    if "data-ladder-points-provisional" in out:
        raise SystemExit("inject-friends-points-ui: provisional points UI still present")
    if "provisionalNote" in out:
        raise SystemExit("inject-friends-points-ui: leftover points provisionalNote")
    if 'data-ladder-rating-provisional="true"' not in out:
        raise SystemExit("inject-friends-points-ui: rating provisional caption missing")
    if "ratingProvisionalNote" not in out:
        raise SystemExit("inject-friends-points-ui: ratingProvisionalNote helper missing")
    # Trailing column challenge button (h-9 primary) must be gone
    if re.search(
        r'data-ladder-challenge=\{row\.id\}[\s\S]{0,200}?className="h-9 shrink-0 rounded-lg bg-primary',
        out,
    ):
        raise SystemExit("inject-friends-points-ui: challenge still a trailing column")
    if out != src:
        path.write_text(out, encoding="utf-8")
        print(f"patched {path}")
    else:
        print(f"already patched {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
