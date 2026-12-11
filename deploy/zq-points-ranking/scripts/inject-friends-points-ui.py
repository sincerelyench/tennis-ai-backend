#!/usr/bin/env python3
"""
ZQ-200: Ladder UI — 评分 / 积分 metric toggle + 暂定 badge.

Surgical patch of friends-view.tsx. Idempotent.
"""
from __future__ import annotations

import pathlib
import re
import sys

MARK = "ZQ-200 ladder-points"

METRIC_STATE = f"""  // {MARK}
  const [ladderMetric, setLadderMetric] = useState<"rating" | "points">("rating");
"""

# Legacy flat refreshLadder (unit-test scaffold).
REFRESH_OLD = (
    "      const q = new URLSearchParams({ format, cityId: cityId || \"\" });\n"
    "      const res = await fetch(`/tennis/api/friends/ladder?${q}`, { credentials: \"include\" });\n"
)

REFRESH_NEW = (
    f"      // {MARK}: include metric=rating|points\n"
    "      const q = new URLSearchParams({\n"
    "        format,\n"
    "        cityId: cityId || \"\",\n"
    "        metric: ladderMetric,\n"
    "      });\n"
    "      const res = await fetch(`/tennis/api/friends/ladder?${q}`, { credentials: \"include\" });\n"
)

# Live / ZQ-164 nested load(cid) helper inside refreshLadder.
REFRESH_LIVE_OLD = (
    "        const q = new URLSearchParams({ format, cityId: cid || \"\" });\n"
    "        const res = await fetch(`/tennis/api/friends/ladder?${q}`, { credentials: \"include\" });\n"
)

REFRESH_LIVE_NEW = (
    f"        // {MARK}: include metric=rating|points\n"
    "        const q = new URLSearchParams({\n"
    "          format,\n"
    "          cityId: cid || \"\",\n"
    "          metric: ladderMetric,\n"
    "        });\n"
    "        const res = await fetch(`/tennis/api/friends/ladder?${q}`, { credentials: \"include\" });\n"
)

METRIC_TOGGLE = f'''
        {{/* {MARK}: 评分 / 积分 */}}
        <div className="flex gap-2" data-ladder-metric-toggle="true" role="tablist" aria-label={{t("friends.metricAria")}}>
          {{([
            ["rating", "friends.metricRating"],
            ["points", "friends.metricPoints"],
          ] as const).map(([key, labelKey]) => (
            <button
              key={{key}}
              type="button"
              role="tab"
              aria-selected={{ladderMetric === key}}
              data-ladder-metric={{key}}
              data-ladder-metric-selected={{ladderMetric === key ? "true" : undefined}}
              onClick={{() => setLadderMetric(key)}}
              className={{cn(
                "flex-1 rounded-lg px-3 py-2 text-sm font-semibold",
                ladderMetric === key ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
              )}}
            >
              {{t(labelKey)}}
            </button>
          ))}}
        </div>
'''

# Pass metric into LadderRowView
ROW_CALL_OLD = """            {ladder.map((row, index) => (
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

ROW_CALL_NEW = f"""            {{ladder.map((row, index) => (
              <LadderRowView
                key={{row.id}}
                row={{row}}
                last={{index === ladder.length - 1}}
                selfRow={{isSelfLadderRow(row)}}
                busy={{introBusy}}
                metric={{ladderMetric}}
                onOpen={{() => void openLadderPlayerDetail(row)}}
                onChallenge={{() => challengeLadderRow(row)}}
              />
            ))}}"""

ROW_FN_OLD = """function LadderRowView({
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

ROW_FN_NEW = f"""function LadderRowView({{
  row,
  last,
  selfRow,
  busy,
  metric = "rating",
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
  metric?: "rating" | "points";
  onOpen: () => void;
  onChallenge: () => void;
}}) {{"""

RATING_LABEL_OLD = """  // Plain numeric rating (no trailing ?); unplayed → small caption under score.
  const ratingLabel = row.rating.toFixed(1);"""

RATING_LABEL_NEW = f"""  // Plain numeric rating (no trailing ?); unplayed → small caption under score.
  // {MARK}: points metric shows integer-ish points + optional 暂定
  const pointsValue =
    typeof (row as {{ points?: number }}).points === "number"
      ? (row as {{ points: number }}).points
      : null;
  const pointsProvisional = (row as {{ pointsProvisional?: boolean }}).pointsProvisional === true;
  const ratingLabel =
    metric === "points" && pointsValue != null
      ? (Number.isInteger(pointsValue) ? String(pointsValue) : pointsValue.toFixed(1))
      : row.rating.toFixed(1);
  const provisionalNote = t("friends.pointsProvisional");"""

# After unproven note block, add provisional for points
UNPROVEN_BLOCK = """              {unplayed ? (
                <p
                  className="max-w-[8.5rem] text-right text-[10px] font-normal leading-snug text-muted-foreground"
                  data-ladder-untested-hint="true"
                  data-ladder-unproven-note="true"
                >
                  {unprovenNote}
                </p>
              ) : null}"""

UNPROVEN_BLOCK_NEW = f"""              {{unplayed && metric !== "points" ? (
                <p
                  className="max-w-[8.5rem] text-right text-[10px] font-normal leading-snug text-muted-foreground"
                  data-ladder-untested-hint="true"
                  data-ladder-unproven-note="true"
                >
                  {{unprovenNote}}
                </p>
              ) : null}}
              {{metric === "points" && pointsProvisional ? (
                <p
                  className="max-w-[8.5rem] text-right text-[10px] font-normal leading-snug text-amber-700"
                  data-ladder-points-provisional="true"
                >
                  {{provisionalNote}}
                </p>
              ) : null}}"""


def inject_state(src: str) -> str:
    if "ladderMetric" in src and MARK in src:
        return src
    # After format state
    m = re.search(
        r'const \[format, setFormat\] = useState<LadderFormat>\("singles"\);\n',
        src,
    )
    if not m:
        raise SystemExit("inject-friends-points-ui: format state not found")
    return src[: m.end()] + METRIC_STATE + src[m.end() :]


def inject_refresh(src: str) -> str:
    if "metric: ladderMetric" in src:
        return src
    if REFRESH_LIVE_OLD in src:
        return src.replace(REFRESH_LIVE_OLD, REFRESH_LIVE_NEW, 1)
    if REFRESH_OLD in src:
        return src.replace(REFRESH_OLD, REFRESH_NEW, 1)
    # Try looser patterns (flat cityId, then nested cid)
    for city_key, indent, replacement in (
        ("cityId", "      ", REFRESH_NEW),
        ("cid", "        ", REFRESH_LIVE_NEW),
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
    """Ensure refresh effect depends on ladderMetric."""
    # Live: }, [format, cityId, cityReady, directoryCount]);
    if re.search(
        r"\}, \[format, cityId, cityReady, ladderMetric(?:, directoryCount)?\]\);",
        src,
    ):
        return src
    pat = re.compile(r"\}, \[format, cityId, cityReady(?:, directoryCount)?\]\);")

    def repl(m: re.Match[str]) -> str:
        return m.group(0).replace("cityReady", "cityReady, ladderMetric", 1)

    out, n = pat.subn(repl, src, count=3)
    return out


def inject_toggle(src: str) -> str:
    if 'data-ladder-metric-toggle="true"' in src:
        return src
    marker = 'data-ladder-toggle="true"'
    idx = src.find(marker)
    if idx < 0:
        raise SystemExit("inject-friends-points-ui: format toggle not found")
    map_idx = src.find("FORMATS.map", idx)
    if map_idx < 0:
        raise SystemExit("inject-friends-points-ui: FORMATS.map not found after toggle")
    # After the map's closing `))}` find the parent `</div>`
    close_map = src.find("))}", map_idx)
    if close_map < 0:
        raise SystemExit("inject-friends-points-ui: FORMATS.map close not found")
    close_div = src.find("</div>", close_map)
    if close_div < 0:
        raise SystemExit("inject-friends-points-ui: format toggle </div> not found")
    abs_end = close_div + len("</div>")
    return src[:abs_end] + "\n" + METRIC_TOGGLE + src[abs_end:]


def inject_row_call(src: str) -> str:
    if "metric={ladderMetric}" in src:
        return src
    if ROW_CALL_OLD in src:
        return src.replace(ROW_CALL_OLD, ROW_CALL_NEW, 1)
    pat = re.compile(
        r"<LadderRowView\n"
        r"\s*key=\{row\.id\}\n"
        r"\s*row=\{row\}\n"
        r"\s*last=\{index === ladder\.length - 1\}\n"
        r"\s*selfRow=\{isSelfLadderRow\(row\)\}\n"
        r"\s*busy=\{introBusy\}\n"
        r"\s*onOpen=\{\(\) => void openLadderPlayerDetail\(row\)\}\n"
        r"\s*onChallenge=\{\(\) => challengeLadderRow\(row\)\}\n"
        r"\s*/>",
    )
    m = pat.search(src)
    if not m:
        raise SystemExit("inject-friends-points-ui: LadderRowView call not found")
    replacement = (
        "<LadderRowView\n"
        "                key={row.id}\n"
        "                row={row}\n"
        "                last={index === ladder.length - 1}\n"
        "                selfRow={isSelfLadderRow(row)}\n"
        "                busy={introBusy}\n"
        "                metric={ladderMetric}\n"
        "                onOpen={() => void openLadderPlayerDetail(row)}\n"
        "                onChallenge={() => challengeLadderRow(row)}\n"
        "              />"
    )
    return src[: m.start()] + replacement + src[m.end() :]


def inject_row_fn(src: str) -> str:
    if 'metric = "rating"' in src and "metric?: \"rating\" | \"points\"" in src:
        return src
    if ROW_FN_OLD in src:
        return src.replace(ROW_FN_OLD, ROW_FN_NEW, 1)
    # Accept `row: any &` scaffolds used in unit tests
    alt_old = ROW_FN_OLD.replace(
        "row: LadderRow & { rankDelta?: number | null; ratingDelta?: number | null };",
        "row: any & { rankDelta?: number | null; ratingDelta?: number | null };",
    )
    if alt_old in src:
        return src.replace(alt_old, ROW_FN_NEW, 1)
    raise SystemExit("inject-friends-points-ui: LadderRowView fn not found")


def inject_row_labels(src: str) -> str:
    out = src
    if "pointsProvisional" not in out or 'data-ladder-points-provisional="true"' not in out:
        if RATING_LABEL_OLD in out:
            out = out.replace(RATING_LABEL_OLD, RATING_LABEL_NEW, 1)
        elif "pointsValue" not in out:
            raise SystemExit("inject-friends-points-ui: ratingLabel block not found")
        if UNPROVEN_BLOCK in out:
            out = out.replace(UNPROVEN_BLOCK, UNPROVEN_BLOCK_NEW, 1)
        elif 'data-ladder-points-provisional="true"' not in out:
            raise SystemExit("inject-friends-points-ui: unproven block not found")
    if 'data-ladder-metric={metric}' not in out:
        if "data-ladder-rating={row.rating}" in out:
            out = out.replace(
                "data-ladder-rating={row.rating}",
                'data-ladder-rating={metric === "points" ? pointsValue ?? row.rating : row.rating}\n'
                "                data-ladder-metric={metric}",
                1,
            )
    return out


def inject_row(src: str) -> str:
    out = inject_row_call(src)
    out = inject_row_fn(out)
    out = inject_row_labels(out)
    return out


def main() -> int:
    if len(sys.argv) < 2:
        print("usage: inject-friends-points-ui.py <friends-view.tsx>", file=sys.stderr)
        return 2
    path = pathlib.Path(sys.argv[1])
    src = path.read_text(encoding="utf-8")
    out = inject_state(src)
    out = inject_refresh(out)
    out = inject_effect_deps(out)
    out = inject_toggle(out)
    out = inject_row(out)
    if out != src:
        path.write_text(out, encoding="utf-8")
        print(f"patched {path}")
    else:
        print(f"already patched {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
