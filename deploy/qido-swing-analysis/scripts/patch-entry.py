#!/usr/bin/env python3
"""Insert the swing-analysis entry and allow /analysis/swing. Idempotent."""
from __future__ import annotations

import sys
from pathlib import Path

CARD = """        <Link
          href="/analysis/swing"
          data-coach-swing-entry="true"
          data-zq="184"
          className="mb-3 block rounded-xl border border-border bg-card px-4 py-4 no-underline transition hover:bg-muted/40"
        >
          <p className="text-base font-extrabold text-foreground">
            {zh ? "挥拍测评" : "Swing assessment"}
          </p>
          <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
            {zh
              ? "上传侧面录像（背面可选），看六维分数、骨骼视频和教练点评。"
              : "Upload a side view (back view optional) for six scores, a skeleton video, and coach notes."}
          </p>
          <p className="mt-3 text-sm font-semibold text-primary">
            {zh ? "开始测评 →" : "Start assessment →"}
          </p>
        </Link>
"""

SWING_CONST = """  const allowSwing =
    pathname === "/analysis/swing" || pathname.startsWith("/analysis/swing/");
"""


def patch_coach(path: Path) -> None:
    text = path.read_text(encoding="utf-8")
    if 'data-coach-swing-entry="true"' in text:
        print(f"coach-view already linked: {path}")
        return
    needle = 'data-coach-video-subtabs="true"'
    idx = text.find(needle)
    if idx < 0:
        raise SystemExit(f"coach-view has no video subtabs marker: {path}")
    div = text.rfind("<div", 0, idx)
    if div < 0:
        raise SystemExit(f"coach-view video subtabs div not found: {path}")
    path.write_text(text[:div] + CARD + "\n" + text[div:], encoding="utf-8")
    print(f"coach-view swing entry inserted: {path}")


def patch_layout(path: Path, fallback: Path) -> None:
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(fallback.read_text(encoding="utf-8"), encoding="utf-8")
        print(f"analysis layout created from fallback: {path}")
        return
    text = path.read_text(encoding="utf-8")
    if 'pathname.startsWith("/analysis/swing/")' in text:
        print(f"analysis layout already allows swing: {path}")
        return
    if "const allowMatch" not in text or "SHOW_ANALYSIS_TAB || allowMatch" not in text:
        raise SystemExit(f"analysis layout shape changed, refuse to overwrite: {path}")
    anchor = 'pathname.startsWith("/analysis/match/");'
    at = text.find(anchor)
    if at < 0:
        raise SystemExit(f"allowMatch line missing: {path}")
    insert_at = at + len(anchor)
    text = text[:insert_at] + "\n" + SWING_CONST + text[insert_at:]
    text = text.replace("if (allowMatch) return;", "if (allowMatch || allowSwing) return;", 1)
    text = text.replace(
        "if (SHOW_ANALYSIS_TAB || allowMatch)",
        "if (SHOW_ANALYSIS_TAB || allowMatch || allowSwing)",
        1,
    )
    text = text.replace(
        "[SHOW_ANALYSIS_TAB, allowMatch, router]",
        "[SHOW_ANALYSIS_TAB, allowMatch, allowSwing, router]",
        1,
    )
    path.write_text(text, encoding="utf-8")
    print(f"analysis layout allows /analysis/swing: {path}")


def main() -> None:
    if len(sys.argv) != 3:
        raise SystemExit("usage: patch-entry.py ROOT FALLBACK_LAYOUT")
    root = Path(sys.argv[1])
    fallback = Path(sys.argv[2])
    coach = root / "components" / "coach-view.tsx"
    layout = root / "app" / "(main)" / "analysis" / "layout.tsx"
    if not coach.exists():
        raise SystemExit(f"missing {coach}")
    patch_coach(coach)
    patch_layout(layout, fallback)


if __name__ == "__main__":
    main()
