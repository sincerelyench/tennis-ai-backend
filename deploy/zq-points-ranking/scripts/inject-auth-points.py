#!/usr/bin/env python3
"""
ZQ-200f: AuthUser.points + helpers (cumulative v2 — start at 0, integer totals).

Idempotent surgical patch — upgrades v1 (1400 seed / 1dp) helpers when present.
"""
from __future__ import annotations

import pathlib
import re
import sys

MARK = "ZQ-200 ladder-points"
MARK_V2 = "ZQ-200f points-v2"

POINTS_FIELD = """  /**
   * ZQ-200f · ladder points v2 (累计积分). Separate from UTR/level.
   * Missing / never played → 0 (no Elo-style 1400 seed).
   * Written after opponent confirms a score that feeds the UTR ladder.
   */
  points?: number;
"""

HELPERS = f'''
/** {MARK} / {MARK_V2}: read stored points (null if never written). */
export function peekUserPoints(phone: string | null | undefined): number | null {{
  if (!phone) return null;
  const user = getUser(phone);
  const n = user?.points;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}}

/** {MARK}: alias — stored points only. */
export function getUserPoints(phone: string | null | undefined): number | null {{
  return peekUserPoints(phone);
}}

/**
 * {MARK_V2}: set absolute points (backfill / reset). Integer. Missing user → throw.
 */
export function setUserPoints(phone: string, points: number): number {{
  const db = load();
  const user = db.users[phone];
  if (!user) {{
    throw new Error("setUserPoints: user not found");
  }}
  const next = Math.round(points);
  user.points = next;
  db.users[phone] = user;
  save(db);
  return next;
}}

/**
 * {MARK_V2}: ensure points exist (default 0), apply delta, persist as integer.
 * Returns new total. Does not change level / UTR. Deltas may be 0; v2 gains ≥ 0.
 */
export function applyUserPointsDelta(
  phone: string,
  delta: number,
  _selfLevel?: number | null,
): number {{
  const db = load();
  const user = db.users[phone];
  if (!user) {{
    throw new Error("applyUserPointsDelta: user not found");
  }}
  const cur =
    typeof user.points === "number" && Number.isFinite(user.points) ? user.points : 0;
  const next = Math.round(cur + delta);
  user.points = next;
  db.users[phone] = user;
  save(db);
  return next;
}}
'''


def inject_field(src: str) -> str:
    if "ZQ-200f · ladder points v2" in src or "ZQ-200 · ladder points" in src:
        # Upgrade comment if still v1 wording
        src = src.replace(
            "ZQ-200 · ladder points (积分). Elo-like total; separate from UTR/level.\n"
            "   * Missing → treat as initialPointsFromSelfLevel(level) at read time.\n"
            "   * Written only after opponent confirms a score that feeds the UTR ladder.",
            "ZQ-200f · ladder points v2 (累计积分). Separate from UTR/level.\n"
            "   * Missing / never played → 0 (no Elo-like 1400 seed).\n"
            "   * Written after opponent confirms a score that feeds the UTR ladder.",
        )
        return src
    needle = (
        "  /** WeChat mini-program openid when account was created via wx.login. */\n"
        "  openid?: string;"
    )
    if needle in src:
        return src.replace(needle, POINTS_FIELD + "\n" + needle, 1)
    needle2 = "  openid?: string;\n  unionid?: string;\n};"
    if needle2 in src:
        return src.replace(
            needle2,
            POINTS_FIELD + "\n  openid?: string;\n  unionid?: string;\n};",
            1,
        )
    raise SystemExit("inject-auth-points: AuthUser openid field not found")


def inject_helpers(src: str) -> str:
    # Upgrade / replace any prior ZQ-200 points helper block
    if "applyUserPointsDelta" in src:
        # Drop old block from peekUserPoints through applyUserPointsDelta closing brace
        pat = re.compile(
            r"\n/\*\* ZQ-200 ladder-points[\s\S]*?"
            r"export function applyUserPointsDelta\([\s\S]*?\n\}\n",
            re.M,
        )
        if pat.search(src):
            src = pat.sub("\n" + HELPERS, src, count=1)
            return src
        if MARK_V2 in src and "setUserPoints" in src and "cur + delta" in src:
            # Already v2-ish
            if "initialFromLevel" in src or "return 1400" in src:
                pass  # fall through to force replace via broader pattern
            else:
                return src
        # Broader: replace from peekUserPoints export through applyUserPointsDelta
        pat2 = re.compile(
            r"\n/\*\*[^*]*peekUserPoints[\s\S]*?"
            r"export function applyUserPointsDelta\([\s\S]*?\n\}\n",
            re.M,
        )
        if pat2.search(src):
            return pat2.sub("\n" + HELPERS, src, count=1)
        if "setUserPoints" not in src:
            # Insert setUserPoints before applyUserPointsDelta if somehow partial
            pass
        return src

    insert_at = src.rfind("\nexport type DirectoryUser")
    if insert_at < 0:
        insert_at = src.rfind("\nexport function listDirectoryUsers")
    if insert_at < 0:
        return src + "\n" + HELPERS
    return src[:insert_at] + "\n" + HELPERS + src[insert_at:]


def main() -> int:
    if len(sys.argv) < 2:
        print("usage: inject-auth-points.py <auth-store.ts>", file=sys.stderr)
        return 2
    path = pathlib.Path(sys.argv[1])
    src = path.read_text(encoding="utf-8")
    out = inject_helpers(inject_field(src))
    if "applyUserPointsDelta" not in out or "peekUserPoints" not in out:
        raise SystemExit("inject-auth-points: helpers missing after patch")
    if "initialFromLevel" in out or "return 1400" in out:
        # Still v1 table inline — force another replace attempt
        raise SystemExit("inject-auth-points: v1 1400 seed still present")
    if "setUserPoints" not in out:
        raise SystemExit("inject-auth-points: setUserPoints missing")
    if out != src:
        path.write_text(out, encoding="utf-8")
        print(f"patched {path}")
    else:
        print(f"already patched {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
