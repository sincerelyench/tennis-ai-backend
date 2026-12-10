#!/usr/bin/env python3
"""
ZQ-197: Fix ladder/friends 约球 interrupted by WeChat subscribe.

Surgical patch of live friends-view.tsx (do NOT replace whole file).

Changes:
1. Import pending-invite helpers + requestSubscribeAfterInvite.
2. Remove / neutralize requestSubscribeBeforeInvite() before POST intros.
3. Save pendingInvite before send; mark sent + optional after-subscribe.
4. On mount, resume pending invite (re-send if needed, restore UI).

Idempotent.
"""
from __future__ import annotations

import pathlib
import sys

MARK = "ZQ-197 ladder-invite-subscribe-resume"

IMPORT_OLD = (
    'import {\n'
    "  isWeChatMiniProgram,\n"
    "  requestSubscribeBeforeInvite,\n"
    "  requestSubscribeBeforeMessage,\n"
    "  requestSubscribeBeforeScore,\n"
    '} from "@/lib/mp-subscribe-client";\n'
)

IMPORT_NEW = (
    'import {\n'
    "  clearPendingInvite,\n"
    "  currentAppPath,\n"
    "  isWeChatMiniProgram,\n"
    "  loadPendingInvite,\n"
    "  markPendingInviteSent,\n"
    "  requestSubscribeAfterInvite,\n"
    "  requestSubscribeBeforeInvite,\n"
    "  requestSubscribeBeforeMessage,\n"
    "  requestSubscribeBeforeScore,\n"
    "  savePendingInvite,\n"
    '} from "@/lib/mp-subscribe-client";\n'
)

RESUME_EFFECT = f'''
  // {MARK}: after subscribe sheet (or cold return), finish/restore 约球
  useEffect(() => {{
    if (!session?.phone) return;
    const pending = loadPendingInvite();
    if (!pending) return;
    if (pending.sent) {{
      setMatched({{
        id: pending.buddyId,
        name: pending.buddyName,
        cityId: pending.cityId || cityId,
        ntrp: selfLevel,
        rating: selfUtr,
        rank: 0,
        wins: 0,
        losses: 0,
        score: selfUtr,
        utrDelta: 0,
        levelDelta: 0,
        sameCity: true,
        reasonKey: "sameCityOk",
        projected: false,
      }});
      setMatchPhase("found");
      clearPendingInvite();
      return;
    }}
    void (async () => {{
      await openIntroWithBuddy(
        {{ id: pending.buddyId, name: pending.buddyName }},
        pending.kind,
        pending.openIntro,
      );
    }})();
    // openIntroWithBuddy is stable enough for one-shot resume
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }}, [session?.phone]);
'''


def ensure_import(src: str) -> str:
    if "requestSubscribeAfterInvite" in src and "savePendingInvite" in src:
        return src
    if IMPORT_OLD in src:
        return src.replace(IMPORT_OLD, IMPORT_NEW, 1)
    if 'from "@/lib/mp-subscribe-client"' in src:
        # Partial import — replace the whole import block
        import re

        return re.sub(
            r'import \{[^}]*\} from "@/lib/mp-subscribe-client";\n',
            IMPORT_NEW,
            src,
            count=1,
            flags=re.S,
        )
    needle = 'import { useI18n } from "@/components/i18n-provider";\n'
    if needle in src:
        return src.replace(needle, needle + IMPORT_NEW, 1)
    if src.startswith('"use client"'):
        parts = src.split("\n", 2)
        if len(parts) >= 2:
            return parts[0] + "\n\n" + IMPORT_NEW + (parts[2] if len(parts) > 2 else "")
    return IMPORT_NEW + "\n" + src


def neutralize_before_invite(src: str) -> str:
    """Remove fire-and-forget before-invite navigate that drops the modal."""
    patterns = [
        (
            f"      // ZQ-150 wechat-subscribe\n"
            f"      if (isWeChatMiniProgram()) requestSubscribeBeforeInvite();\n",
            f"      // {MARK}: subscribe AFTER invite (see success path); before-nav removed\n",
        ),
        (
            "      if (isWeChatMiniProgram()) requestSubscribeBeforeInvite();\n",
            f"      // {MARK}: subscribe AFTER invite; before-nav removed\n",
        ),
        (
            "      if (isWeChatMiniProgram()) {\n"
            "        requestSubscribeBeforeInvite();\n"
            "      }\n",
            f"      // {MARK}: subscribe AFTER invite; before-nav removed\n",
        ),
    ]
    for old, new in patterns:
        if old in src:
            src = src.replace(old, new, 1)
            print("  neutralized requestSubscribeBeforeInvite before POST")
            return src
    print("  note: no before-invite call found (ok if never injected)")
    return src


def inject_pending_save(src: str) -> str:
    if f"savePendingInvite" in src and MARK in src and "buddyId: buddy.id" in src:
        # likely already patched
        if "savePendingInvite({" in src:
            print("  skip pending-save (already present)")
            return src

    old = (
        '  async function openIntroWithBuddy(\n'
        '    buddy: { id: string; name: string },\n'
        '    kind: "match" | "challenge",\n'
        "    openIntro: boolean,\n"
        "  ) {\n"
        "    const body = introBodyForLocale(locale);\n"
        "    setIntroBusy(true);\n"
        "    try {\n"
    )
    new = (
        '  async function openIntroWithBuddy(\n'
        '    buddy: { id: string; name: string },\n'
        '    kind: "match" | "challenge",\n'
        "    openIntro: boolean,\n"
        "  ) {\n"
        "    const body = introBodyForLocale(locale);\n"
        "    setIntroBusy(true);\n"
        f"    // {MARK}\n"
        "    savePendingInvite({\n"
        "      buddyId: buddy.id,\n"
        "      buddyName: buddy.name,\n"
        "      kind,\n"
        "      openIntro,\n"
        "      cityId,\n"
        '      surface: currentAppPath().includes("/ladder") ? "ladder" : "match",\n'
        '      step: "send",\n'
        "      sent: false,\n"
        "      createdAt: Date.now(),\n"
        "    });\n"
        "    try {\n"
    )
    if old not in src:
        print("  warn: openIntroWithBuddy anchor not found", file=sys.stderr)
        return src
    print("  inject pendingInvite save at openIntroWithBuddy start")
    return src.replace(old, new, 1)


def inject_after_success(src: str) -> str:
    """After API success sets matchPhase found, mark sent + optional subscribe."""
    if "requestSubscribeAfterInvite" in src and "markPendingInviteSent" in src:
        print("  skip after-success (already present)")
        return src

    # API success path
    old_api = (
        "      if (res.ok && data.intro) {\n"
        "        setActiveIntro(data.intro);\n"
        '        setMatchPhase("found");\n'
        "        await refreshIntros();\n"
        "        setIntroBusy(false);\n"
        "        return data.intro;\n"
        "      }\n"
    )
    new_api = (
        "      if (res.ok && data.intro) {\n"
        "        setActiveIntro(data.intro);\n"
        '        setMatchPhase("found");\n'
        "        await refreshIntros();\n"
        f"        // {MARK}\n"
        '        markPendingInviteSent({ step: "found" });\n'
        "        if (isWeChatMiniProgram()) {\n"
        "          requestSubscribeAfterInvite({ next: currentAppPath() });\n"
        "        } else {\n"
        "          clearPendingInvite();\n"
        "        }\n"
        "        setIntroBusy(false);\n"
        "        return data.intro;\n"
        "      }\n"
    )
    if old_api in src:
        src = src.replace(old_api, new_api, 1)
        print("  inject after-success on API path")
    else:
        print("  warn: API success anchor not found", file=sys.stderr)

    # Local fallback path (offline)
    old_local = (
        "    persistLocalIntros([local, ...loadLocalIntros().filter((row) => row.buddyId !== buddy.id)].slice(0, 40));\n"
        "    setActiveIntro(local);\n"
        '    setMatchPhase("found");\n'
        "    setIntroBusy(false);\n"
        "    return local;\n"
        "  }\n"
    )
    new_local = (
        "    persistLocalIntros([local, ...loadLocalIntros().filter((row) => row.buddyId !== buddy.id)].slice(0, 40));\n"
        "    setActiveIntro(local);\n"
        '    setMatchPhase("found");\n'
        f"    // {MARK}\n"
        '    markPendingInviteSent({ step: "found" });\n'
        "    if (isWeChatMiniProgram()) {\n"
        "      requestSubscribeAfterInvite({ next: currentAppPath() });\n"
        "    } else {\n"
        "      clearPendingInvite();\n"
        "    }\n"
        "    setIntroBusy(false);\n"
        "    return local;\n"
        "  }\n"
    )
    if old_local in src:
        src = src.replace(old_local, new_local, 1)
        print("  inject after-success on local fallback path")
    else:
        print("  warn: local fallback anchor not found", file=sys.stderr)

    return src


def inject_resume_effect(src: str) -> str:
    if MARK in src and "loadPendingInvite()" in src and "after subscribe sheet" in src:
        print("  skip resume effect (already present)")
        return src

    # Place after first useEffect that depends on session — or before openIntroWithBuddy
    anchor = "  async function openIntroWithBuddy(\n"
    if anchor not in src:
        print("  warn: cannot place resume effect", file=sys.stderr)
        return src
    print("  inject resume useEffect before openIntroWithBuddy")
    return src.replace(anchor, RESUME_EFFECT + "\n" + anchor, 1)


def main() -> int:
    if len(sys.argv) < 2:
        print(
            "usage: inject-friends-invite-resume.py /opt/tennis-ai/components/friends-view.tsx",
            file=sys.stderr,
        )
        return 2
    path = pathlib.Path(sys.argv[1])
    if not path.is_file():
        print(f"skip: missing {path}")
        return 0

    src = path.read_text(encoding="utf-8")
    if (
        "requestSubscribeAfterInvite" in src
        and "savePendingInvite" in src
        and "loadPendingInvite()" in src
        and "before-nav removed" in src
    ):
        print("friends-view already ZQ-197 patched")
        return 0

    src = ensure_import(src)
    src = neutralize_before_invite(src)
    src = inject_pending_save(src)
    src = inject_after_success(src)
    src = inject_resume_effect(src)

    path.write_text(src, encoding="utf-8")
    print(f"patched {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
