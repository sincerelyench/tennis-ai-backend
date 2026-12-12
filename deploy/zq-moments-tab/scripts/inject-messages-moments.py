#!/usr/bin/env python3
"""
ZQ-203: add nav.moments + moments.* i18n keys (en + zh). Idempotent.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

MARK = "ZQ-203 moments-tab"

EN_MOMENTS = '''
    // ''' + MARK + '''
    moments: {
      title: "Moments",
      cityLabel: "City",
      loading: "Loading…",
      loadError: "Could not load moments",
      retry: "Retry",
      empty: "No summaries or clips in {city} yet.",
      kindSummary: "Summary",
      kindHighlight: "Highlight",
      vs: "{a} vs {b}",
      winner: "Winner {name}",
      openClip: "Open clip",
    },'''

ZH_MOMENTS = '''
    // ''' + MARK + '''
    moments: {
      title: "瞬间",
      cityLabel: "城市",
      loading: "加载中…",
      loadError: "加载失败",
      retry: "重试",
      empty: "{city}暂无综述或精彩片段。",
      kindSummary: "综述",
      kindHighlight: "精彩片段",
      vs: "{a} 对阵 {b}",
      winner: "胜者 {name}",
      openClip: "打开片段",
    },'''


def patch_nav(text: str, lang: str) -> str:
    """Add moments into nav: { ... } blocks."""
    key = 'moments: "Moments"' if lang == "en" else 'moments: "瞬间"'
    if "moments:" in text and "nav.moments" not in text:
        # already may have moments nested; still need nav.moments key
        pass
    # Match nav object that has ladder
    def repl(m: re.Match[str]) -> str:
        body = m.group(0)
        if "moments:" in body:
            return body
        # insert after ladder
        if lang == "en":
            return body.replace(
                'ladder: "Ladder"',
                'ladder: "Ladder", moments: "Moments"',
                1,
            )
        return body.replace(
            'ladder: "排行榜"',
            'ladder: "排行榜", moments: "瞬间"',
            1,
        )

    # Two nav blocks (en then zh)
    out = text
    pattern = re.compile(r"nav:\s*\{[^{}]*ladder:[^{}]*\}")
    matches = list(pattern.finditer(out))
    if not matches:
        raise SystemExit(f"FAIL: nav block with ladder not found ({lang})")
    # Apply to all matches that look like the target language
    for m in reversed(matches):
        body = m.group(0)
        is_zh = "排行榜" in body or "约球" in body
        is_en = "Ladder" in body or "Play" in body
        if lang == "zh" and not is_zh:
            continue
        if lang == "en" and not is_en:
            continue
        out = out[: m.start()] + repl(m) + out[m.end() :]
    return out


def ensure_moments_block(text: str, lang: str) -> str:
    block = EN_MOMENTS if lang == "en" else ZH_MOMENTS
    marker = 'title: "Moments"' if lang == "en" else 'title: "瞬间"'
    if marker in text and "kindHighlight" in text:
        # Locale-specific block already present
        return text
    matches = list(re.finditer(r"\n    friends:\s*\{", text))
    if not matches:
        raise SystemExit(f"FAIL: friends block not found ({lang})")
    # en = first friends; zh = last friends (under zh: root)
    idx = matches[0].start() if lang == "en" else matches[-1].start()
    before = text[max(0, idx - 240) : idx]
    if marker in before:
        return text
    return text[:idx] + "\n" + block + text[idx:]


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("usage: inject-messages-moments.py <messages.ts>")
    path = Path(sys.argv[1])
    text = path.read_text(encoding="utf-8")
    text = patch_nav(text, "en")
    text = patch_nav(text, "zh")
    text = ensure_moments_block(text, "en")
    text = ensure_moments_block(text, "zh")
    path.write_text(text, encoding="utf-8")
    print(f"OK injected moments i18n into {path}")


if __name__ == "__main__":
    main()
