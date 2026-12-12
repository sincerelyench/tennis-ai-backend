#!/usr/bin/env python3
"""
ZQ-203: guest-readable 「瞬间」page + API; restore guest 「排行榜」page/API
(product: 游客可看排行榜 / 瞬间一致). Coach stays gated by SHOW_COACH_TAB redirect.
Surgical / idempotent.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

MARK = "ZQ-203 moments-tab"


def ensure_guest_moments_helper(text: str) -> str:
    if f"{MARK}: isGuestMoments" in text:
        return text
    helper = f'''
/** 访客只读瞬间信息流：只放行 GET / HEAD（{MARK}: isGuestMoments）。 */
function isGuestMoments(pathname: string): boolean {{
  return (
    pathname === "/moments" ||
    pathname === "/tennis/moments" ||
    pathname === "/api/guest/moments" ||
    pathname === "/tennis/api/guest/moments"
  );
}}
'''
    # Insert after isGuestLeaderboard
    anchor = "function isGuestLeaderboard(pathname: string): boolean {"
    if anchor not in text:
        # insert before export function middleware
        m = re.search(r"export function middleware\(", text)
        if not m:
            raise SystemExit("FAIL: middleware export not found")
        return text[: m.start()] + helper + "\n" + text[m.start() :]
    # find end of isGuestLeaderboard function
    idx = text.find(anchor)
    brace = text.find("{", idx)
    depth = 0
    end = brace
    for i, ch in enumerate(text[brace:], start=brace):
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                end = i + 1
                break
    return text[:end] + "\n" + helper + text[end:]


def ensure_guest_moments_gate(text: str) -> str:
    if f"{MARK}: moments gate" in text:
        return text
    snippet = f'''
  // {MARK}: moments gate — guests may open 瞬间 (GET/HEAD only for API)
  if (isGuestMoments(pathname) && (request.method === "GET" || request.method === "HEAD")) {{
    return withCors(request, NextResponse.next());
  }}
'''
    # Prefer right after guest leaderboard gate
    needle = "if (isGuestLeaderboard(pathname) && (request.method === \"GET\" || request.method === \"HEAD\")) {\n    return withCors(request, NextResponse.next());\n  }"
    if needle in text:
        return text.replace(needle, needle + "\n" + snippet, 1)
    # Fallback: before publicPaths check
    m = re.search(r"if \(publicPaths\.some\(", text)
    if not m:
        raise SystemExit("FAIL: publicPaths check not found")
    return text[: m.start()] + snippet + "\n  " + text[m.start() :]


def ensure_public_ladder_paths(text: str) -> str:
    """Restore guest ladder page + ladder API in publicPaths (ZQ-176 intent)."""
    if f"{MARK}: public ladder" in text:
        return text
    # If already present, just mark
    if '"/ladder"' in text and '"/api/friends/ladder"' in text:
        # ensure moments not needed in publicPaths (handled by isGuestMoments)
        return text.replace(
            "const publicPaths = [",
            f"const publicPaths = [ /* {MARK}: public ladder already present */",
            1,
        )
    # Insert after /login entry
    m = re.search(r'const publicPaths = \[\s*\n\s*"/login",', text)
    if not m:
        # try looser
        m = re.search(r"const publicPaths = \[", text)
        if not m:
            raise SystemExit("FAIL: publicPaths not found")
        insert_at = m.end()
        addition = (
            f'\n  // {MARK}: public ladder — guests may open 排行榜 (GET via publicPaths)\n'
            '  "/ladder",\n'
            '  "/api/friends/ladder",\n'
            '  "/match-highlights",\n'
        )
        return text[:insert_at] + addition + text[insert_at:]
    addition = (
        f'\n  // {MARK}: public ladder — guests may open 排行榜\n'
        '  "/ladder",\n'
        '  "/api/friends/ladder",\n'
        '  "/match-highlights",'
    )
    # insert after "/login",
    end_login = text.find('"/login",', m.start())
    end_login = text.find("\n", end_login)
    return text[:end_login] + addition + text[end_login:]


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("usage: inject-middleware-moments.py <middleware.ts>")
    path = Path(sys.argv[1])
    text = path.read_text(encoding="utf-8")
    text = ensure_guest_moments_helper(text)
    text = ensure_guest_moments_gate(text)
    text = ensure_public_ladder_paths(text)
    path.write_text(text, encoding="utf-8")
    print(f"OK injected moments middleware into {path}")


if __name__ == "__main__":
    main()
