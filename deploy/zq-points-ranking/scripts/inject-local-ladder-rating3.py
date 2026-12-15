#!/usr/bin/env python3
"""
ZQ-200d: Publish ladder rating to 3 decimal places (e.g. 7.5xx).

Surgical patch of lib/local-ladder.ts. Idempotent.
Does not change Elo points math — only UTR-style published rating rounding
so the「评分」column can show meaningful three decimals (not always .x00).
"""
from __future__ import annotations

import pathlib
import re
import sys

MARK = "ZQ-200d rating-3dp"

ROUND3_FN = f"""
/** {MARK}: ladder「评分」column — three decimal places (e.g. 7.5xx). */
function round3(x: number): number {{
  return Math.round(x * 1000) / 1000;
}}
"""


def inject_round3(src: str) -> str:
    if "function round3(" in src and MARK in src:
        return src
    m = re.search(
        r"function round1\(x: number\): number \{\n"
        r"  return Math\.round\(x \* 10\) / 10;\n"
        r"\}\n",
        src,
    )
    if not m:
        raise SystemExit("inject-local-ladder-rating3: round1 not found")
    return src[: m.end()] + ROUND3_FN + src[m.end() :]


def use_round3_for_published(src: str) -> str:
    """Switch published rateLadder rating to round3; leave seed helper on round1."""
    if "rating: round3(ratings[p.id])" in src:
        return src

    # Stock / extract shape used on /opt/tennis-ai
    a = "      rating: round1(ratings[p.id]),\n"
    if a in src:
        return src.replace(a, "      rating: round3(ratings[p.id]),\n", 1)

    # Alternate compacted forms seen in older kits
    for old, new in (
        (
            "rating: round1(ratings[p.id]),\n      seed: round1(utrSeedFromSelfLevel(p.ntrp)),",
            "rating: round3(ratings[p.id]),\n      seed: round3(utrSeedFromSelfLevel(p.ntrp)),",
        ),
        (
            "rating: round1(ratings[p.id]),\n      seed: utrSeedFromSelfLevel(p.ntrp),",
            "rating: round3(ratings[p.id]),\n      seed: utrSeedFromSelfLevel(p.ntrp),",
        ),
    ):
        if old in src:
            return src.replace(old, new, 1)

    raise SystemExit("inject-local-ladder-rating3: published rating round1 not found")


def main() -> int:
    if len(sys.argv) < 2:
        print("usage: inject-local-ladder-rating3.py <local-ladder.ts>", file=sys.stderr)
        return 2
    path = pathlib.Path(sys.argv[1])
    src = path.read_text(encoding="utf-8")
    out = use_round3_for_published(inject_round3(src))
    if "rating: round3(ratings[p.id])" not in out:
        raise SystemExit("inject-local-ladder-rating3: published rating still not round3")
    if "function round3(" not in out:
        raise SystemExit("inject-local-ladder-rating3: round3 missing")
    if out != src:
        path.write_text(out, encoding="utf-8")
        print(f"patched {path}")
    else:
        print(f"already patched {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
