#!/usr/bin/env python3
"""
ZQ-209 · Fix ladder 「积分」 column header sort (also restores 「评分」).

Root cause (live 2026-12-15, chunk 337-76c49e6b8c9eeb49.js):
  ZQ-206 forever-defer is back — every ladderSort change (积分↔评分) waits
  setTimeout(2500) when SSR seeded. Header flips immediately; rows lag ~2.5–3s.
  Feels like 「积分列头没有反应」 when switching back from 评分.
  ZQ-207 (BUILD qoO2Aq7…) one-shot + optimistic was regressed on live.

Live effect shape (minified) — refreshCityMatches inside seeded branch:
  if (cityReady) {
    if (Array.isArray(initialLadderRows) && length > 0) {
      const t = setTimeout(() => refreshLadder(), 2500);
      return (refreshCityMatches(), () => clearTimeout(t));
    }
    refreshLadder(); refreshCityMatches();
  }

Fix:
  1) One-shot SSR defer (first paint only); 积分/评分/city/format → immediate refreshLadder
  2) Optimistic client re-sort via setLadderRows (live) or setLadder
  3) Match kit forever-defer, early-return plain, and live nested-if shapes

Idempotent. Does not touch API cache, moments tab, rating provisional, or points formula.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

MARK = "ZQ-209 points-column-sort"
MARK_DEFER_OLD = "ZQ-206 defer-ssr-refetch"
MARK_ONESHOT = "ZQ-209 one-shot-ssr-defer"
MARK_ONESHOT_LEGACY = "ZQ-207 one-shot-ssr-defer"
MARK_OPTIMISTIC = "ZQ-209 optimistic-column-sort"
MARK_OPTIMISTIC_LEGACY = "ZQ-207 optimistic-column-sort"

REF_SNIPPET = f"""  // {MARK}: track whether the SSR-seed defer already ran (one-shot only)
  const ladderSsrDeferDoneRef = useRef(false);
"""


def oneshot_effect(deps: str, with_city_matches: bool) -> str:
    cm_seeded = "      void refreshCityMatches();\n" if with_city_matches else ""
    cm_else = "    void refreshCityMatches();\n" if with_city_matches else ""
    return f"""  useEffect(() => {{
    if (!cityReady) return;
    // {MARK_ONESHOT}: defer ONLY the first paint when SSR seeded.
    // 积分/评分 column sort / city / format must refreshLadder immediately.
    const seeded =
      Array.isArray(initialLadderRows) && initialLadderRows.length > 0;
    const firstPaint = !ladderSsrDeferDoneRef.current;
    if (seeded && firstPaint) {{
      ladderSsrDeferDoneRef.current = true;
      const t = window.setTimeout(() => {{
        void refreshLadder();
      }}, 2500);
{cm_seeded}      return () => window.clearTimeout(t);
    }}
    ladderSsrDeferDoneRef.current = true;
    void refreshLadder();
{cm_else}  }}, [{deps}]);
"""


def optimistic_effect(setter: str) -> str:
    # Live: setLadderRows; older fixtures: setLadder. Points may be absent on LadderApiRow type.
    return f"""
  // {MARK_OPTIMISTIC}: re-sort whole table immediately on 积分/评分 header click
  // (API refresh still runs; rows already include both points + rating).
  useEffect(() => {{
    {setter}((prev) => {{
      if (!Array.isArray(prev) || prev.length === 0) return prev;
      const pts = (r: {{ points?: number }} | Record<string, unknown>) =>
        Number((r as {{ points?: number }}).points) || 0;
      const sorted = prev.slice().sort((a, b) => {{
        if (ladderSort === "points") {{
          const dp = pts(b) - pts(a);
          if (dp !== 0) return dp;
          return String(a.name || "").localeCompare(String(b.name || ""));
        }}
        const dr = (Number(b.rating) || 0) - (Number(a.rating) || 0);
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
  }}, [ladderSort]);
"""


def ensure_useref_import(src: str) -> str:
    m = re.search(r'import\s*\{([^}]+)\}\s*from\s*["\']react["\']', src)
    if not m:
        raise SystemExit("inject-fix-points-column-sort: react import not found")
    if "useRef" in m.group(1):
        return src
    return src[: m.end(1)] + ", useRef" + src[m.end(1) :]


def inject_ref(src: str) -> str:
    if "const ladderSsrDeferDoneRef = useRef" in src:
        return src
    m = re.search(
        r"const \[ladderSort, setLadderSort\] = useState(?:<[^>]+>)?\(\"points\"\);\n",
        src,
    )
    if m:
        return src[: m.end()] + REF_SNIPPET + src[m.end() :]
    m = re.search(
        r'const \[format, setFormat\] = useState(?:<[^>]+>)?\("singles"\);\n',
        src,
    )
    if not m:
        raise SystemExit(
            "inject-fix-points-column-sort: format/ladderSort state not found"
        )
    return src[: m.end()] + REF_SNIPPET + src[m.end() :]


def detect_setter(src: str) -> str:
    if re.search(r"const \[ladderRows,\s*setLadderRows\]", src) or "setLadderRows(" in src:
        return "setLadderRows"
    if re.search(r"const \[ladder,\s*setLadder\]", src):
        return "setLadder"
    # Live production tree uses setLadderRows (ZQ-207 live hand-patch note).
    return "setLadderRows"


def normalize_legacy_marks(src: str) -> str:
    """Treat ZQ-207 marks as already-applied for idempotency upgrades."""
    return src


def replace_defer_effect(src: str) -> tuple[str, bool]:
    """Replace forever-defer / plain / live nested effect with one-shot.
    Returns (new_src, had_city_matches).
    """
    if MARK_ONESHOT in src or (
        MARK_ONESHOT_LEGACY in src and "ladderSsrDeferDoneRef" in src and "firstPaint" in src
    ):
        # Already one-shot — keep body; may still need optimistic inject.
        return src, "void refreshCityMatches()" in src

    # Pattern LIVE: if (cityReady) { if (seeded rows) { timeout; return cityMatches, cleanup } both }
    # Also accept early-return style with cityMatches inside seeded before return cleanup.
    pat_live_nested = re.compile(
        r"useEffect\(\(\)\s*=>\s*\{\s*"
        r"if\s*\(cityReady\)\s*\{\s*"
        r"if\s*\(\s*Array\.isArray\(initialLadderRows\)\s*&&\s*initialLadderRows\.length\s*>\s*0\s*\)\s*\{\s*"
        r"const t\s*=\s*window\.setTimeout\(\(\)\s*=>\s*\{\s*"
        r"void\s+refreshLadder\(\);\s*"
        r"\}\s*,\s*2500\);\s*"
        r"(?:void\s+refreshCityMatches\(\);\s*)?"
        r"return\s*(?:\(\s*void\s+refreshCityMatches\(\)\s*,\s*)?\(\)\s*=>\s*window\.clearTimeout\(t\)\s*\)?\s*;\s*"
        r"\}\s*"
        r"void\s+refreshLadder\(\);\s*"
        r"(?:void\s+refreshCityMatches\(\);\s*)?"
        r"\}\s*"
        r"\}\s*,\s*\["
        r"([^\]]+)"
        r"\]\s*\);",
        re.MULTILINE,
    )
    m = pat_live_nested.search(src)
    if m:
        deps = m.group(1).strip()
        return (
            src[: m.start()] + oneshot_effect(deps, with_city_matches=True) + src[m.end() :],
            True,
        )

    # Pattern LIVE-B: early return + seeded with cityMatches before cleanup return
    pat_live_early = re.compile(
        r"useEffect\(\(\)\s*=>\s*\{\s*"
        r"if\s*\(!cityReady\)\s*return;\s*"
        r"(?://[^\n]*\n\s*)?"
        r"const seeded\s*=\s*"
        r"Array\.isArray\(initialLadderRows\)\s*&&\s*initialLadderRows\.length\s*>\s*0;\s*"
        r"if\s*\(seeded\)\s*\{\s*"
        r"const t\s*=\s*window\.setTimeout\(\(\)\s*=>\s*\{\s*"
        r"void\s+refreshLadder\(\);\s*"
        r"\}\s*,\s*2500\);\s*"
        r"void\s+refreshCityMatches\(\);\s*"
        r"return\s*\(\)\s*=>\s*window\.clearTimeout\(t\);\s*"
        r"\}\s*"
        r"void\s+refreshLadder\(\);\s*"
        r"void\s+refreshCityMatches\(\);\s*"
        r"\}\s*,\s*\["
        r"([^\]]+)"
        r"\]\s*\);",
        re.MULTILINE,
    )
    m = pat_live_early.search(src)
    if m:
        deps = m.group(1).strip()
        return (
            src[: m.start()] + oneshot_effect(deps, with_city_matches=True) + src[m.end() :],
            True,
        )

    # Pattern A: ZQ-206 forever-defer (optional cityMatches before comment / after early return)
    pat_defer = re.compile(
        r"useEffect\(\(\)\s*=>\s*\{\s*"
        r"if\s*\(!cityReady\)\s*return;\s*"
        r"(?:void\s+refreshCityMatches\(\);\s*)?"
        r"(?://[^\n]*\n\s*)?"
        r"const seeded\s*=\s*"
        r"Array\.isArray\(initialLadderRows\)\s*&&\s*initialLadderRows\.length\s*>\s*0;\s*"
        r"if\s*\(seeded\)\s*\{\s*"
        r"const t\s*=\s*window\.setTimeout\(\(\)\s*=>\s*\{\s*"
        r"void\s+refreshLadder\(\);\s*"
        r"\}\s*,\s*2500\);\s*"
        r"return\s*\(\)\s*=>\s*window\.clearTimeout\(t\);\s*"
        r"\}\s*"
        r"void\s+refreshLadder\(\);\s*"
        r"\}\s*,\s*\["
        r"([^\]]+)"
        r"\]\s*\);",
        re.MULTILINE,
    )
    m = pat_defer.search(src)
    if m:
        deps = m.group(1).strip()
        had_cm = "void refreshCityMatches()" in m.group(0)
        return (
            src[: m.start()] + oneshot_effect(deps, with_city_matches=had_cm) + src[m.end() :],
            had_cm,
        )

    # Pattern B: plain effect
    pat_plain = re.compile(
        r"useEffect\(\(\)\s*=>\s*\{\s*"
        r"if\s*\(!cityReady\)\s*return;\s*"
        r"(?:void\s+refreshCityMatches\(\);\s*)?"
        r"void\s+refreshLadder\(\);\s*"
        r"(?:void\s+refreshCityMatches\(\);\s*)?"
        r"\}\s*,\s*\["
        r"([^\]]+)"
        r"\]\s*\);",
        re.MULTILINE,
    )
    m = pat_plain.search(src)
    if m:
        deps = m.group(1).strip()
        had_cm = "void refreshCityMatches()" in m.group(0)
        return (
            src[: m.start()] + oneshot_effect(deps, with_city_matches=had_cm) + src[m.end() :],
            had_cm,
        )

    raise SystemExit(
        "inject-fix-points-column-sort: refreshLadder cityReady effect not found"
    )


def inject_optimistic(src: str, setter: str) -> str:
    if MARK_OPTIMISTIC in src:
        return src
    # Upgrade legacy ZQ-207 optimistic that used wrong setter
    if MARK_OPTIMISTIC_LEGACY in src:
        # Replace legacy block if setter mismatch
        if f"{setter}((prev)" in src or f"{setter}((prev) =>" in src:
            # Just retag
            return src.replace(MARK_OPTIMISTIC_LEGACY, MARK_OPTIMISTIC)
        # Remove old optimistic effect and re-inject
        src = re.sub(
            r"\n\s*// ZQ-207 optimistic-column-sort:[\s\S]*?\}, \[ladderSort\]\);\n",
            "\n",
            src,
            count=1,
        )

    anchor = MARK_ONESHOT if MARK_ONESHOT in src else MARK_ONESHOT_LEGACY
    idx = src.find(anchor)
    if idx < 0:
        raise SystemExit(
            "inject-fix-points-column-sort: one-shot mark missing before optimistic"
        )
    end = src.find("}, [format, cityId, cityReady, ladderSort]);", idx)
    if end < 0:
        end = src.find(
            "}, [format, cityId, cityReady, ladderSort, directoryCount]);", idx
        )
    if end < 0:
        # any deps ending the one-shot effect
        m = re.search(
            r"\}, \[format, cityId, cityReady[^\]]*\]\);",
            src[idx : idx + 1200],
        )
        if not m:
            raise SystemExit(
                "inject-fix-points-column-sort: cannot find end of one-shot effect"
            )
        end = idx + m.end()
    else:
        end = src.find(";", end) + 1
    return src[:end] + optimistic_effect(setter) + src[end:]


def ensure_ladder_sort_state(src: str) -> None:
    if "const [ladderSort, setLadderSort]" not in src:
        raise SystemExit(
            "inject-fix-points-column-sort: ladderSort state missing — apply zq-points-ranking UI inject first"
        )


def ensure_sort_headers(src: str) -> None:
    if 'data-ladder-sort="points"' not in src:
        raise SystemExit(
            "inject-fix-points-column-sort: points column header missing — apply points UI inject first"
        )
    if 'data-ladder-sort="rating"' not in src:
        raise SystemExit(
            "inject-fix-points-column-sort: rating column header missing — apply points UI inject first"
        )
    if "metric: ladderSort" not in src and "metric:ladderSort" not in src:
        print(
            "WARN: refreshLadder does not pass metric: ladderSort — check points UI inject",
            file=sys.stderr,
        )


def ensure_oneshot_mark_present(src: str) -> str:
    """If only legacy ZQ-207 one-shot remains, add ZQ-209 mark alongside."""
    if MARK_ONESHOT in src:
        return src
    if MARK_ONESHOT_LEGACY in src:
        return src.replace(
            MARK_ONESHOT_LEGACY,
            f"{MARK_ONESHOT_LEGACY} / {MARK_ONESHOT}",
            1,
        )
    return src


def patch(path: Path) -> None:
    src = path.read_text(encoding="utf-8")
    ensure_ladder_sort_state(src)
    ensure_sort_headers(src)

    already = (
        MARK_OPTIMISTIC in src
        and (MARK_ONESHOT in src or MARK_ONESHOT_LEGACY in src)
        and "ladderSsrDeferDoneRef" in src
        and "firstPaint" in src
    )
    if already:
        setter = detect_setter(src)
        if f"{setter}((prev)" in src or f"{setter}((prev) =>" in src:
            print(f"OK already: {path}")
            return

    src = ensure_useref_import(src)
    src = inject_ref(src)
    src, _ = replace_defer_effect(src)
    src = ensure_oneshot_mark_present(src)
    setter = detect_setter(src)
    src = inject_optimistic(src, setter)

    if MARK_ONESHOT not in src and MARK_ONESHOT_LEGACY not in src:
        raise SystemExit("inject-fix-points-column-sort: one-shot mark missing after patch")
    if MARK_OPTIMISTIC not in src:
        raise SystemExit(
            "inject-fix-points-column-sort: optimistic mark missing after patch"
        )
    if "ladderSsrDeferDoneRef" not in src:
        raise SystemExit("inject-fix-points-column-sort: ref missing after patch")
    if "ladderSort === \"points\"" not in src and "ladderSort === 'points'" not in src:
        raise SystemExit("inject-fix-points-column-sort: points sort branch missing")

    path.write_text(src, encoding="utf-8")
    print(f"OK {MARK} applied to {path} (setter={setter})")


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit(
            "usage: inject-fix-points-column-sort.py <friends-view.tsx|/opt/tennis-ai>"
        )
    target = Path(sys.argv[1])
    if target.is_dir():
        target = target / "components" / "friends-view.tsx"
    if not target.is_file():
        raise SystemExit(f"friends-view not found: {target}")
    patch(target)


if __name__ == "__main__":
    main()
