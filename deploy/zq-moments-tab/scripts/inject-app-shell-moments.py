#!/usr/bin/env python3
"""
ZQ-203: insert bottom-nav 「动态」(3rd tab when coach hidden) after 排行榜.
Surgical / idempotent. Preserves SHOW_COACH_TAB filter. Route key stays moments.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

MARK = "ZQ-203 moments-tab"


def ensure_sparkles_import(text: str) -> str:
    if "Sparkles" in text and "from \"lucide-react\"" in text:
        return text
    pat = re.compile(r'import\s*\{([^}]+)\}\s*from\s*"lucide-react"\s*;')
    m = pat.search(text)
    if not m:
        raise SystemExit("FAIL: lucide-react import not found")
    names = [n.strip() for n in m.group(1).split(",") if n.strip()]
    if "Sparkles" not in names:
        names.append("Sparkles")
    repl = "import { " + ", ".join(names) + ' } from "lucide-react";'
    return text[: m.start()] + repl + text[m.end() :]


def ensure_nav_item(text: str) -> str:
    if f"{MARK}: nav item" in text or 'key: "moments"' in text or "key: 'moments'" in text:
        return text
    # Insert after ladder entry inside playerNavAll
    ladder_pat = re.compile(
        r'(\{\s*href:\s*"/ladder",\s*key:\s*"ladder",\s*labelKey:\s*"nav\.ladder",\s*icon:\s*\w+\s*\},)',
        re.DOTALL,
    )
    m = ladder_pat.search(text)
    if not m:
        raise SystemExit("FAIL: ladder nav item not found in playerNavAll")
    insert = (
        m.group(1)
        + f'\n  /* {MARK}: nav item — after 排行榜 */\n'
        + '  { href: "/moments", key: "moments", labelKey: "nav.moments", icon: Sparkles },'
    )
    return text[: m.start()] + insert + text[m.end() :]


def ensure_guest_ok(text: str) -> str:
    if f"{MARK}: GUEST_OK" in text:
        return text
    # Common live form after ZQ-202
    patterns = [
        (
            'const GUEST_OK: ReadonlySet<string> = new Set(\n'
            '  SHOW_COACH_TAB ? ["ladder", "coach"] : ["ladder"],\n'
            ");",
            f'/** Guests: 排行榜 + 动态; 教练 only when SHOW_COACH_TAB ({MARK}: GUEST_OK). */\n'
            "const GUEST_OK: ReadonlySet<string> = new Set(\n"
            '  SHOW_COACH_TAB\n'
            '    ? (["ladder", "moments", "coach"] as const)\n'
            '    : (["ladder", "moments"] as const),\n'
            ");",
        ),
        (
            'const GUEST_OK = new Set(\n'
            '  SHOW_COACH_TAB ? (["ladder", "coach"] as const) : (["ladder"] as const),\n'
            ");",
            f'/** Guests: 排行榜 + 动态; 教练 only when SHOW_COACH_TAB ({MARK}: GUEST_OK). */\n'
            "const GUEST_OK = new Set(\n"
            '  SHOW_COACH_TAB\n'
            '    ? (["ladder", "moments", "coach"] as const)\n'
            '    : (["ladder", "moments"] as const),\n'
            ");",
        ),
        (
            'const GUEST_OK = new Set(["ladder", "coach"]);',
            f'/** Guests: 排行榜 + 动态 (+教练 if shown) ({MARK}: GUEST_OK). */\n'
            'const GUEST_OK = new Set(["ladder", "moments", "coach"]);',
        ),
        (
            'const GUEST_OK = new Set(["ladder"]);',
            f'/** Guests: 排行榜 + 动态 ({MARK}: GUEST_OK). */\n'
            'const GUEST_OK = new Set(["ladder", "moments"]);',
        ),
    ]
    for old, new in patterns:
        if old in text:
            return text.replace(old, new, 1)

    # Fallback: ensure "moments" appears in GUEST_OK initializer
    if re.search(r'GUEST_OK[^\n]*moments|"moments"', text):
        return text
    m = re.search(r"const GUEST_OK[^=]*=\s*([^;]+);", text, flags=re.DOTALL)
    if not m:
        raise SystemExit("FAIL: GUEST_OK not found")
    block = m.group(0)
    if '"moments"' in block or "'moments'" in block:
        return text
    raise SystemExit("FAIL: could not patch GUEST_OK for moments")


def ensure_order_comment(text: str) -> str:
    # Prefer upgrading any prior 瞬间 wording, then set canonical 动态=第3个
    text = text.replace("约球 · 排行榜 · 瞬间 · 我的", "约球 · 排行榜 · 动态 · 我的")
    old = "Visible order (both hidden): 约球 · 排行榜 · 我的"
    new = (
        f"Visible order (both hidden): 约球 · 排行榜 · 动态 · 我的 "
        f"（动态=第3个 Tab；{MARK}）"
    )
    if old in text:
        return text.replace(old, new)
    # Also normalize already-patched lines without the 第3个 note
    text = re.sub(
        r"Visible order \(both hidden\): 约球 · 排行榜 · 动态 · 我的(?: \(ZQ-203 moments-tab\))?",
        f"Visible order (both hidden): 约球 · 排行榜 · 动态 · 我的 （动态=第3个 Tab；{MARK}）",
        text,
    )
    return text


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("usage: inject-app-shell-moments.py <app-shell.tsx>")
    path = Path(sys.argv[1])
    text = path.read_text(encoding="utf-8")
    text = ensure_sparkles_import(text)
    text = ensure_nav_item(text)
    text = ensure_guest_ok(text)
    text = ensure_order_comment(text)
    path.write_text(text, encoding="utf-8")
    print(f"OK injected moments into {path}")


if __name__ == "__main__":
    main()
