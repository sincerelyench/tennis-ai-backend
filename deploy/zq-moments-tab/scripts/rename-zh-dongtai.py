#!/usr/bin/env python3
"""
ZQ-203 follow-up: user-visible Chinese Tab name 瞬间 → 动态 (3rd bottom tab).
Idempotent. Keeps route/key `moments` and English "Moments".
"""
from __future__ import annotations

import re
import sys
from pathlib import Path


def patch_messages(text: str) -> str:
    text = text.replace('moments: "瞬间"', 'moments: "动态"')
    text = text.replace('title: "瞬间"', 'title: "动态"')
    # Broaden video kind label (精彩片段 / 赛后视频)
    text = text.replace('kindHighlight: "精彩片段"', 'kindHighlight: "比赛视频"')
    text = text.replace(
        'empty: "{city}暂无综述或精彩片段。"',
        'empty: "{city}暂无综述或比赛视频。"',
    )
    text = text.replace('openClip: "打开片段"', 'openClip: "打开视频"')
    return text


def patch_app_shell(text: str) -> str:
    text = text.replace("约球 · 排行榜 · 瞬间 · 我的", "约球 · 排行榜 · 动态 · 我的")
    text = text.replace("排行榜 + 瞬间", "排行榜 + 动态")
    text = text.replace("「瞬间」", "「动态」")
    # Clarify 3rd tab when coach hidden
    if "第三个底栏 Tab" not in text and "moments" in text:
        text = text.replace(
            "Visible order (both hidden): 约球 · 排行榜 · 动态 · 我的",
            "Visible order (both hidden): 约球 · 排行榜 · 动态 · 我的 "
            "（动态=第3个 Tab）",
        )
    return text


def patch_middleware(text: str) -> str:
    text = text.replace("访客只读瞬间信息流", "访客只读动态信息流")
    text = text.replace("guests may open 瞬间", "guests may open 动态")
    text = text.replace("游客可看排行榜 / 瞬间一致", "游客可看排行榜 / 动态一致")
    text = text.replace("guest-readable 「瞬间」", "guest-readable 「动态」")
    return text


def patch_page(text: str) -> str:
    text = text.replace('zh: "瞬间"', 'zh: "动态"')
    text = text.replace("bottom-nav 「瞬间」", "bottom-nav 「动态」（第3个 Tab）")
    return text


def patch_moments_view(text: str) -> str:
    text = text.replace("「瞬间」信息流", "「动态」信息流")
    text = text.replace("精彩视频片段混排", "比赛综述 + 比赛视频混排")
    return text


def patch_feed(text: str) -> str:
    text = text.replace("「瞬间」:", "「动态」:")
    text = text.replace(
        "match summaries + highlight clips",
        "all match summaries + match videos (highlights / post-match)",
    )
    return text


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("usage: rename-zh-dongtai.py <tennis-ai-root>")
    root = Path(sys.argv[1])
    targets = {
        root / "lib/i18n/messages.ts": patch_messages,
        root / "components/app-shell.tsx": patch_app_shell,
        root / "middleware.ts": patch_middleware,
        root / "app/(main)/moments/page.tsx": patch_page,
        root / "components/moments-view.tsx": patch_moments_view,
        root / "lib/moments-feed.ts": patch_feed,
    }
    for path, fn in targets.items():
        if not path.is_file():
            print(f"SKIP missing {path}")
            continue
        before = path.read_text(encoding="utf-8")
        after = fn(before)
        if after != before:
            path.write_text(after, encoding="utf-8")
            print(f"OK renamed in {path}")
        else:
            print(f"OK already 动态 (or no 瞬间) in {path}")

    msg = (root / "lib/i18n/messages.ts").read_text(encoding="utf-8")
    if 'moments: "动态"' not in msg or 'title: "动态"' not in msg:
        raise SystemExit("FAIL: Chinese nav/title not 动态")
    if 'moments: "瞬间"' in msg or 'title: "瞬间"' in msg:
        raise SystemExit("FAIL: residual 瞬间 user-facing copy in messages.ts")
    print("OK Chinese Tab label is 动态 (3rd when coach hidden)")


if __name__ == "__main__":
    main()
