#!/usr/bin/env python3
"""ZQ-206: when SSR already seeded ladder rows, defer client refreshLadder.

ZQ-207 / ZQ-209: defer is ONE-SHOT (first paint only). Re-running this effect
on ladderSort / city / format must refresh immediately — forever-defer made
「评分」/「积分」 column headers look broken (header active, rows stuck ~2.5s).
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

MARK = "ZQ-206 defer-ssr-refetch"
MARK_ONESHOT = "ZQ-209 one-shot-ssr-defer"
MARK_ONESHOT_LEGACY = "ZQ-207 one-shot-ssr-defer"

REF_SNIPPET = (
    "  // ZQ-209: one-shot SSR defer guard (shared with points-column-sort kit)\n"
    "  const ladderSsrDeferDoneRef = useRef(false);\n"
)


def oneshot_body(with_city_matches: bool) -> str:
    cm_seeded = "      void refreshCityMatches();\n" if with_city_matches else ""
    cm_else = "    void refreshCityMatches();\n" if with_city_matches else ""
    return (
        "    if (!cityReady) return;\n"
        f"    // {MARK} / {MARK_ONESHOT}: SSR HTML already has rows — defer ONLY first paint.\n"
        "    const seeded =\n"
        "      Array.isArray(initialLadderRows) && initialLadderRows.length > 0;\n"
        "    const firstPaint = !ladderSsrDeferDoneRef.current;\n"
        "    if (seeded && firstPaint) {\n"
        "      ladderSsrDeferDoneRef.current = true;\n"
        "      const t = window.setTimeout(() => {\n"
        "        void refreshLadder();\n"
        "      }, 2500);\n"
        f"{cm_seeded}"
        "      return () => window.clearTimeout(t);\n"
        "    }\n"
        "    ladderSsrDeferDoneRef.current = true;\n"
        "    void refreshLadder();\n"
        f"{cm_else}"
    )


def ensure_useref_import(src: str) -> str:
    m = re.search(r'import\s*\{([^}]+)\}\s*from\s*["\']react["\']', src)
    if not m:
        raise SystemExit("inject-defer-ssr-refetch: react import not found")
    if "useRef" in m.group(1):
        return src
    return src[: m.end(1)] + ", useRef" + src[m.end(1) :]


def inject_ref(src: str) -> str:
    if "const ladderSsrDeferDoneRef = useRef" in src:
        return src
    m = re.search(
        r"const \[ladderSort, setLadderSort\] = useState(?:<[^>]+>)?\(\"points\"\);\n",
        src,
    )
    if m:
        return src[: m.end()] + REF_SNIPPET + src[m.end() :]
    m = re.search(
        r'const \[format, setFormat\] = useState(?:<[^>]+>)?\("singles"\);\n',
        src,
    )
    if not m:
        raise SystemExit("inject-defer-ssr-refetch: format state not found for ref inject")
    return src[: m.end()] + REF_SNIPPET + src[m.end() :]


def patch(path: Path) -> None:
    text = path.read_text(encoding="utf-8")
    if (
        (MARK_ONESHOT in text or MARK_ONESHOT_LEGACY in text)
        and "ladderSsrDeferDoneRef" in text
        and "firstPaint" in text
    ):
        print(f"OK already one-shot: {path}")
        return

    text = ensure_useref_import(text)
    text = inject_ref(text)

    # Live nested if (cityReady) { if (seeded) ... }
    pat_live_nested = re.compile(
        r"useEffect\(\(\)\s*=>\s*\{\s*"
        r"if\s*\(cityReady\)\s*\{\s*"
        r"if\s*\(\s*Array\.isArray\(initialLadderRows\)\s*&&\s*initialLadderRows\.length\s*>\s*0\s*\)\s*\{\s*"
        r"const t\s*=\s*window\.setTimeout\(\(\)\s*=>\s*\{\s*"
        r"void\s+refreshLadder\(\);\s*"
        r"\}\s*,\s*2500\);\s*"
        r"(?:void\s+refreshCityMatches\(\);\s*)?"
        r"return\s*(?:\(\s*void\s+refreshCityMatches\(\)\s*,\s*)?\(\)\s*=>\s*window\.clearTimeout\(t\)\s*\)?\s*;\s*"
        r"\}\s*"
        r"void\s+refreshLadder\(\);\s*"
        r"(?:void\s+refreshCityMatches\(\);\s*)?"
        r"\}\s*"
        r"\}\s*,\s*\["
        r"([^\]]+)"
        r"\]\s*\);",
        re.MULTILINE,
    )
    m = pat_live_nested.search(text)
    if m:
        deps = m.group(1)
        body = oneshot_body(with_city_matches=True)
        new_text = text[: m.start()] + f"useEffect(() => {{\n{body}  }}, [{deps}]);" + text[m.end() :]
        path.write_text(new_text, encoding="utf-8")
        print(f"OK one-shot deferred SSR refetch (live-nested) in {path}")
        return

    # Upgrade forever-defer or plain effect (early-return style)
    pat = re.compile(
        r"useEffect\(\(\)\s*=>\s*\{\s*"
        r"if\s*\(!cityReady\)\s*return;\s*"
        r"(?:void\s+refreshCityMatches\(\);\s*)?"
        r"(?://"
        + re.escape(MARK)
        + r"[^\n]*\n\s*)?"
        r"(?:const seeded\s*=\s*"
        r"Array\.isArray\(initialLadderRows\)\s*&&\s*initialLadderRows\.length\s*>\s*0;\s*"
        r"if\s*\(seeded\)\s*\{\s*"
        r"const t\s*=\s*window\.setTimeout\(\(\)\s*=>\s*\{\s*"
        r"void\s+refreshLadder\(\);\s*"
        r"\}\s*,\s*2500\);\s*"
        r"(?:void\s+refreshCityMatches\(\);\s*)?"
        r"return\s*\(\)\s*=>\s*window\.clearTimeout\(t\);\s*"
        r"\}\s*)?"
        r"void\s+refreshLadder\(\);\s*"
        r"(?:void\s+refreshCityMatches\(\);\s*)?"
        r"\}\s*,\s*\["
        r"([^\]]+)"
        r"\]\s*\);",
        re.MULTILINE,
    )

    def repl(m: re.Match[str]) -> str:
        deps = m.group(1)
        had_cm = "void refreshCityMatches()" in m.group(0)
        return "useEffect(() => {\n" + oneshot_body(had_cm) + f"  }}, [{deps}]);"

    new_text, n = pat.subn(repl, text, count=1)
    if n != 1:
        raise SystemExit(
            f"FAIL: refreshLadder cityReady effect not found uniquely in {path} (n={n})"
        )
    if MARK_ONESHOT not in new_text:
        raise SystemExit("FAIL: one-shot mark missing after patch")
    path.write_text(new_text, encoding="utf-8")
    print(f"OK one-shot deferred SSR refetch in {path}")


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("usage: inject-defer-ssr-refetch.py <friends-view.tsx>")
    patch(Path(sys.argv[1]))


if __name__ == "__main__":
    main()
