#!/usr/bin/env python3
"""
ZQ-200: Add ladder points field + helpers on auth-store.ts.

Idempotent surgical patch — does not replace the whole file.
"""
from __future__ import annotations

import pathlib
import sys

MARK = "ZQ-200 ladder-points"

POINTS_FIELD = """  /**
   * ZQ-200 · ladder points (积分). Elo-like total; separate from UTR/level.
   * Missing → treat as initialPointsFromSelfLevel(level) at read time.
   * Written only after opponent confirms a score that feeds the UTR ladder.
   */
  points?: number;
"""

HELPERS = f'''
/** {MARK}: read stored points (null if never written). */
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
 * {MARK}: ensure points exist (init from self-level if missing), apply delta, persist.
 * Returns new total. Does not change level / UTR.
 */
export function applyUserPointsDelta(
  phone: string,
  delta: number,
  selfLevel?: number | null,
): number {{
  const db = load();
  const user = db.users[phone];
  if (!user) {{
    throw new Error("applyUserPointsDelta: user not found");
  }}
  const level =
    typeof selfLevel === "number" && Number.isFinite(selfLevel)
      ? selfLevel
      : typeof user.level === "number"
        ? user.level
        : 3;
  // Inline init table (avoid importing ladder-points into every auth chunk).
  const table: Array<[number, number]> = [
    [2, 1000],
    [2.5, 1200],
    [3, 1400],
    [3.5, 1650],
    [4, 1950],
    [4.5, 2300],
    [5, 2700],
  ];
  function initialFromLevel(lv: number): number {{
    if (lv <= table[0][0]) return table[0][1];
    if (lv >= table[table.length - 1][0]) return table[table.length - 1][1];
    for (let i = 0; i < table.length - 1; i++) {{
      const [l0, p0] = table[i];
      const [l1, p1] = table[i + 1];
      if (lv >= l0 && lv <= l1) {{
        if (l1 === l0) return p0;
        return Math.round(p0 + ((lv - l0) / (l1 - l0)) * (p1 - p0));
      }}
    }}
    return 1400;
  }}
  const cur =
    typeof user.points === "number" && Number.isFinite(user.points)
      ? user.points
      : initialFromLevel(level);
  const next = Math.round((cur + delta) * 10) / 10;
  user.points = next;
  db.users[phone] = user;
  save(db);
  return next;
}}
'''


def inject_field(src: str) -> str:
    if "ZQ-200 · ladder points" in src:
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
    if "applyUserPointsDelta" in src and "peekUserPoints" in src:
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
    if out != src:
        path.write_text(out, encoding="utf-8")
        print(f"patched {path}")
    else:
        print(f"already patched {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
