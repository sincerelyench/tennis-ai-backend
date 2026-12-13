#!/usr/bin/env python3
"""ZQ-206: invalidate ladder response cache after score confirm / points apply."""
from __future__ import annotations

import re
import sys
from pathlib import Path

MARK = "ZQ-206 ladder-cache invalidate"


def inject_match_scores(path: Path) -> None:
    text = path.read_text(encoding="utf-8")
    if MARK in text and "invalidateLadderResponseCache" in text:
        print(f"OK already: {path}")
        return

    if "invalidateLadderResponseCache" not in text:
        # Prefer next to other local imports
        m = re.search(r'(import\s+\{[^}]+\}\s+from\s+"@/lib/apply-ladder-points";\s*)', text)
        if m:
            insert = (
                m.group(1)
                + f'import {{ invalidateLadderResponseCache }} from "@/lib/ladder-response-cache"; // {MARK}\n'
            )
            text = text[: m.start()] + insert + text[m.end() :]
        else:
            # fallback: after first @/lib import block
            m2 = re.search(r'(from "@/lib/[^"]+";\n)', text)
            if not m2:
                raise SystemExit(f"FAIL: no @/lib import in {path}")
            text = (
                text[: m2.end()]
                + f'import {{ invalidateLadderResponseCache }} from "@/lib/ladder-response-cache"; // {MARK}\n'
                + text[m2.end() :]
            )

    # Call after successful confirm paths that already call applyLadderPointsAfterConfirm
    # NOTE: use normal " quotes in replacement — \" would be written into TS source.
    inv_line = f'invalidateLadderResponseCache("score-confirm"); // {MARK}\n    '
    patterns = [
        (
            r"(applyLadderPointsAfterConfirm\([^;]+;\s*)",
            r"\1" + inv_line,
        ),
    ]
    changed = False
    for pat, repl in patterns:
        new_text, n = re.subn(pat, repl, text, count=0)
        if n:
            text = new_text
            changed = True
            print(f"  injected after applyLadderPointsAfterConfirm x{n}")

    # Also after status flips to confirmed without going through that helper name
    if 'invalidateLadderResponseCache("score-confirm")' not in text:
        # Look for common confirm success marker
        m = re.search(
            r"(status:\s*[\"']confirmed[\"'][\s\S]{0,200}?return\s+)",
            text,
        )
        if m and "invalidateLadderResponseCache" not in m.group(0):
            text = (
                text[: m.start()]
                + m.group(1)
                + f'invalidateLadderResponseCache("score-confirm"); // {MARK}\n    '
                + text[m.end() :]
            )
            changed = True
            print("  injected near confirmed status return")

    if not changed and "invalidateLadderResponseCache" not in text:
        raise SystemExit(f"FAIL: could not find confirm hook points in {path}")

    path.write_text(text, encoding="utf-8")
    print(f"OK {path}")


def inject_apply_points(path: Path) -> None:
    if not path.is_file():
        print(f"SKIP missing {path}")
        return
    text = path.read_text(encoding="utf-8")
    if MARK in text and "invalidateLadderResponseCache" in text:
        print(f"OK already: {path}")
        return

    if "invalidateLadderResponseCache" not in text:
        text = (
            'import { invalidateLadderResponseCache } from "@/lib/ladder-response-cache"; '
            f"// {MARK}\n"
            + text
        )

    # After setUserPoints / applyUserPointsDelta success returns
    if "invalidateLadderResponseCache(" not in text.split("export async function")[0]:
        # inject at end of applyLadderPointsAfterConfirm before return { applied: true
        m = re.search(
            r"(return\s*\{\s*applied:\s*true)",
            text,
        )
        if m:
            text = (
                text[: m.start()]
                + f'invalidateLadderResponseCache("points-apply"); // {MARK}\n  '
                + m.group(1)
                + text[m.end() :]
            )
            print("  injected before applied:true return")
        else:
            print("  WARN: applied:true return not found; import only")

    path.write_text(text, encoding="utf-8")
    print(f"OK {path}")


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit(
            "usage: inject-invalidate-on-confirm.py <ROOT>\n"
            "  ROOT/lib/match-scores.ts and ROOT/lib/apply-ladder-points.ts"
        )
    root = Path(sys.argv[1])
    inject_match_scores(root / "lib" / "match-scores.ts")
    inject_apply_points(root / "lib" / "apply-ladder-points.ts")


if __name__ == "__main__":
    main()
