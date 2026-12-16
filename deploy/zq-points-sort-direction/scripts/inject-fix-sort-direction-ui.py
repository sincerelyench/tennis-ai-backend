#!/usr/bin/env python3
"""
ZQ-210 · Ladder column headers toggle asc/desc for 积分 and 评分.

v2 (BUILD tuOG1M5…): paint-race — useEffect optimistic → header before rows;
fixed with sync onClick + useLayoutEffect.

v3 (BUILD 333Q4… / tip 7463277 still broken for logged-in): display useMemo
(`ladder` / aS) self-injects projected self then **hard-sorts by rating**, wiping
积分 order. Also `!ladderFromApi → clientLadder` shows rating order under 积分头.

Fix (friends-view.tsx):
  1) ladderSortDir state ("asc"|"desc", default desc)
  2) Same-column click toggles dir; cross-column → metric + desc
  3) Header ↑/↓; aria-sort; order=ladderSortDir on fetch
  4) sortLadderRowsByMetric helper + **sync reorder inside onClick**
  5) **useLayoutEffect** optimistic (before paint)
  6) Tie-break: secondary rating, then name
  7) **display useMemo applyLadderDir** — self-inject / !api fallback respect dir

Idempotent / upgrade-safe. Does not change points formula, moments, provisional.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

MARK = "ZQ-210 sort-direction"
MARK_DIR = "ZQ-210 ladderSortDir"
MARK_HELPER = "ZQ-210 sortLadderRowsByMetric"
MARK_OPTIMISTIC = "ZQ-210 optimistic-sort-direction"
MARK_OPTIMISTIC_LEGACY_209 = "ZQ-209 optimistic-column-sort"
MARK_OPTIMISTIC_LEGACY_207 = "ZQ-207 optimistic-column-sort"
MARK_SYNC = "ZQ-210 sync-onclick-sort"
MARK_DISPLAY = "ZQ-210 display-sort-respect-dir"

DIR_STATE = f"""  // {MARK_DIR}: asc|desc toggle on column header click (default desc)
  const [ladderSortDir, setLadderSortDir] = useState<"asc" | "desc">("desc");
"""

HELPER = f"""
  // {MARK_HELPER}: pure sort used by onClick (sync) + layout effect
  function sortLadderRowsByMetric<T extends {{ name?: string; points?: number; rating?: number }}>(
    rows: T[],
    metric: "points" | "rating",
    dir: "asc" | "desc",
  ): T[] {{
    if (!Array.isArray(rows) || rows.length === 0) return rows;
    const dirMul = dir === "asc" ? 1 : -1;
    const pts = (r: T) => Number(r.points) || 0;
    const rat = (r: T) => Number(r.rating) || 0;
    return rows
      .slice()
      .sort((a, b) => {{
        if (metric === "points") {{
          const dp = dirMul * (pts(a) - pts(b));
          if (dp !== 0) return dp;
          const dr = dirMul * (rat(a) - rat(b));
          if (dr !== 0) return dr;
          return String(a.name || "").localeCompare(String(b.name || ""));
        }}
        const dr = dirMul * (rat(a) - rat(b));
        if (dr !== 0) return dr;
        const dp = dirMul * (pts(a) - pts(b));
        if (dp !== 0) return dp;
        return String(a.name || "").localeCompare(String(b.name || ""));
      }})
      .map((r, i) => ({{
        ...r,
        rank: i + 1,
        rankDelta: null,
        ratingDelta: null,
      }}));
  }}
"""


def ensure_useref_import(src: str) -> str:
    m = re.search(r'import\s*\{([^}]+)\}\s*from\s*["\']react["\']', src)
    if not m:
        raise SystemExit("inject-fix-sort-direction-ui: react import not found")
    names = m.group(1)
    add = []
    if "useRef" not in names:
        add.append("useRef")
    if "useLayoutEffect" not in names:
        add.append("useLayoutEffect")
    if not add:
        return src
    return src[: m.end(1)] + ", " + ", ".join(add) + src[m.end(1) :]


def ensure_dir_state(src: str) -> str:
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


def ensure_helper(src: str) -> str:
    if MARK_HELPER in src and "function sortLadderRowsByMetric" in src:
        return src
    # Remove older helper if partial
    src = re.sub(
        r"\n  // ZQ-210 sortLadderRowsByMetric:.*?\n  function sortLadderRowsByMetric[\s\S]*?\n  \}\n",
        "\n",
        src,
        count=1,
    )
    m = re.search(
        r"const \[ladderSortDir, setLadderSortDir\] = useState(?:<[^>]+>)?\(\"desc\"\);\n",
        src,
    )
    if not m:
        raise SystemExit("inject-fix-sort-direction-ui: ladderSortDir missing before helper")
    return src[: m.end()] + HELPER + src[m.end() :]


def detect_setter(src: str) -> str:
    if re.search(r"const \[ladderRows,\s*setLadderRows\]", src) or "setLadderRows(" in src:
        return "setLadderRows"
    if re.search(r"const \[ladder,\s*setLadder\]", src):
        return "setLadder"
    return "setLadderRows"


def patch_fetch_order(src: str) -> str:
    if re.search(r"order:\s*ladderSortDir", src):
        return src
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


def points_onclick(setter: str) -> str:
    return (
        "onClick={() => {\n"
        f"              // {MARK_SYNC}: compute next dir, sync-reorder before paint\n"
        '              const nextDir =\n'
        '                ladderSort === "points"\n'
        '                  ? ladderSortDir === "desc"\n'
        '                    ? "asc"\n'
        '                    : "desc"\n'
        '                  : "desc";\n'
        '              if (ladderSort !== "points") setLadderSort("points");\n'
        "              setLadderSortDir(nextDir);\n"
        f"              {setter}((prev) =>\n"
        '                sortLadderRowsByMetric(prev as never[], "points", nextDir) as typeof prev,\n'
        "              );\n"
        "            }}"
    )


def rating_onclick(setter: str) -> str:
    return (
        "onClick={() => {\n"
        f"              // {MARK_SYNC}: compute next dir, sync-reorder before paint\n"
        '              const nextDir =\n'
        '                ladderSort === "rating"\n'
        '                  ? ladderSortDir === "desc"\n'
        '                    ? "asc"\n'
        '                    : "desc"\n'
        '                  : "desc";\n'
        '              if (ladderSort !== "rating") setLadderSort("rating");\n'
        "              setLadderSortDir(nextDir);\n"
        f"              {setter}((prev) =>\n"
        '                sortLadderRowsByMetric(prev as never[], "rating", nextDir) as typeof prev,\n'
        "              );\n"
        "            }}"
    )


def patch_points_header(src: str, setter: str) -> str:
    # Replace any existing points onClick (simple or prior ZQ-210) unless already sync
    if MARK_SYNC in src and 'sortLadderRowsByMetric(prev as never[], "points"' in src:
        # attrs only
        src = re.sub(
            r'aria-sort=\{ladderSort === "points" \? "descending" : "none"\}',
            'aria-sort={ladderSort === "points" ? (ladderSortDir === "asc" ? "ascending" : "descending") : "none"}',
            src,
            count=1,
        )
        src = re.sub(
            r'(\{t\("friends\.metricPoints"\)\})\{ladderSort === "points" \? " ↓" : ""\}',
            r'\1{ladderSort === "points" ? (ladderSortDir === "asc" ? " ↑" : " ↓") : ""}',
            src,
            count=1,
        )
        if re.search(r'data-ladder-sort="points"\s*\n\s*data-ladder-sort-dir=', src) is None:
            src = src.replace(
                'data-ladder-sort="points"',
                'data-ladder-sort="points"\n'
                '            data-ladder-sort-dir={ladderSort === "points" ? ladderSortDir : undefined}',
                1,
            )
        return src

    pat = re.compile(
        r'(data-ladder-sort="points"\s*'
        r"(?:data-ladder-sort-dir=\{[^}]+\}\s*)?"
        r"(?:data-ladder-sort-active=\{[^}]+\}\s*)?"
        r")onClick=\{[\s\S]*?\}"
        r"(?=\s*\n\s*className=)",
        re.MULTILINE,
    )
    m = pat.search(src)
    if not m:
        # try without className lookahead — button may use different attribute order
        pat2 = re.compile(
            r'(data-ladder-sort="points"[^\n]*\n(?:\s*[^\n]+\n)*?\s*)onClick=\{[\s\S]*?\}(?=\s*\n\s*className=)',
            re.MULTILINE,
        )
        m = pat2.search(src)
    if not m:
        raise SystemExit(
            "inject-fix-sort-direction-ui: points header onClick not found"
        )
    src = src[: m.start()] + m.group(1) + points_onclick(setter) + src[m.end() :]

    src = re.sub(
        r'aria-sort=\{ladderSort === "points" \? "descending" : "none"\}',
        'aria-sort={ladderSort === "points" ? (ladderSortDir === "asc" ? "ascending" : "descending") : "none"}',
        src,
        count=1,
    )
    src = re.sub(
        r'aria-sort=\{ladderSort === "points" \? \(ladderSortDir === "asc" \? "ascending" : "descending"\) : "none"\}',
        'aria-sort={ladderSort === "points" ? (ladderSortDir === "asc" ? "ascending" : "descending") : "none"}',
        src,
        count=1,
    )
    # arrow — handle both old and already-patched
    src = re.sub(
        r'(\{t\("friends\.metricPoints"\)\})\{ladderSort === "points" \? " ↓" : ""\}',
        r'\1{ladderSort === "points" ? (ladderSortDir === "asc" ? " ↑" : " ↓") : ""}',
        src,
        count=1,
    )
    # dir attr
    if re.search(
        r'data-ladder-sort="points"\s*\n\s*data-ladder-sort-dir=', src
    ) is None:
        src = src.replace(
            'data-ladder-sort="points"',
            'data-ladder-sort="points"\n'
            '            data-ladder-sort-dir={ladderSort === "points" ? ladderSortDir : undefined}',
            1,
        )
    return src


def patch_rating_header(src: str, setter: str) -> str:
    if MARK_SYNC in src and 'sortLadderRowsByMetric(prev as never[], "rating"' in src:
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

    pat = re.compile(
        r'(data-ladder-sort="rating"\s*'
        r"(?:data-ladder-sort-dir=\{[^}]+\}\s*)?"
        r"(?:data-ladder-sort-active=\{[^}]+\}\s*)?"
        r")onClick=\{[\s\S]*?\}"
        r"(?=\s*\n\s*className=)",
        re.MULTILINE,
    )
    m = pat.search(src)
    if not m:
        raise SystemExit(
            "inject-fix-sort-direction-ui: rating header onClick not found"
        )
    src = src[: m.start()] + m.group(1) + rating_onclick(setter) + src[m.end() :]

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


def optimistic_effect(setter: str) -> str:
    return f"""
  // {MARK_OPTIMISTIC}: layout effect — reorder before paint when metric/dir change
  useLayoutEffect(() => {{
    {setter}((prev) => sortLadderRowsByMetric(prev as never[], ladderSort, ladderSortDir) as typeof prev);
  }}, [ladderSort, ladderSortDir]);
"""


def replace_or_inject_optimistic(src: str, setter: str) -> str:
    new_block = optimistic_effect(setter)

    # Already correct layout-effect form — leave whitespace alone (idempotent)
    if (
        MARK_OPTIMISTIC in src
        and "useLayoutEffect" in src
        and "sortLadderRowsByMetric(prev" in src
        and "}, [ladderSort, ladderSortDir]);" in src
    ):
        # Still rewrite if stuck on useEffect for this mark
        opt_idx = src.find(MARK_OPTIMISTIC)
        window = src[opt_idx : opt_idx + 280]
        if "useLayoutEffect" in window and "useEffect" not in window.split("useLayoutEffect")[0][-40:]:
            return src

    # Replace any existing optimistic block (210 useEffect/layout, 209, 207)
    for legacy in (
        MARK_OPTIMISTIC,
        MARK_OPTIMISTIC_LEGACY_209,
        MARK_OPTIMISTIC_LEGACY_207,
    ):
        if legacy not in src:
            continue
        # Find start of comment line containing mark
        idx = src.find(legacy)
        start = src.rfind("\n", 0, idx) + 1
        # End: }, [ladderSort, ladderSortDir]); or }, [ladderSort]);
        end_m = re.search(
            r"\}, \[ladderSort(?:, ladderSortDir)?\]\);",
            src[start:],
        )
        if not end_m:
            raise SystemExit(
                f"inject-fix-sort-direction-ui: cannot find end of {legacy} effect"
            )
        end = start + end_m.end()
        return src[:start] + new_block.lstrip("\n") + src[end:]

    # Insert after one-shot refresh effect
    for anchor in (
        "ZQ-209 one-shot-ssr-defer",
        "ZQ-207 one-shot-ssr-defer",
    ):
        idx = src.find(anchor)
        if idx < 0:
            continue
        end = src.find("}, [format, cityId, cityReady, ladderSort", idx)
        if end < 0:
            continue
        end = src.find(";", end) + 1
        return src[:end] + new_block + src[end:]

    m = re.search(
        r"const \[ladderSortDir, setLadderSortDir\] = useState(?:<[^>]+>)?\(\"desc\"\);\n",
        src,
    )
    if m:
        # after helper if present
        helper_end = src.find("function sortLadderRowsByMetric")
        if helper_end >= 0:
            # find closing of helper function at brace depth
            brace = src.find("{", helper_end)
            depth = 0
            i = brace
            while i < len(src):
                if src[i] == "{":
                    depth += 1
                elif src[i] == "}":
                    depth -= 1
                    if depth == 0:
                        i += 1
                        break
                i += 1
            return src[:i] + "\n" + new_block + src[i:]
        return src[: m.end()] + new_block + src[m.end() :]
    raise SystemExit("inject-fix-sort-direction-ui: cannot place optimistic effect")


def patch_effect_deps(src: str) -> str:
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


def _find_display_ladder_usememo(src: str) -> tuple[int, int] | None:
    """Locate the display-ladder useMemo that self-injects projected self.

    Returns [start, end) of the whole `const <name> = useMemo(() => { ... }, [...]);`
    or None.
    """
    # Prefer the projected:true self-inject block (live + historic friends-view)
    anchors = [
        "projected: true",
        "projected:true",
        "lastOpponentName: \"\"",
        'lastOpponentName:""',
    ]
    hit = -1
    for a in anchors:
        i = src.find(a)
        if i >= 0 and (hit < 0 or i < hit):
            # keep first occurrence that looks like ladder merge
            # verify nearby rating sort or ladderRows spread
            window = src[max(0, i - 400) : i + 200]
            if "ladderRows" in window or "...ladderRows" in window or "rank: 0" in window:
                hit = i
                break
    if hit < 0:
        # Fallback: hard-coded rating sort after merge
        m = re.search(
            r"\.sort\(\(a,\s*b\)\s*=>\s*b\.rating\s*-\s*a\.rating\s*\|\|",
            src,
        )
        if not m:
            return None
        hit = m.start()

    # Walk back to `const … = useMemo(`
    start = src.rfind("useMemo", 0, hit)
    if start < 0:
        return None
    # include `const name = `
    line_start = src.rfind("\n", 0, start) + 1
    if "useMemo" not in src[line_start : start + 20]:
        # might be `const ladder = useMemo(`
        pass
    # Find matching `}, [deps]);`
    # Start from the `(` after useMemo
    paren = src.find("(", start)
    if paren < 0:
        return None
    # Find arrow body `{`
    brace = src.find("{", paren)
    if brace < 0:
        return None
    depth = 0
    i = brace
    while i < len(src):
        c = src[i]
        if c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                # expect `, [deps]);`
                rest = src[i + 1 : i + 400]
                m = re.match(r"\s*,\s*\[[^\]]*\]\s*\)\s*;", rest)
                if m:
                    return (line_start, i + 1 + m.end())
                return None
        i += 1
    return None


def patch_display_ladder_sort(src: str, *, require: bool = False) -> str:
    """Make display list (aS / `ladder`) always respect ladderSort + ladderSortDir.

    Live bug (BUILD 333Q4… / tip 7463277): when logged-in self is missing from API
    rows, the useMemo self-injects a projected row then **hard-sorts by rating**,
    wiping 积分 order. Also `if (!ladderFromApi) return clientLadder` falls back to
    the local rating ladder under a points header.

    Minimal unit fixtures without the self-inject useMemo are skipped unless
    require=True (apply-on-server checks the mark separately).
    """
    span = _find_display_ladder_usememo(src)
    if span is None:
        if MARK_DISPLAY in src and "applyLadderDir" in src:
            return src
        if require:
            raise SystemExit(
                "inject-fix-sort-direction-ui: display ladder useMemo (self-inject) not found"
            )
        return src

    start, end = span
    block = src[start:end]

    # Idempotent: already fully patched
    if (
        MARK_DISPLAY in block
        and "applyLadderDir" in block
        and "b.rating - a.rating" not in block
        and "ladderSortDir" in block
    ):
        return src

    apply_helper = (
        f"    // {MARK_DISPLAY}: never force rating order over active 积分/评分 dir\n"
        "    const applyLadderDir = <T,>(rows: T[]): T[] =>\n"
        "      sortLadderRowsByMetric(rows as never[], ladderSort, ladderSortDir) as T[];\n"
    )

    m_open = re.search(r"useMemo\(\s*\(\)\s*=>\s*\{", block)
    if not m_open:
        raise SystemExit(
            "inject-fix-sort-direction-ui: cannot find useMemo(() => { in display ladder"
        )
    if MARK_DISPLAY not in block:
        insert_at = m_open.end()
        block = block[:insert_at] + "\n" + apply_helper + block[insert_at:]

    # Wrap every bare return of ladderRows/clientLadder (inline if-return OK)
    block = re.sub(
        r"return\s+(ladderRows|clientLadder)\s*;",
        r"return applyLadderDir(\1);",
        block,
    )
    # Idempotent / undo double-wrap from re-runs
    block = re.sub(
        r"return applyLadderDir\(applyLadderDir\((\w+)\)\)\s*;",
        r"return applyLadderDir(\1);",
        block,
    )

    pat_sort_return = re.compile(
        r"(\w+)\.sort\(\(a,\s*b\)\s*=>\s*b\.rating\s*-\s*a\.rating\s*\|\|\s*"
        r"a\.name\.localeCompare\(b\.name(?:,\s*\"zh\")?\)\);\s*"
        r"(?:\1\.forEach\([\s\S]*?\);\s*)?"
        r"return\s+\1\s*;",
        re.MULTILINE,
    )
    if pat_sort_return.search(block):
        block = pat_sort_return.sub(
            f"// {MARK_DISPLAY}\n" r"    return applyLadderDir(\1);",
            block,
            count=1,
        )
    elif "b.rating - a.rating" in block:
        raise SystemExit(
            "inject-fix-sort-direction-ui: found rating hard-sort but could not rewrite"
        )

    def _add_deps(m: re.Match[str]) -> str:
        deps = m.group(1)
        items = [x.strip() for x in deps.split(",") if x.strip()]
        for need in ("ladderSort", "ladderSortDir"):
            if need not in items:
                items.append(need)
        return "}, [" + ", ".join(items) + "]);"

    block2, n = re.subn(
        r"\},\s*\[([^\]]*)\]\s*\)\s*;\s*$",
        _add_deps,
        block,
        count=1,
    )
    if n != 1:
        raise SystemExit(
            "inject-fix-sort-direction-ui: could not patch display ladder useMemo deps"
        )
    block = block2

    if "applyLadderDir" not in block:
        raise SystemExit(
            "inject-fix-sort-direction-ui: display ladder sort rewrite incomplete"
        )
    if "b.rating - a.rating" in block:
        raise SystemExit(
            "inject-fix-sort-direction-ui: rating hard-sort still present after patch"
        )

    return src[:start] + block + src[end:]


def main() -> int:
    if len(sys.argv) != 2:
        print(f"usage: {sys.argv[0]} <friends-view.tsx>", file=sys.stderr)
        return 2
    path = Path(sys.argv[1])
    src = path.read_text(encoding="utf-8")

    setter = detect_setter(src)
    src = ensure_useref_import(src)
    src = ensure_dir_state(src)
    src = ensure_helper(src)
    src = patch_fetch_order(src)
    src = patch_points_header(src, setter)
    src = patch_rating_header(src, setter)
    src = replace_or_inject_optimistic(src, setter)
    src = patch_effect_deps(src)
    # require when live friends-view has self-inject; skip on minimal fixtures
    require_display = (
        "projected: true" in src
        or "projected:true" in src
        or bool(re.search(r"b\.rating\s*-\s*a\.rating", src))
    )
    src = patch_display_ladder_sort(src, require=require_display)

    # Force useLayoutEffect (upgrade from useEffect optimistic)
    src = re.sub(
        r"// ZQ-210 optimistic-sort-direction:.*\n\s*useEffect\(",
        f"// {MARK_OPTIMISTIC}: layout effect — reorder before paint when metric/dir change\n"
        "  useLayoutEffect(",
        src,
        count=1,
    )

    if "sortLadderRowsByMetric" not in src:
        raise SystemExit("inject-fix-sort-direction-ui: helper missing")
    if MARK_SYNC not in src:
        raise SystemExit("inject-fix-sort-direction-ui: sync onClick mark missing")
    if "useLayoutEffect" not in src:
        raise SystemExit("inject-fix-sort-direction-ui: useLayoutEffect missing")
    if "order: ladderSortDir" not in src:
        raise SystemExit("inject-fix-sort-direction-ui: order param missing")
    if require_display and MARK_DISPLAY not in src:
        raise SystemExit("inject-fix-sort-direction-ui: display-sort mark missing")
    if require_display:
        span = _find_display_ladder_usememo(src)
        if span and "b.rating - a.rating" in src[span[0] : span[1]]:
            raise SystemExit(
                "inject-fix-sort-direction-ui: display path still hard-sorts by rating"
            )

    path.write_text(src, encoding="utf-8")
    print(f"OK {MARK} UI applied (sync+layout+display): {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
