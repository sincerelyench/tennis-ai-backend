#!/usr/bin/env python3
"""
ZQ-210 · Ladder column headers toggle asc/desc for 积分 and 评分.

Live (BUILD qBr3lIQJ… / ZQ-208+209): clicking 积分 or 评分 only switches the
active metric; order is always descending (↓). Same-column second click is a
no-op — Yanqing:「应按分数从高到低或从低到高排整表」.

Fix (friends-view.tsx only for UI):
  1) ladderSortDir state ("asc"|"desc", default desc)
  2) Same-column click toggles dir; cross-column click selects metric + resets desc
  3) Header shows ↑ / ↓; aria-sort ascending|descending
  4) refreshLadder sends order=ladderSortDir
  5) Optimistic local re-sort respects ladderSortDir (upgrades ZQ-209/207)

Idempotent. Does not change points formula, moments tab, or rating provisional.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

MARK = "ZQ-210 sort-direction"
MARK_DIR = "ZQ-210 ladderSortDir"
MARK_OPTIMISTIC = "ZQ-210 optimistic-sort-direction"
MARK_OPTIMISTIC_LEGACY_209 = "ZQ-209 optimistic-column-sort"
MARK_OPTIMISTIC_LEGACY_207 = "ZQ-207 optimistic-column-sort"

DIR_STATE = f"""  // {MARK_DIR}: asc|desc toggle on column header click (default desc)
  const [ladderSortDir, setLadderSortDir] = useState<"asc" | "desc">("desc");
"""


def ensure_dir_state(src: str) -> str:
    if "const [ladderSortDir, setLadderSortDir]" in src and MARK_DIR in src:
        return src
    if "const [ladderSortDir, setLadderSortDir]" in src:
        return src
    m = re.search(
        r"const \[ladderSort, setLadderSort\] = useState(?:<[^>]+>)?\(\"points\"\);\n",
        src,
    )
    if not m:
        raise SystemExit(
            "inject-fix-sort-direction-ui: ladderSort state not found — "
            "re-apply zq-points-ranking first"
        )
    return src[: m.end()] + DIR_STATE + src[m.end() :]


def patch_fetch_order(src: str) -> str:
    """Add order: ladderSortDir next to metric: ladderSort in URLSearchParams."""
    if re.search(r"order:\s*ladderSortDir", src):
        return src
    # Common shape from ZQ-200b inject
    pat = re.compile(
        r"(const q = new URLSearchParams\(\{\s*"
        r"format,\s*"
        r'cityId: cityId \|\| "",\s*'
        r"metric: ladderSort,\s*)"
        r"(\}\);)",
        re.MULTILINE,
    )
    m = pat.search(src)
    if m:
        return (
            src[: m.start()]
            + m.group(1)
            + f"        // {MARK}: API order=asc|desc\n"
            + "        order: ladderSortDir,\n"
            + "      "
            + m.group(2)
            + src[m.end() :]
        )
    # Fallback: metric: ladderSort alone inside object
    pat2 = re.compile(r"(metric:\s*ladderSort,)(\s*)")
    m2 = pat2.search(src)
    if not m2:
        raise SystemExit(
            "inject-fix-sort-direction-ui: metric: ladderSort fetch params not found"
        )
    return (
        src[: m2.end(1)]
        + f"\n        // {MARK}: API order=asc|desc\n"
        + "        order: ladderSortDir,"
        + m2.group(2)
        + src[m2.end() :]
    )


POINTS_ONCLICK = (
    "onClick={() => {\n"
    f"              // {MARK}: same column toggles asc/desc; switch resets to desc\n"
    '              if (ladderSort === "points") {\n'
    '                setLadderSortDir((d) => (d === "desc" ? "asc" : "desc"));\n'
    "              } else {\n"
    '                setLadderSort("points");\n'
    '                setLadderSortDir("desc");\n'
    "              }\n"
    "            }}"
)

RATING_ONCLICK = (
    "onClick={() => {\n"
    f"              // {MARK}: same column toggles asc/desc; switch resets to desc\n"
    '              if (ladderSort === "rating") {\n'
    '                setLadderSortDir((d) => (d === "desc" ? "asc" : "desc"));\n'
    "              } else {\n"
    '                setLadderSort("rating");\n'
    '                setLadderSortDir("desc");\n'
    "              }\n"
    "            }}"
)


def patch_points_header(src: str) -> str:
    # Replace simple setLadderSort("points") on the points button
    pat = re.compile(
        r'(data-ladder-sort="points"\s*'
        r"(?:data-ladder-sort-active=\{ladderSort === \"points\" \? \"true\" : undefined\}\s*)?"
        r")onClick=\{\(\)\s*=>\s*setLadderSort\(\"points\"\)\}",
        re.MULTILINE,
    )
    if not pat.search(src):
        # Already patched?
        if 'data-ladder-sort="points"' in src and "setLadderSortDir" in src:
            return src
        raise SystemExit(
            "inject-fix-sort-direction-ui: points header onClick not found"
        )
    src = pat.sub(r"\1" + POINTS_ONCLICK, src, count=1)

    # aria-sort for points
    src = re.sub(
        r'aria-sort=\{ladderSort === "points" \? "descending" : "none"\}',
        'aria-sort={ladderSort === "points" ? (ladderSortDir === "asc" ? "ascending" : "descending") : "none"}',
        src,
        count=1,
    )
    # arrow
    src = re.sub(
        r'(\{t\("friends\.metricPoints"\)\})\{ladderSort === "points" \? " ↓" : ""\}',
        r'\1{ladderSort === "points" ? (ladderSortDir === "asc" ? " ↑" : " ↓") : ""}',
        src,
        count=1,
    )
    # active attr + optional dir attr after data-ladder-sort="points"
    if "data-ladder-sort-dir=" not in src.split('data-ladder-sort="points"', 1)[-1][:400]:
        src = src.replace(
            'data-ladder-sort="points"',
            'data-ladder-sort="points"\n'
            '            data-ladder-sort-dir={ladderSort === "points" ? ladderSortDir : undefined}',
            1,
        )
    return src


def patch_rating_header(src: str) -> str:
    pat = re.compile(
        r'(data-ladder-sort="rating"\s*'
        r"(?:data-ladder-sort-active=\{ladderSort === \"rating\" \? \"true\" : undefined\}\s*)?"
        r")onClick=\{\(\)\s*=>\s*setLadderSort\(\"rating\"\)\}",
        re.MULTILINE,
    )
    if not pat.search(src):
        if 'data-ladder-sort="rating"' in src and "setLadderSortDir" in src:
            return src
        raise SystemExit(
            "inject-fix-sort-direction-ui: rating header onClick not found"
        )
    src = pat.sub(r"\1" + RATING_ONCLICK, src, count=1)

    src = re.sub(
        r'aria-sort=\{ladderSort === "rating" \? "descending" : "none"\}',
        'aria-sort={ladderSort === "rating" ? (ladderSortDir === "asc" ? "ascending" : "descending") : "none"}',
        src,
        count=1,
    )
    src = re.sub(
        r'(\{t\("friends\.metricRating"\)\})\{ladderSort === "rating" \? " ↓" : ""\}',
        r'\1{ladderSort === "rating" ? (ladderSortDir === "asc" ? " ↑" : " ↓") : ""}',
        src,
        count=1,
    )
    # Avoid double-injecting dir attr on points when searching rating block
    rating_idx = src.find('data-ladder-sort="rating"')
    if rating_idx >= 0:
        window = src[rating_idx : rating_idx + 500]
        if "data-ladder-sort-dir=" not in window:
            src = (
                src[:rating_idx]
                + 'data-ladder-sort="rating"\n'
                '            data-ladder-sort-dir={ladderSort === "rating" ? ladderSortDir : undefined}'
                + src[rating_idx + len('data-ladder-sort="rating"') :]
            )
    return src


def detect_setter(src: str) -> str:
    if re.search(r"const \[ladderRows,\s*setLadderRows\]", src) or "setLadderRows(" in src:
        return "setLadderRows"
    if re.search(r"const \[ladder,\s*setLadder\]", src):
        return "setLadder"
    return "setLadderRows"


def optimistic_effect(setter: str) -> str:
    return f"""
  // {MARK_OPTIMISTIC}: re-sort whole table immediately on metric/dir change
  useEffect(() => {{
    {setter}((prev) => {{
      if (!Array.isArray(prev) || prev.length === 0) return prev;
      const pts = (r: {{ points?: number }} | Record<string, unknown>) =>
        Number((r as {{ points?: number }}).points) || 0;
      const dir = ladderSortDir === "asc" ? 1 : -1;
      const sorted = prev.slice().sort((a, b) => {{
        if (ladderSort === "points") {{
          const dp = dir * (pts(a) - pts(b));
          if (dp !== 0) return dp;
          return String(a.name || "").localeCompare(String(b.name || ""));
        }}
        const dr = dir * ((Number(a.rating) || 0) - (Number(b.rating) || 0));
        if (dr !== 0) return dr;
        return String(a.name || "").localeCompare(String(b.name || ""));
      }});
      return sorted.map((r, i) => ({{
        ...r,
        rank: i + 1,
        rankDelta: null,
        ratingDelta: null,
      }}));
    }});
  }}, [ladderSort, ladderSortDir]);
"""


def replace_or_inject_optimistic(src: str) -> str:
    if MARK_OPTIMISTIC in src:
        return src
    setter = detect_setter(src)
    new_block = optimistic_effect(setter)

    # Replace legacy optimistic effects (ZQ-209 / ZQ-207)
    for legacy in (MARK_OPTIMISTIC_LEGACY_209, MARK_OPTIMISTIC_LEGACY_207):
        if legacy not in src:
            continue
        # From legacy mark comment through end of that useEffect
        start = src.find(f"// {legacy}")
        if start < 0:
            start = src.find(legacy)
            # walk back to comment start
            line_start = src.rfind("\n", 0, start) + 1
            start = line_start
        # find "}, [ladderSort]);" after start
        end_m = re.search(r"\}, \[ladderSort\]\);", src[start:])
        if not end_m:
            raise SystemExit(
                f"inject-fix-sort-direction-ui: cannot find end of {legacy} effect"
            )
        end = start + end_m.end()
        return src[:start] + new_block.lstrip("\n") + src[end:]

    # No legacy — insert after one-shot refresh effect if present
    for anchor in (
        "ZQ-209 one-shot-ssr-defer",
        "ZQ-207 one-shot-ssr-defer",
        "ZQ-210 one-shot",  # unlikely
    ):
        idx = src.find(anchor)
        if idx < 0:
            continue
        end = src.find("}, [format, cityId, cityReady, ladderSort", idx)
        if end < 0:
            continue
        end = src.find(";", end) + 1
        return src[:end] + new_block + src[end:]

    # Last resort: after ladderSortDir state
    m = re.search(
        r"const \[ladderSortDir, setLadderSortDir\] = useState(?:<[^>]+>)?\(\"desc\"\);\n",
        src,
    )
    if m:
        return src[: m.end()] + new_block + src[m.end() :]
    raise SystemExit("inject-fix-sort-direction-ui: cannot place optimistic effect")


def patch_effect_deps(src: str) -> str:
    """Ensure refreshLadder effect deps include ladderSortDir."""
    # Common dep lists
    replacements = [
        (
            "[format, cityId, cityReady, ladderSort, directoryCount]",
            "[format, cityId, cityReady, ladderSort, ladderSortDir, directoryCount]",
        ),
        (
            "[format, cityId, cityReady, ladderSort]",
            "[format, cityId, cityReady, ladderSort, ladderSortDir]",
        ),
    ]
    for old, new in replacements:
        if new in src:
            continue
        if old in src:
            src = src.replace(old, new)
    return src


def main() -> int:
    if len(sys.argv) != 2:
        print(f"usage: {sys.argv[0]} <friends-view.tsx>", file=sys.stderr)
        return 2
    path = Path(sys.argv[1])
    src = path.read_text(encoding="utf-8")
    if MARK in src and MARK_OPTIMISTIC in src and "ladderSortDir" in src:
        print(f"OK already applied: {path}")
        return 0

    src = ensure_dir_state(src)
    src = patch_fetch_order(src)
    src = patch_points_header(src)
    src = patch_rating_header(src)
    src = replace_or_inject_optimistic(src)
    src = patch_effect_deps(src)

    # Sanity markers
    if "ladderSortDir" not in src:
        raise SystemExit("inject-fix-sort-direction-ui: ladderSortDir missing after inject")
    if "order: ladderSortDir" not in src:
        raise SystemExit("inject-fix-sort-direction-ui: order param missing")
    if MARK_OPTIMISTIC not in src:
        raise SystemExit("inject-fix-sort-direction-ui: optimistic mark missing")
    if 'data-ladder-sort="points"' not in src or 'data-ladder-sort="rating"' not in src:
        raise SystemExit("inject-fix-sort-direction-ui: column headers missing")

    path.write_text(src, encoding="utf-8")
    print(f"OK {MARK} UI applied: {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
