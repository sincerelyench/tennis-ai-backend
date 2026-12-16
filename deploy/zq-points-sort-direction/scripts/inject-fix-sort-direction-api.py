#!/usr/bin/env python3
"""
ZQ-210 · Ladder API order=asc|desc + cache key includes order.

Live sorts points desc only when metric=points; rating stays rateLadder order
(desc). Ascending was never supported — UI second click was a no-op.

Patches:
  - lib/ladder-response-cache.ts: ladderCacheKey includes order
  - app/api/friends/ladder/route.ts: parseOrder, sort both metrics by order,
    put order in cache key + response body

Idempotent. Does not change points/rating formulas.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

MARK = "ZQ-210 sort-direction"

PARSE_ORDER = f'''
function parseOrder(raw: string | null): "asc" | "desc" {{
  // {MARK}: default desc (高→低); UI toggles via order=asc|desc
  const v = String(raw || "desc").trim().toLowerCase();
  if (v === "asc" || v === "ascending" || v === "升序" || v === "up" || v === "1") {{
    return "asc";
  }}
  return "desc";
}}
'''

SORT_BLOCK = f'''
  // {MARK}: sort whole table by metric + order (asc|desc)
  const dirMul = order === "asc" ? 1 : -1;
  rows = rows
    .slice()
    .sort((a, b) => {{
      if (metric === "points") {{
        const dp = dirMul * (a.points - b.points);
        if (dp !== 0) return dp;
        return a.name.localeCompare(b.name);
      }}
      const dr = dirMul * (a.rating - b.rating);
      if (dr !== 0) return dr;
      return a.name.localeCompare(b.name);
    }})
    .map((r, i) => ({{ ...r, rank: i + 1, rankDelta: null, ratingDelta: null }}));
'''


def patch_cache(path: Path) -> None:
    src = path.read_text(encoding="utf-8")
    if "order:" in src and "parts.order" in src and MARK in src:
        print(f"OK cache already has order: {path}")
        return

    # Extend ladderCacheKey parts type + return string
    if "order:" not in src.split("ladderCacheKey", 1)[-1][:400]:
        src = src.replace(
            """export function ladderCacheKey(parts: {
  format: string;
  metric: string;
  cityId: string;
  /** guest | phone — session may inject self into roster */
  selfKey: string;
}): string {
  return `${parts.format}|${parts.metric}|${parts.cityId}|${parts.selfKey}`;
}""",
            f"""export function ladderCacheKey(parts: {{
  format: string;
  metric: string;
  cityId: string;
  /** guest | phone — session may inject self into roster */
  selfKey: string;
  /** {MARK}: asc|desc — must not share cache across directions */
  order?: string;
}}): string {{
  const order = parts.order || "desc";
  return `${{parts.format}}|${{parts.metric}}|${{order}}|${{parts.cityId}}|${{parts.selfKey}}`;
}}""",
        )
    if "order?" not in src and "parts.order" not in src:
        raise SystemExit(
            "inject-fix-sort-direction-api: failed to patch ladderCacheKey"
        )
    if MARK not in src:
        # ensure mark present even if structure slightly differed
        src = src.replace(
            "Process-local cache for GET /api/friends/ladder.",
            f"Process-local cache for GET /api/friends/ladder.\n * {MARK}: key includes order.",
            1,
        )
    path.write_text(src, encoding="utf-8")
    print(f"OK cache patched: {path}")


def patch_route(path: Path) -> None:
    src = path.read_text(encoding="utf-8")
    if MARK in src and "parseOrder" in src and "dirMul" in src:
        print(f"OK route already applied: {path}")
        return

    if "function parseOrder" not in src:
        # Insert after parseMetric
        m = re.search(
            r"function parseMetric\(raw: string \| null\): \"rating\" \| \"points\" \{.*?\n\}\n",
            src,
            re.DOTALL,
        )
        if not m:
            raise SystemExit("inject-fix-sort-direction-api: parseMetric not found")
        src = src[: m.end()] + PARSE_ORDER + src[m.end() :]

    # Read order param near metric
    if "const order = parseOrder" not in src:
        src = src.replace(
            "const metric = parseMetric(url.searchParams.get(\"metric\"));",
            "const metric = parseMetric(url.searchParams.get(\"metric\"));\n"
            f"  const order = parseOrder(url.searchParams.get(\"order\")); // {MARK}",
            1,
        )

    # Cache key includes order
    if re.search(r"ladderCacheKey\(\{[^}]*order", src, re.DOTALL) is None:
        src = re.sub(
            r"const cacheKey = ladderCacheKey\(\{\s*"
            r"format: fmt,\s*"
            r"metric,\s*"
            r'cityId: cityId \|\| "",\s*'
            r"selfKey,\s*"
            r"\}\);",
            "const cacheKey = ladderCacheKey({\n"
            "    format: fmt,\n"
            "    metric,\n"
            "    order,\n"
            '    cityId: cityId || "",\n'
            "    selfKey,\n"
            "  });",
            src,
            count=1,
        )

    # Replace points-only sort block (or already-partial) with full sort
    if "dirMul" not in src:
        pat_points_only = re.compile(
            r"\n  if \(metric === \"points\"\) \{\s*"
            r"rows = rows\s*"
            r"\.slice\(\)\s*"
            r"\.sort\(\(a, b\) => b\.points - a\.points \|\| a\.name\.localeCompare\(b\.name\)\)\s*"
            r"\.map\(\(r, i\) => \(\{ \.\.\.r, rank: i \+ 1, rankDelta: null, ratingDelta: null \}\)\);\s*"
            r"\}\n",
            re.MULTILINE,
        )
        if not pat_points_only.search(src):
            raise SystemExit(
                "inject-fix-sort-direction-api: points sort block not found"
            )
        src = pat_points_only.sub("\n" + SORT_BLOCK + "\n", src, count=1)

    # Include order in response body after metric (may have ratingFormat between)
    if re.search(r"\border,\s*\n\s*(?:cityId|ratingFormat|count)", src) is None and \
       re.search(r"metric,\s*\n\s*order,", src) is None:
        src2, n = re.subn(
            r"(metric,)(\s*\n\s*(?:ratingFormat:|cityId:))",
            r"\1\n    order,\2",
            src,
            count=1,
        )
        if n:
            src = src2
        else:
            src = re.sub(
                r"(metric,)(\s*\n)",
                r"\1\n    order,\2",
                src,
                count=1,
            )

    # Doc comment update
    src = src.replace(
        "metric=points|rating",
        "metric=points|rating&order=asc|desc",
        1,
    )

    if "parseOrder" not in src or "dirMul" not in src:
        raise SystemExit("inject-fix-sort-direction-api: route patch incomplete")

    path.write_text(src, encoding="utf-8")
    print(f"OK route patched: {path}")


def main() -> int:
    if len(sys.argv) != 2:
        print(
            f"usage: {sys.argv[0]} <tennis-ai-root>",
            file=sys.stderr,
        )
        return 2
    root = Path(sys.argv[1])
    cache = root / "lib" / "ladder-response-cache.ts"
    route = root / "app" / "api" / "friends" / "ladder" / "route.ts"
    if not route.is_file():
        raise SystemExit(f"missing {route}")
    if cache.is_file():
        patch_cache(cache)
    else:
        print(f"WARN: missing {cache} — skip cache key (no TTL cache on this tree)")
    patch_route(route)
    print(f"OK {MARK} API applied under {root}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
