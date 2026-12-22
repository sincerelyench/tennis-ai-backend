#!/usr/bin/env python3
"""ZQ-211: strip guest/login/profile coach copy while Coach tab is hidden."""
from __future__ import annotations

import sys
from pathlib import Path

REPLACEMENTS = [
    (
        "多打球、约对手、看排名、找教练——让我们大家一起涨球。",
        "多打球、约对手、看排名——让我们大家一起涨球。",
    ),
    (
        "多打球、约对手、看排名、找教练——让我们大家一起涨球乐。",
        "多打球、约对手、看排名——让我们大家一起涨球。",
    ),
    ("AI 教练与真实网络教练", "看比赛动态"),
    (
        "日常训练有疑问，可获 AI 教练与真实网络教练指导。",
        "混排比赛综述与比赛视频，可按城市浏览。",
    ),
    (
        "日常训练有疑问或拍下动作，可获 AI 教练与真实网络教练指导。",
        "混排比赛综述与比赛视频，可按城市浏览。",
    ),
    (
        "Play more, find rivals, track your rank, and get coaching — let's all level up together.",
        "Play more, find rivals, and track your rank — let's all level up together.",
    ),
    ("AI coach and real network coaches", "Match highlights"),
    (
        "Ask questions in daily training and get guidance from the AI coach and real network coaches.",
        "Browse match recaps and videos by city.",
    ),
    (
        "作用于整个应用。教练备注与分析原文保持不变。",
        "作用于整个应用。",
    ),
    (
        "Applies to the whole app. Coach notes and analysis text stay as written.",
        "Applies to the whole app.",
    ),
    ("显示名（球友/教练可见）", "显示名（球友可见）"),
    ("Display name (visible to friends/coaches)", "Display name (visible to friends)"),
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
