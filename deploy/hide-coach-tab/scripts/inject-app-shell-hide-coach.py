#!/usr/bin/env python3
"""
ZQ-202: wire SHOW_COACH_TAB into app-shell (nav filter + guest gate + soft redirect).

Surgical / idempotent. Does not replace the whole file (preserves ZQ-200/201 edits).
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

MARK = "ZQ-202 hide-coach-tab"


def ensure_import(text: str) -> str:
    if "SHOW_COACH_TAB" in text and "from \"@/lib/feature-flags\"" in text:
        # already imports SHOW_COACH_TAB somehow
        if re.search(
            r'import\s*\{[^}]*SHOW_COACH_TAB[^}]*\}\s*from\s*"@/lib/feature-flags"',
            text,
        ):
            return text
    # Expand existing feature-flags import
    pat = re.compile(
        r'import\s*\{\s*([^}]+)\s*\}\s*from\s*"@/lib/feature-flags"\s*;'
    )
    m = pat.search(text)
    if m:
        names = [n.strip() for n in m.group(1).split(",") if n.strip()]
        if "SHOW_COACH_TAB" not in names:
            names.append("SHOW_COACH_TAB")
        if "COACH_HIDDEN_REDIRECT" not in names:
            names.append("COACH_HIDDEN_REDIRECT")
        repl = "import { " + ", ".join(names) + ' } from "@/lib/feature-flags";'
        return text[: m.start()] + repl + text[m.end() :]
    # Insert after first import block line that mentions feature-flags missing
    insert = (
        'import { SHOW_ANALYSIS_TAB, SHOW_COACH_TAB, COACH_HIDDEN_REDIRECT } '
        'from "@/lib/feature-flags";\n'
    )
    # Prefer after coach-home import
    anchor = 'from "@/lib/coach-home";\n'
    if anchor in text:
        return text.replace(anchor, anchor + insert, 1)
    raise SystemExit("FAIL: no feature-flags import anchor in app-shell.tsx")


def ensure_player_nav_filter(text: str) -> str:
    """Replace analysis-only filter with analysis+coach filter."""
    if f"{MARK}: playerNav filter" in text:
        return text

    # Common current form (analysis only)
    old_variants = [
        """const playerNav = SHOW_ANALYSIS_TAB
  ? playerNavAll
  : playerNavAll.filter((item) => item.key !== "analysis");""",
        """const playerNav = SHOW_ANALYSIS_TAB
  ? playerNavAll
  : playerNavAll.filter((item) => item.key !== 'analysis');""",
    ]
    new = f"""/** Flip SHOW_ANALYSIS_TAB / SHOW_COACH_TAB in lib/feature-flags.ts to restore tabs.
 * Visible order (both hidden): 约球 · 排行榜 · 我的
 * ({MARK}: playerNav filter)
 */
const playerNav = playerNavAll.filter((item) => {{
  if (!SHOW_ANALYSIS_TAB && item.key === "analysis") return false;
  if (!SHOW_COACH_TAB && item.key === "coach") return false;
  return true;
}});"""

    for old in old_variants:
        if old in text:
            return text.replace(old, new, 1)

    # Already a filter callback — ensure coach clause
    if "item.key === \"coach\"" in text or "item.key === 'coach'" in text:
        return text

    # Fallback: after playerNavAll closing ]; insert filter overwrite of playerNav
    m = re.search(
        r"const playerNav\s*=\s*[^;]+;",
        text,
        flags=re.DOTALL,
    )
    if not m:
        raise SystemExit("FAIL: playerNav declaration not found")
    return text[: m.start()] + new + text[m.end() :]


def ensure_guest_ok(text: str) -> str:
    if f"{MARK}: GUEST_OK" in text:
        return text
    # Replace static GUEST_OK that includes coach
    patterns = [
        (
            'const GUEST_OK = new Set(["ladder", "coach"]);',
            f'/** Guests: 排行榜 always; 教练 only when SHOW_COACH_TAB ({MARK}: GUEST_OK). */\n'
            "const GUEST_OK = new Set(\n"
            '  SHOW_COACH_TAB ? (["ladder", "coach"] as const) : (["ladder"] as const),\n'
            ");",
        ),
        (
            "const GUEST_OK = new Set(['ladder', 'coach']);",
            f'/** Guests: 排行榜 always; 教练 only when SHOW_COACH_TAB ({MARK}: GUEST_OK). */\n'
            "const GUEST_OK = new Set(\n"
            '  SHOW_COACH_TAB ? (["ladder", "coach"] as const) : (["ladder"] as const),\n'
            ");",
        ),
    ]
    for old, new in patterns:
        if old in text:
            return text.replace(old, new, 1)

    if "GUEST_OK" in text and "SHOW_COACH_TAB" in text.split("GUEST_OK", 1)[1][:200]:
        return text

    if "const GUEST_OK" not in text:
        # Insert after profileRoutes
        anchor = "const profileRoutes"
        idx = text.find(anchor)
        if idx < 0:
            raise SystemExit("FAIL: GUEST_OK missing and no profileRoutes anchor")
        # find end of profileRoutes line/block
        semi = text.find(";", idx)
        insert = (
            "\n\n"
            f'/** Guests: 排行榜 always; 教练 only when SHOW_COACH_TAB ({MARK}: GUEST_OK). */\n'
            "const GUEST_OK = new Set(\n"
            '  SHOW_COACH_TAB ? (["ladder", "coach"] as const) : (["ladder"] as const),\n'
            ");"
        )
        return text[: semi + 1] + insert + text[semi + 1 :]

    raise SystemExit("FAIL: could not patch GUEST_OK")


def ensure_client_redirect(text: str) -> str:
    if f"{MARK}: coach deep-link redirect" in text:
        return text
    snippet = f"""
  // {MARK}: coach deep-link redirect → 排行榜 (avoid blank / stuck coach route)
  useEffect(() => {{
    if (SHOW_COACH_TAB) return;
    if (pathname === "/coach" || pathname.startsWith("/coach/")) {{
      router.replace(COACH_HIDDEN_REDIRECT);
    }}
  }}, [pathname, router]);
"""
    # Insert after coach-role destForRole effect when present
    anchor = "if (session.role !== \"coach\") return;"
    idx = text.find(anchor)
    if idx >= 0:
        # find end of that useEffect
        end = text.find("}, [pathname, router, session.role]);", idx)
        if end >= 0:
            end = text.find("\n", end) + 1
            return text[:end] + snippet + text[end:]
    # Fallback: after first useEffect in component
    m = re.search(r"export function AppShell\([^\)]*\)\s*\{", text)
    if not m:
        raise SystemExit("FAIL: AppShell not found for redirect inject")
    # place before return (
    ret = text.find("\n  return (", m.end())
    if ret < 0:
        raise SystemExit("FAIL: AppShell return not found")
    return text[:ret] + "\n" + snippet + text[ret:]


def main() -> int:
    root = Path(sys.argv[1] if len(sys.argv) > 1 else "/opt/tennis-ai")
    path = root / "components" / "app-shell.tsx"
    if not path.exists():
        print("FAIL: missing", path)
        return 1
    text = path.read_text(encoding="utf-8")
    orig = text
    text = ensure_import(text)
    text = ensure_player_nav_filter(text)
    text = ensure_guest_ok(text)
    text = ensure_client_redirect(text)
    if text == orig:
        print("OK already patched", path)
        return 0
    path.write_text(text, encoding="utf-8")
    print("OK patched", path)
    # Quick sanity
    for needle in ("SHOW_COACH_TAB", "COACH_HIDDEN_REDIRECT", MARK):
        if needle not in text:
            print("WARN: missing", needle)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
