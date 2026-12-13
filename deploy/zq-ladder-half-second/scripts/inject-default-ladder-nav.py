#!/usr/bin/env python3
"""ZQ-206: 底栏「我的」→ /profile；根路径由 page.tsx redirect 到 /ladder。"""
from __future__ import annotations

import re
import sys
from pathlib import Path

MARK = "ZQ-206 default-ladder"


def patch_app_shell(path: Path) -> None:
    text = path.read_text(encoding="utf-8")
    if MARK in text and 'href: "/profile"' in text:
        print(f"OK already: {path}")
        return

    # Common live forms for profile nav item
    patterns = [
        (
            re.compile(r'\{\s*href:\s*"/"\s*,\s*key:\s*"profile"\s*,'),
            '{ href: "/profile", key: "profile", /* ' + MARK + " */",
        ),
        (
            re.compile(r"\{\s*href:\s*'/'?\s*,\s*key:\s*'profile'\s*,"),
            "{ href: '/profile', key: 'profile', /* " + MARK + " */",
        ),
    ]
    n = 0
    for pat, repl in patterns:
        text, c = pat.subn(repl, text)
        n += c
    if n == 0:
        raise SystemExit(f"FAIL: profile href:/ not found in {path}")

    # Do NOT rewrite WeChat "? /tennis" hard-nav fallbacks — those are often
    # shared across tabs; profile is fixed via href: "/profile" above.

    path.write_text(text, encoding="utf-8")
    print(f"OK profile href → /profile ({n} sites) in {path}")


def ensure_profile_page(root: Path) -> None:
    main = root / "app" / "(main)"
    root_page = main / "page.tsx"
    profile_dir = main / "profile"
    profile_page = profile_dir / "page.tsx"
    backup = main / "page.profile-backup.tsx"

    profile_dir.mkdir(parents=True, exist_ok=True)

    if profile_page.is_file() and "ZQ-206" in profile_page.read_text(encoding="utf-8"):
        # already our redirect world; keep profile content
        print(f"OK profile page present: {profile_page}")
    elif profile_page.is_file():
        print(f"OK existing profile page kept: {profile_page}")
    elif root_page.is_file():
        src = root_page.read_text(encoding="utf-8")
        # If root already redirects to ladder, don't clobber profile
        if "redirect(\"/ladder\")" in src or "redirect('/ladder')" in src:
            raise SystemExit(
                "FAIL: root already redirects to ladder but profile/page.tsx missing — "
                "restore 我的 page manually"
            )
        profile_page.write_text(src, encoding="utf-8")
        backup.write_text(src, encoding="utf-8")
        print(f"OK moved root page → {profile_page}")
    else:
        raise SystemExit(f"FAIL: no {root_page} to move into profile")


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("usage: inject-default-ladder-nav.py <ROOT>")
    root = Path(sys.argv[1])
    ensure_profile_page(root)
    patch_app_shell(root / "components" / "app-shell.tsx")


if __name__ == "__main__":
    main()
