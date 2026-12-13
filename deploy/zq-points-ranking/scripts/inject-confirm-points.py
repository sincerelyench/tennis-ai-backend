#!/usr/bin/env python3
"""
ZQ-200: After confirmScore saves, apply ladder points for both players.

Surgical patch of match-scores.ts. Idempotent.
"""
from __future__ import annotations

import pathlib
import sys

MARK = "ZQ-200 ladder-points"

# Dynamic import avoids circular init with apply-ladder-points → match-scores.
CALL = f"""  // {MARK}: cumulative 积分 v2 — same confirm path as UTR; skip if ids unresolved
  void import("@/lib/apply-ladder-points")
    .then((m) => m.applyLadderPointsAfterConfirm(score))
    .catch((err) => console.error("{MARK} apply failed", err));
"""


def inject_call(src: str) -> str:
    if MARK in src and "applyLadderPointsAfterConfirm" in src:
        return src
    fn = src.find("export function confirmScore(")
    if fn < 0:
        raise SystemExit("inject-confirm-points: confirmScore not found")
    next_fn = src.find("\nexport function ", fn + 10)
    body = src[fn:next_fn if next_fn > 0 else len(src)]
    ret = body.rfind("  return { ok: true, score };")
    if ret < 0:
        raise SystemExit("inject-confirm-points: confirmScore return not found")
    abs_ret = fn + ret
    return src[:abs_ret] + CALL + "\n" + src[abs_ret:]


def main() -> int:
    if len(sys.argv) < 2:
        print("usage: inject-confirm-points.py <match-scores.ts>", file=sys.stderr)
        return 2
    path = pathlib.Path(sys.argv[1])
    src = path.read_text(encoding="utf-8")
    out = inject_call(src)
    if out != src:
        path.write_text(out, encoding="utf-8")
        print(f"patched {path}")
    else:
        print(f"already patched {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
