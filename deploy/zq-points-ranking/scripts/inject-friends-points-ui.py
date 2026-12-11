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

SORT_STATE = f"""  // {MARK_B}: sort by points|rating (default points desc)
  const [ladderSort, setLadderSort] = useState<"points" | "rating">("points");
"""

# Flat refreshLadder (unit-test scaffold / older trees).
REFRESH_NEW = (
    f"      // {MARK_B}: metric follows column sort (default points)\n"
    "      const q = new URLSearchParams({\n"
    "        format,\n"
    "        cityId: cityId || \"\",\n"
    "        metric: ladderSort,\n"
    "      });\n"
    "      const res = await fetch(`/tennis/api/friends/ladder?${q}`, { credentials: \"include\" });\n"
)

# Live / ZQ-164 nested load(cid) helper inside refreshLadder.
REFRESH_LIVE_OLD = (
    "        const q = new URLSearchParams({ format, cityId: cid || \"\" });\n"
    "        const res = await fetch(`/tennis/api/friends/ladder?${q}`, { credentials: \"include\" });\n"
)

REFRESH_LIVE_NEW = (
    f"        // {MARK_B}: metric follows column sort (default points)\n"
    "        const q = new URLSearchParams({\n"
    "          format,\n"
    "          cityId: cid || \"\",\n"
    "          metric: ladderSort,\n"
    "        });\n"
    "        const res = await fetch(`/tennis/api/friends/ladder?${q}`, { credentials: \"include\" });\n"
)

COLUMN_HEADER = f'''
        {{/* {MARK_B}: sortable 积分 | 评分 headers */}}
        <div
          className="flex items-center gap-3 border-b border-border px-4 py-2 text-[11px] font-semibold text-muted-foreground"
          data-ladder-column-headers="true"
          role="row"
        >
          <span className="w-6 shrink-0 tabular-nums" aria-hidden>#</span>
          <span className="min-w-0 flex-1 font-medium normal-case tracking-normal">{{t("friends.rankTitle")}}</span>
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
          <span className="w-[4.5rem] shrink-0" aria-hidden />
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
    if REFRESH_LIVE_OLD in src:
        return src.replace(REFRESH_LIVE_OLD, REFRESH_LIVE_NEW, 1)
    old = (
        '      const q = new URLSearchParams({ format, cityId: cityId || "" });\n'
        '      const res = await fetch(`/tennis/api/friends/ladder?${q}`, { credentials: "include" });\n'
    )
    if old in src:
        return src.replace(old, REFRESH_NEW, 1)
    for city_key, replacement in (
        ("cid", REFRESH_LIVE_NEW),
        ("cityId", REFRESH_NEW),
    ):
        pat = re.compile(
            rf"const q = new URLSearchParams\(\{{ format, cityId: {city_key} \|\| \"\" \}}\);\n"
            rf"\s*const res = await fetch\(`/tennis/api/friends/ladder\?\$\{{q}}`, \{{ credentials: \"include\" \}}\);",
        )
        m = pat.search(src)
        if m:
            return src[: m.start()] + replacement + src[m.end() :]
    raise SystemExit("inject-friends-points-ui: refreshLadder fetch not found")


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
    if 'data-ladder-column-headers="true"' in src:
        return src
    # Prefer inserting right before empty-state / ladder list after format toggle
    # If empty check exists: `{ladder.length === 0 ? (`
    marker = "{ladder.length === 0 ? ("
    # Find ladder panel instance (after data-friends-ladder-panel)
    panel = src.find('data-friends-ladder-panel="true"')
    if panel < 0:
        panel = src.find('data-ladder={format}')
    search_from = panel if panel >= 0 else 0
    idx = src.find(marker, search_from)
    if idx < 0:
        raise SystemExit("inject-friends-points-ui: ladder empty check not found")
    return src[:idx] + COLUMN_HEADER + "\n        " + src[idx:]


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


def inject_helpers(src: str) -> str:
    """Ensure pointsLabel + ratingLabel helpers exist in LadderRowView."""
    if "pointsLabel" in src and "provisionalNote" in src and "const ratingLabel = row.rating.toFixed(1)" in src:
        # Strip leftover metric ternary ratingLabel if any
        return src

    dual_helpers = f"""  // Plain numeric rating (no trailing ?); unplayed → small caption under score.
  // {MARK_B} dual columns: always show points + rating
  const pointsValue =
    typeof (row as {{ points?: number }}).points === "number"
      ? (row as {{ points: number }}).points
      : null;
  const pointsProvisional = (row as {{ pointsProvisional?: boolean }}).pointsProvisional === true;
  const pointsLabel =
    pointsValue == null
      ? "—"
      : Number.isInteger(pointsValue)
        ? String(pointsValue)
        : pointsValue.toFixed(1);
  const ratingLabel = row.rating.toFixed(1);
  const provisionalNote = t("friends.pointsProvisional");
"""

    v1_label = re.compile(
        r"  // Plain numeric rating \(no trailing \?\); unplayed → small caption under score\.\n"
        r"(?:  // ZQ-200[^\n]*\n)?"
        r"  const pointsValue =[\s\S]*?const provisionalNote = t\(\"friends\.pointsProvisional\"\);\n",
    )
    if v1_label.search(src):
        return v1_label.sub(dual_helpers, src, count=1)

    stock = (
        "  // Plain numeric rating (no trailing ?); unplayed → small caption under score.\n"
        "  const ratingLabel = row.rating.toFixed(1);\n"
    )
    if stock in src:
        return src.replace(stock, dual_helpers, 1)

    needle = '  const unprovenNote = t("friends.seedOnly");\n'
    if needle in src and "pointsLabel" not in src:
        return src.replace(needle, needle + dual_helpers, 1)

    raise SystemExit("inject-friends-points-ui: rating helpers anchor not found")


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
        data-ladder-points-provisional={{pointsProvisional ? "true" : "false"}}
      >
        <p
          className="text-sm font-bold tabular-nums text-foreground"
          data-ladder-points={{pointsValue ?? ""}}
          data-ladder-points-display={{pointsLabel}}
        >
          {{pointsLabel}}
        </p>
        {{pointsProvisional ? (
          <p
            className="text-[10px] font-normal leading-snug text-amber-700"
            data-ladder-points-provisional="true"
          >
            {{provisionalNote}}
          </p>
        ) : null}}
      </div>
      <div
        className="flex w-[3.5rem] shrink-0 flex-col items-end gap-0.5"
        data-ladder-rating-col="true"
        data-ladder-rating-block={{unplayed ? "unproven" : "tested"}}
      >
        <p
          className="text-sm font-bold tabular-nums text-foreground"
          data-ladder-rating={{row.rating}}
          data-ladder-rating-display={{ratingLabel}}
          data-ladder-untested={{unplayed ? "true" : "false"}}
          data-ladder-projected={{!unplayed && row.projected ? "true" : "false"}}
          aria-label={{unplayed ? `${{ratingLabel}} · ${{unprovenNote}}` : ratingLabel}}
        >
          {{ratingLabel}}
        </p>
        {{unplayed ? (
          <p
            className="max-w-[3.5rem] text-right text-[10px] font-normal leading-snug text-muted-foreground"
            data-ladder-untested-hint="true"
            data-ladder-unproven-note="true"
          >
            {{unprovenNote}}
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

    # Final cleanup: no metric toggle, has dual cols + sort
    if 'data-ladder-metric-toggle="true"' in out:
        raise SystemExit("inject-friends-points-ui: metric toggle still present")
    if 'data-ladder-column-headers="true"' not in out:
        raise SystemExit("inject-friends-points-ui: column headers missing")
    if 'data-ladder-points-col="true"' not in out:
        raise SystemExit("inject-friends-points-ui: points column missing")

    if out != src:
        path.write_text(out, encoding="utf-8")
        print(f"patched {path}")
    else:
        print(f"already patched {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
