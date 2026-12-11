#!/usr/bin/env python3
"""Surgical: 擂台成功进约球成功列表标题「与{名}约擂台成功」.

Patches live friends-view title branch + messages.ts keys without wholesale replace.
Idempotent.
"""
from __future__ import annotations

import pathlib
import re
import sys


def patch_messages(path: pathlib.Path) -> None:
    text = path.read_text(encoding="utf-8")
    if "matchSuccessRecordArena" in text and "与 {name} 约擂台成功" in text:
        print(f"messages already patched: {path}")
        return
    en = '      matchSuccessRecord: "Matched with {name}",\n'
    en_new = (
        '      matchSuccessRecord: "Matched with {name}",\n'
        '      matchSuccessRecordArena: "Arena match with {name}",\n'
    )
    zh = '      matchSuccessRecord: "与 {name} 约球成功",\n'
    zh_new = (
        '      matchSuccessRecord: "与 {name} 约球成功",\n'
        '      matchSuccessRecordArena: "与 {name} 约擂台成功",\n'
    )
    if en not in text or zh not in text:
        raise SystemExit(f"matchSuccessRecord anchors missing in {path}")
    if "matchSuccessRecordArena" not in text:
        text = text.replace(en, en_new, 1)
        text = text.replace(zh, zh_new, 1)
    path.write_text(text, encoding="utf-8")
    print(f"patched messages: {path}")


def patch_friends(path: pathlib.Path) -> None:
    text = path.read_text(encoding="utf-8")
    if "matchSuccessRecordArena" in text and 'data-match-success-kind={row.kind || "match"}' in text:
        print(f"friends-view already patched: {path}")
        return
    old = (
        '                        <p\n'
        '                          className="truncate text-sm font-semibold text-foreground"\n'
        '                          data-match-success-opponent-name={opponent}\n'
        "                        >\n"
        '                          {t("friends.matchSuccessRecord", { name: opponent })}\n'
        "                        </p>"
    )
    new = (
        '                        <p\n'
        '                          className="truncate text-sm font-semibold text-foreground"\n'
        '                          data-match-success-opponent-name={opponent}\n'
        '                          data-match-success-kind={row.kind || "match"}\n'
        "                        >\n"
        '                          {row.kind === "arena"\n'
        '                            ? t("friends.matchSuccessRecordArena", { name: opponent })\n'
        '                            : t("friends.matchSuccessRecord", { name: opponent })}\n'
        "                        </p>"
    )
    if old not in text:
        # Tolerate already having kind attr but missing arena title
        old2 = re.compile(
            r'\{\s*t\("friends\.matchSuccessRecord",\s*\{\s*name:\s*opponent\s*\}\)\s*\}',
            re.M,
        )
        if "matchSuccessRecordArena" not in text and old2.search(text):
            text = old2.sub(
                '{row.kind === "arena"\n'
                '                            ? t("friends.matchSuccessRecordArena", { name: opponent })\n'
                '                            : t("friends.matchSuccessRecord", { name: opponent })}',
                text,
                count=1,
            )
            if 'data-match-success-kind=' not in text:
                text = text.replace(
                    'data-match-success-opponent-name={opponent}\n                        >',
                    'data-match-success-opponent-name={opponent}\n'
                    '                          data-match-success-kind={row.kind || "match"}\n'
                    "                        >",
                    1,
                )
            path.write_text(text, encoding="utf-8")
            print(f"patched friends-view (fallback): {path}")
            return
        raise SystemExit(f"success title block not found in {path}")
    text = text.replace(old, new, 1)
    path.write_text(text, encoding="utf-8")
    print(f"patched friends-view: {path}")


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit(
            "usage: patch-arena-success-title.py <ROOT|/opt/tennis-ai|friends-view.tsx>"
        )
    arg = pathlib.Path(sys.argv[1]).resolve()
    if arg.name == "friends-view.tsx":
        patch_friends(arg)
        return
    root = arg
    patch_messages(root / "lib/i18n/messages.ts")
    patch_friends(root / "components/friends-view.tsx")


if __name__ == "__main__":
    main()
