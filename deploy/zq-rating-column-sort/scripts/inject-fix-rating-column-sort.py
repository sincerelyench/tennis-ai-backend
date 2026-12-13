#!/usr/bin/env python3
"""
ZQ-207 · Fix ladder 「评分」 column header sort.

Root cause (live BUILD 7YPgRF9QyLlteOBPNXltU / ZQ-206):
  inject-defer-ssr-refetch wrapped the refreshLadder effect so that *every*
  dependency change (including ladderSort) waited 2.5s when SSR seeded.
  Clicking 「评分」 highlights the header immediately but the table only
  reorders after ~2.5–3s — feels broken.

Fix:
  1) One-shot SSR defer (first paint only); ladderSort / city / format refresh immediately.
  2) Optimistic client re-sort of already-loaded rows on ladderSort change
     (rows already carry both points + rating).

Idempotent. Does not touch API cache, moments tab, or rating provisional rules.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

MARK = "ZQ-207 rating-column-sort"
MARK_DEFER_OLD = "ZQ-206 defer-ssr-refetch"
MARK_ONESHOT = "ZQ-207 one-shot-ssr-defer"
MARK_OPTIMISTIC = "ZQ-207 optimistic-column-sort"

REF_SNIPPET = f"""  // {MARK}: track whether the SSR-seed defer already ran (one-shot only)
  const ladderSsrDeferDoneRef = useRef(false);
"""

ONESHOT_EFFECT = f"""  useEffect(() => {{
    if (!cityReady) return;
    // {MARK_ONESHOT}: defer ONLY the first paint when SSR seeded.
    // Column sort / city / format changes must refresh immediately (ZQ-207).
    const seeded =
      Array.isArray(initialLadderRows) && initialLadderRows.length > 0;
    const firstPaint = !ladderSsrDeferDoneRef.current;
    if (seeded && firstPaint) {{
      ladderSsrDeferDoneRef.current = true;
      const t = window.setTimeout(() => {{
        void refreshLadder();
      }}, 2500);
      return () => window.clearTimeout(t);
    }}
    ladderSsrDeferDoneRef.current = true;
    void refreshLadder();
  }}, [format, cityId, cityReady, ladderSort]);
"""

# Live may also call refreshCityMatches — keep it when present in the old effect.
ONESHOT_EFFECT_WITH_CITY_MATCHES = f"""  useEffect(() => {{
    if (!cityReady) return;
    void refreshCityMatches();
    // {MARK_ONESHOT}: defer ONLY the first paint when SSR seeded.
    // Column sort / city / format changes must refresh immediately (ZQ-207).
    const seeded =
      Array.isArray(initialLadderRows) && initialLadderRows.length > 0;
    const firstPaint = !ladderSsrDeferDoneRef.current;
    if (seeded && firstPaint) {{
      ladderSsrDeferDoneRef.current = true;
      const t = window.setTimeout(() => {{
        void refreshLadder();
      }}, 2500);
      return () => window.clearTimeout(t);
    }}
    ladderSsrDeferDoneRef.current = true;
    void refreshLadder();
  }}, [format, cityId, cityReady, ladderSort]);
"""

OPTIMISTIC_EFFECT = f"""
  // {MARK_OPTIMISTIC}: re-sort whole table immediately on column header click
  // (API refresh still runs; rows already include both points + rating).
  useEffect(() => {{
    setLadder((prev) => {{
      if (!Array.isArray(prev) || prev.length === 0) return prev;
      const sorted = prev.slice().sort((a, b) => {{
        if (ladderSort === "points") {{
          const dp = (Number(b.points) || 0) - (Number(a.points) || 0);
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
        raise SystemExit("inject-fix-rating-column-sort: react import not found")
    if "useRef" in m.group(1):
        return src
    return src[: m.end(1)] + ", useRef" + src[m.end(1) :]


def inject_ref(src: str) -> str:
    if "const ladderSsrDeferDoneRef = useRef" in src:
        return src
    # Prefer after ladderSort state (typed or untyped)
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
        raise SystemExit("inject-fix-rating-column-sort: format/ladderSort state not found")
    return src[: m.end()] + REF_SNIPPET + src[m.end() :]


def replace_defer_effect(src: str) -> tuple[str, bool]:
    """Replace ZQ-206 forever-defer or plain refresh effect with one-shot defer.
    Returns (new_src, had_city_matches).
    """
    if MARK_ONESHOT in src:
        return src, "void refreshCityMatches()" in src and MARK_ONESHOT in src

    # Pattern A: already has ZQ-206 defer body (seeded + setTimeout)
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
        r"\}\s*,\s*\[[^\]]*\]\s*\);",
        re.MULTILINE,
    )
    m = pat_defer.search(src)
    if m:
        had_cm = "void refreshCityMatches()" in m.group(0)
        repl = ONESHOT_EFFECT_WITH_CITY_MATCHES if had_cm else ONESHOT_EFFECT
        return src[: m.start()] + repl + src[m.end() :], had_cm

    # Pattern B: plain effect (maybe with refreshCityMatches)
    pat_plain = re.compile(
        r"useEffect\(\(\)\s*=>\s*\{\s*"
        r"if\s*\(!cityReady\)\s*return;\s*"
        r"(?:void\s+refreshCityMatches\(\);\s*)?"
        r"void\s+refreshLadder\(\);\s*"
        r"\}\s*,\s*\[[^\]]*\]\s*\);",
        re.MULTILINE,
    )
    m = pat_plain.search(src)
    if m:
        had_cm = "void refreshCityMatches()" in m.group(0)
        repl = ONESHOT_EFFECT_WITH_CITY_MATCHES if had_cm else ONESHOT_EFFECT
        return src[: m.start()] + repl + src[m.end() :], had_cm

    raise SystemExit(
        "inject-fix-rating-column-sort: refreshLadder cityReady effect not found"
    )


def inject_optimistic(src: str) -> str:
    if MARK_OPTIMISTIC in src:
        return src
    # Insert after the one-shot refresh effect
    anchor = MARK_ONESHOT
    idx = src.find(anchor)
    if idx < 0:
        raise SystemExit("inject-fix-rating-column-sort: one-shot mark missing before optimistic")
    # Find end of that useEffect
    end = src.find("}, [format, cityId, cityReady, ladderSort]);", idx)
    if end < 0:
        end = src.find("}, [format, cityId, cityReady, ladderSort, directoryCount]);", idx)
    if end < 0:
        raise SystemExit("inject-fix-rating-column-sort: cannot find end of one-shot effect")
    # advance to after the statement
    end = src.find(";", end) + 1
    return src[:end] + OPTIMISTIC_EFFECT + src[end:]


def ensure_ladder_sort_state(src: str) -> str:
    if 'const [ladderSort, setLadderSort]' in src:
        return src
    raise SystemExit(
        "inject-fix-rating-column-sort: ladderSort state missing — apply zq-points-ranking UI inject first"
    )


def ensure_sort_headers(src: str) -> str:
    if 'data-ladder-sort="rating"' not in src:
        raise SystemExit(
            "inject-fix-rating-column-sort: rating column header missing — apply points UI inject first"
        )
    if "metric: ladderSort" not in src and "metric:ladderSort" not in src:
        # soft warn via stderr but still try — optimistic sort may be enough for UX
        print(
            "WARN: refreshLadder does not pass metric: ladderSort — check points UI inject",
            file=sys.stderr,
        )
    return src


def patch(path: Path) -> None:
    src = path.read_text(encoding="utf-8")
    if MARK_OPTIMISTIC in src and MARK_ONESHOT in src and "ladderSsrDeferDoneRef" in src:
        print(f"OK already: {path}")
        return

    ensure_ladder_sort_state(src)
    ensure_sort_headers(src)
    src = ensure_useref_import(src)
    src = inject_ref(src)
    src, _ = replace_defer_effect(src)
    src = inject_optimistic(src)

    if MARK_ONESHOT not in src or MARK_OPTIMISTIC not in src:
        raise SystemExit("inject-fix-rating-column-sort: marks not present after patch")
    if "ladderSsrDeferDoneRef" not in src:
        raise SystemExit("inject-fix-rating-column-sort: ref missing after patch")

    path.write_text(src, encoding="utf-8")
    print(f"OK {MARK} applied to {path}")


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit(
            "usage: inject-fix-rating-column-sort.py <friends-view.tsx|/opt/tennis-ai>"
        )
    target = Path(sys.argv[1])
    if target.is_dir():
        target = target / "components" / "friends-view.tsx"
    if not target.is_file():
        raise SystemExit(f"friends-view not found: {target}")
    patch(target)


if __name__ == "__main__":
    main()
