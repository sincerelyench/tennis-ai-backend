#!/usr/bin/env python3
"""ZQ-211: strip leftover coach-page copy while Coach tab is hidden.

Keep the login onboarding four selling points, including 找教练 and
AI 教练与真实网络教练. Keep profile visibility copy such as 球友/教练可见.
"""
from __future__ import annotations

import sys
from pathlib import Path

REPLACEMENTS = [
    (
        "涨球乐：视频分析、AI 教练、训练计划与约球，一站完成。",
        "涨球乐：约球、排行榜与动态。",
    ),
    ("访客模式 · 排行榜与教练介绍", "访客模式 · 排行榜"),
    (
        "访客可以浏览排行榜和教练介绍；发起约球、查看「我的」需微信登录并同意隐私政策。",
        "访客可以浏览排行榜和动态。",
    ),
    ("访客模式 · AI 教练", "访客模式 · 排行榜"),
    (
        "涨球乐访客 AI 教练：可直接提问或上传挥拍视频做动作分析，内容不保存，微信登录后可留存。",
        "涨球乐排行榜。",
    ),
    ("视频分析与教练辅导", "约球、排行榜与动态"),
    ("教练与 AI 建议", "比赛动态"),
    (
        "向真实教练留言请教，或用 AI 问答解决训练疑问。",
        "看同城比赛综述与比赛视频。",
    ),
]

SKIP_DIR_NAMES = {
    "node_modules",
    ".next",
    ".git",
    "coverage",
}


def skip_path(path: Path) -> bool:
    for part in path.parts:
        if part in SKIP_DIR_NAMES or part.startswith(".next"):
            return True
        if "backup" in part.lower() or part.startswith(".zq-"):
            return True
    return False


def iter_files(root: Path):
    for path in root.rglob("*"):
        if not path.is_file():
            continue
        if skip_path(path):
            continue
        if path.suffix.lower() not in {
            ".ts",
            ".tsx",
            ".js",
            ".jsx",
            ".json",
            ".html",
            ".wxml",
            ".md",
        }:
            continue
        yield path


def main() -> int:
    root = Path(sys.argv[1] if len(sys.argv) > 1 else "/opt/tennis-ai")
    if not root.exists():
        print("FAIL: missing", root)
        return 1
    changed = 0
    for path in iter_files(root):
        try:
            text = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        orig = text
        for old, new in REPLACEMENTS:
            if old in text:
                text = text.replace(old, new)
        if text != orig:
            path.write_text(text, encoding="utf-8")
            changed += 1
            print("patched", path)
    print(f"OK copy patch files={changed}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
