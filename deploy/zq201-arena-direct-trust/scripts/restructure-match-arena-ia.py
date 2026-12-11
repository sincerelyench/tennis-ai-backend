#!/usr/bin/env python3
"""ZQ-201 IA: 匹配|擂台 as full sub-tabs — match keeps results; arena = 摆擂 + public board."""
from __future__ import annotations

import pathlib
import re
import sys

MARKER = "ZQ-201-ia-tabs"


def replace_once(text: str, old: str, new: str, label: str) -> str:
    if old not in text:
        raise SystemExit(f"missing anchor: {label}")
    return text.replace(old, new, 1)


def main() -> None:
    path = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "")
    if not path.is_file():
        raise SystemExit("usage: restructure-match-arena-ia.py <friends-view.tsx>")
    text = path.read_text(encoding="utf-8")
    if MARKER in text:
        print(f"already restructured: {path}")
        return
    if "ZQ-201-arena-state" not in text or "data-match-submode-tabs" not in text:
        raise SystemExit("ZQ-201 arena inject required first")

    # 1) Expand arena list state
    old_state = """  const [arenaOpenList, setArenaOpenList] = useState<MatchIntroRow[]>([]);
  const [arenaBusy, setArenaBusy] = useState(false);
  const [arenaNote, setArenaNote] = useState("");
  // ZQ-201-arena-state
"""
    new_state = """  const [arenaMine, setArenaMine] = useState<MatchIntroRow[]>([]);
  const [arenaUpcoming, setArenaUpcoming] = useState<MatchIntroRow[]>([]);
  const [arenaOpenList, setArenaOpenList] = useState<MatchIntroRow[]>([]);
  const [arenaLive, setArenaLive] = useState<MatchIntroRow[]>([]);
  const [arenaEnded, setArenaEnded] = useState<MatchIntroRow[]>([]);
  const [arenaBusy, setArenaBusy] = useState(false);
  const [arenaNote, setArenaNote] = useState("");
  // ZQ-201-arena-state
  // """ + MARKER + """
"""
    text = replace_once(text, old_state, new_state, "arena state")

    # 2) Replace refreshArenaOpen body to load full board
    old_refresh = """  async function refreshArenaOpen() {
    if (!session.phone || !cityId) {
      setArenaOpenList([]);
      return;
    }
    try {
      const res = await fetch(
        `/tennis/api/friends/arena?cityId=${encodeURIComponent(cityId)}`,
        { credentials: "include" },
      );
      const data = (await res.json()) as { open?: MatchIntroRow[]; error?: string };
      if (!res.ok) {
        setArenaOpenList([]);
        return;
      }
      setArenaOpenList(Array.isArray(data.open) ? data.open : []);
    } catch {
      setArenaOpenList([]);
    }
  }
"""
    new_refresh = """  async function refreshArenaOpen() {
    if (!session.phone || !cityId) {
      setArenaMine([]);
      setArenaUpcoming([]);
      setArenaOpenList([]);
      setArenaLive([]);
      setArenaEnded([]);
      return;
    }
    try {
      const res = await fetch(
        `/tennis/api/friends/arena?cityId=${encodeURIComponent(cityId)}`,
        { credentials: "include" },
      );
      const data = (await res.json()) as {
        mine?: MatchIntroRow[];
        upcoming?: MatchIntroRow[];
        open?: MatchIntroRow[];
        openEligible?: MatchIntroRow[];
        live?: MatchIntroRow[];
        ended?: MatchIntroRow[];
        error?: string;
      };
      if (!res.ok) {
        setArenaMine([]);
        setArenaUpcoming([]);
        setArenaOpenList([]);
        setArenaLive([]);
        setArenaEnded([]);
        return;
      }
      setArenaMine(Array.isArray(data.mine) ? data.mine : []);
      setArenaUpcoming(Array.isArray(data.upcoming) ? data.upcoming : []);
      // 看板分区用全员可见 open/upcoming；应战按钮在行内按 openArena && !iAmFrom 显示
      setArenaOpenList(Array.isArray(data.open) ? data.open : []);
      setArenaLive(Array.isArray(data.live) ? data.live : []);
      setArenaEnded(Array.isArray(data.ended) ? data.ended : []);
    } catch {
      setArenaMine([]);
      setArenaUpcoming([]);
      setArenaOpenList([]);
      setArenaLive([]);
      setArenaEnded([]);
    }
  }
"""
    text = replace_once(text, old_refresh, new_refresh, "refreshArenaOpen")

    # 3) Replace myOpenArenas + arenaBlock through helpers marker
    m = re.search(
        r"  const myOpenArenas = sentPending\.filter\(\(row\) => row\.kind === \"arena\" && row\.openArena\);\n\n"
        r"  const arenaBlock = \([\s\S]*?\n  \);\n"
        r"  // ZQ-201-arena-helpers\n",
        text,
    )
    if not m:
        raise SystemExit("arenaBlock block not found")

    arena_block = r'''  function formatArenaWhen(iso?: string | null) {
    if (!iso) return "";
    try {
      return new Date(iso).toLocaleString(locale === "zh" ? "zh-CN" : "en", {
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return "";
    }
  }

  function arenaRowMeta(row: MatchIntroRow) {
    const level =
      typeof row.levelMin === "number" && typeof row.levelMax === "number"
        ? `${row.levelMin.toFixed(1)}–${row.levelMax.toFixed(1)}`
        : "";
    const when = formatArenaWhen(row.startsAt);
    const venue = String(row.venueNote || "").trim();
    return [level, when, venue].filter(Boolean).join(" · ");
  }

  const arenaBoardEmpty =
    arenaUpcoming.length + arenaOpenList.length + arenaLive.length + arenaEnded.length === 0 &&
    arenaMine.length === 0;

  const arenaBlock = (
    <div className="space-y-6" data-arena-panel="true">
      <section className="space-y-3" data-arena-host="true" aria-label={t("friends.arenaHostTitle")}>
        <div>
          <h2 className="text-sm font-semibold text-foreground">{t("friends.arenaHostTitle")}</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground" data-arena-host-hint="true">
            {t("friends.arenaHostHint")}
          </p>
        </div>
        <div className="space-y-3 rounded-lg border border-border bg-card p-4">
          <div className="space-y-1">
            <label htmlFor="arena-starts-at" className="text-[11px] font-medium text-muted-foreground">
              {t("friends.arenaStartTime")}
            </label>
            <input
              id="arena-starts-at"
              type="datetime-local"
              data-arena-starts-at="true"
              value={arenaStartsAt}
              onChange={(e) => setArenaStartsAt(e.target.value)}
              className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label htmlFor="arena-level-min" className="text-[11px] font-medium text-muted-foreground">
                {t("friends.arenaLevelMin")}
              </label>
              <select
                id="arena-level-min"
                data-arena-level-min="true"
                value={String(arenaLevelMin)}
                onChange={(e) => setArenaLevelMin(Number(e.target.value))}
                className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm"
              >
                {LEVEL_OPTIONS.map((lv) => (
                  <option key={`min-${lv}`} value={lv}>
                    {lv.toFixed(1)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="arena-level-max" className="text-[11px] font-medium text-muted-foreground">
                {t("friends.arenaLevelMax")}
              </label>
              <select
                id="arena-level-max"
                data-arena-level-max="true"
                value={String(arenaLevelMax)}
                onChange={(e) => setArenaLevelMax(Number(e.target.value))}
                className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm"
              >
                {LEVEL_OPTIONS.map((lv) => (
                  <option key={`max-${lv}`} value={lv}>
                    {lv.toFixed(1)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="space-y-1">
            <label htmlFor="arena-venue-note" className="text-[11px] font-medium text-muted-foreground">
              {t("friends.arenaVenueNote")}
            </label>
            <input
              id="arena-venue-note"
              data-arena-venue-note="true"
              value={arenaVenueNote}
              onChange={(e) => setArenaVenueNote(e.target.value)}
              placeholder={t("friends.arenaVenueNotePh")}
              className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm"
            />
          </div>
          <button
            type="button"
            data-arena-publish="true"
            disabled={arenaBusy}
            onClick={() => void publishArena()}
            className="relative h-12 w-full overflow-hidden rounded-xl bg-primary text-base font-bold text-primary-foreground shadow-sm transition active:scale-[0.99] disabled:opacity-60"
          >
            {t("friends.arenaPublish")}
          </button>
          {arenaNote ? (
            <p className="text-xs text-muted-foreground" data-arena-note="true">
              {arenaNote}
            </p>
          ) : null}
        </div>

        {arenaMine.length > 0 ? (
          <div className="space-y-2" data-arena-my-list="true">
            {arenaMine.map((row) => {
              const open = Boolean(row.openArena);
              const opponent = row.toName || row.opponentName || "";
              return (
                <div
                  key={row.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2"
                  data-arena-my-row={row.id}
                  data-arena-my-open={open ? "true" : "false"}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      {open
                        ? t("friends.arenaWaiting")
                        : opponent
                          ? t("friends.arenaVs", { name: opponent })
                          : t("friends.arenaTitle")}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">{arenaRowMeta(row)}</p>
                  </div>
                  {open ? (
                    <button
                      type="button"
                      data-arena-cancel={row.id}
                      disabled={arenaBusy}
                      onClick={() => void cancelArena(row.id)}
                      className="shrink-0 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium"
                    >
                      {t("friends.arenaCancel")}
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : null}
      </section>

      <section className="space-y-3" data-arena-board="true" aria-label={t("friends.arenaBoardTitle")}>
        <div>
          <h2 className="text-sm font-semibold text-foreground">{t("friends.arenaBoardTitle")}</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">{t("friends.arenaBoardHint")}</p>
        </div>

        {arenaBoardEmpty ? (
          <p className="text-xs text-muted-foreground" data-arena-open-empty="true">
            {t("friends.arenaOpenEmpty")}
          </p>
        ) : null}

        {[
          { key: "open", title: t("friends.arenaSectionOpen"), rows: arenaOpenList, accept: true },
          { key: "upcoming", title: t("friends.arenaSectionUpcoming"), rows: arenaUpcoming, accept: true },
          { key: "live", title: t("friends.arenaSectionLive"), rows: arenaLive, accept: false },
          { key: "ended", title: t("friends.arenaSectionEnded"), rows: arenaEnded, accept: false },
        ].map((sec) =>
          sec.rows.length === 0 ? null : (
            <div key={sec.key} className="space-y-2" data-arena-section={sec.key}>
              <h3 className="text-xs font-semibold text-foreground">{sec.title}</h3>
              {sec.rows.map((row) => {
                const canAccept = sec.accept && Boolean(row.openArena) && row.iAmFrom !== true;
                const opponent = row.toName || row.opponentName || "";
                const linked = row.linkedScore;
                const scoreSets = linked && Array.isArray(linked.sets) ? linked.sets : [];
                const scoreText = scoreSets.length
                  ? scoreSets.map((pair) => `${pair[0]}-${pair[1]}`).join(" / ")
                  : "";
                return (
                  <div
                    key={row.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2"
                    data-arena-board-row={row.id}
                    data-arena-board-phase={sec.key}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {row.fromName}
                        {opponent ? ` · ${opponent}` : ""}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">{arenaRowMeta(row)}</p>
                      {sec.key === "ended" && scoreText ? (
                        <p className="mt-0.5 text-xs tabular-nums text-foreground" data-arena-result={row.id}>
                          {scoreText}
                        </p>
                      ) : null}
                      {sec.key === "live" && !scoreText ? (
                        <p className="mt-0.5 text-xs text-muted-foreground">{t("friends.arenaResultPending")}</p>
                      ) : null}
                    </div>
                    {canAccept ? (
                      <button
                        type="button"
                        data-arena-accept={row.id}
                        disabled={arenaBusy}
                        onClick={() => void acceptArena(row.id)}
                        className="shrink-0 rounded-md bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-60"
                      >
                        {t("friends.arenaAccept")}
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ),
        )}
      </section>
    </div>
  );
  // ZQ-201-arena-helpers
'''
    text = text[: m.start()] + arena_block + text[m.end() :]

    # 4) Match flow hint under match title
    old_match_head = """      <section className="space-y-3" data-matchmaking="true" aria-label={t("friends.matchTitle")}>
        <div>
          <h2 className="text-sm font-semibold text-foreground">{t("friends.matchTitle")}</h2>
        </div>
"""
    new_match_head = """      <section className="space-y-3" data-matchmaking="true" aria-label={t("friends.matchTitle")}>
        <div>
          <h2 className="text-sm font-semibold text-foreground">{t("friends.matchTitle")}</h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground" data-match-flow-hint="true">
            {t("friends.matchFlowHint")}
          </p>
        </div>
"""
    text = replace_once(text, old_match_head, new_match_head, "match flow hint")

    # 5) Wrap match results (success + inbox + sent) inside matchSubMode === "match"
    # After `{matchSubMode === "match" ? matchmakingBlock : arenaBlock}` insert conditional open,
    # and before closing `</div>` of match panel (before `) : (` ladder) close the conditional.
    switch_line = "      {matchSubMode === \"match\" ? matchmakingBlock : arenaBlock}\n"
    if switch_line not in text:
        raise SystemExit("submode switch not found")
    text = text.replace(
        switch_line,
        switch_line
        + "\n      {matchSubMode === \"match\" ? (\n"
        + "      <div className=\"space-y-6\" data-match-results-panel=\"true\">\n",
        1,
    )

    # Close match-results wrapper just before match panel `</div>` that precedes ladder.
    # Desired:
    #   </div>   <!-- results -->
    #   ) : null}
    #   </div>   <!-- match panel -->
    #   ) : (
    # Live tip has sent-pending; older snaps may end after intro-inbox `) : null}`.
    results_open = 'data-match-results-panel="true"'
    results_pos = text.find(results_open)
    if results_pos < 0:
        raise SystemExit("results panel open missing")
    ladder_pos = text.find('data-friends-main-panel="ladder"', results_pos)
    if ladder_pos < 0:
        raise SystemExit("ladder panel after match results not found")
    before = text[:ladder_pos]
    close_pat = re.compile(
        r"\n(?P<panel_close>      </div>\n      \) : \(\n\s*<div className=\"space-y-6\" )"
    )
    mclose = close_pat.search(before)
    if not mclose:
        raise SystemExit("match panel close before ladder not found")
    insert_at = mclose.start(0) + 1
    text = (
        text[:insert_at]
        + "      </div>\n"
        + "      ) : null}\n"
        + text[insert_at:]
    )

    # 6) Filter non-arena invites in match sent / inbox lists (if present)
    text = text.replace(
        "sentPending.filter(isSentPendingInvite)",
        'sentPending.filter((row) => row.kind !== "arena" && isSentPendingInvite(row))',
    )
    text = text.replace(
        "introInbox.filter(isOpenInvite)",
        'introInbox.filter((row) => row.kind !== "arena" && isOpenInvite(row))',
    )
    text = text.replace(
        "introInbox.some(isOpenInvite)",
        'introInbox.some((row) => row.kind !== "arena" && isOpenInvite(row))',
    )

    # Success list: keep non-arena primary; arena success still visible on match? Spec says match keeps 约球结果.
    # Arena-locked matches are also "约球成功" — keep them in success list (kind arena with acceptedAt).
    # No filter.
    # Title: arena rows → 「与{对方}约擂台成功」; ordinary match keeps 「与某某约球成功」.
    old_success_title = (
        '                          {t("friends.matchSuccessRecord", { name: opponent })}\n'
    )
    new_success_title = (
        '                          {row.kind === "arena"\n'
        '                            ? t("friends.matchSuccessRecordArena", { name: opponent })\n'
        '                            : t("friends.matchSuccessRecord", { name: opponent })}\n'
    )
    if "matchSuccessRecordArena" not in text and old_success_title in text:
        text = text.replace(old_success_title, new_success_title, 1)
    if 'data-match-success-opponent-name={opponent}' in text and "data-match-success-kind=" not in text:
        text = text.replace(
            'data-match-success-opponent-name={opponent}\n                        >',
            'data-match-success-opponent-name={opponent}\n'
            '                          data-match-success-kind={row.kind || "match"}\n'
            "                        >",
            1,
        )

    path.write_text(text, encoding="utf-8")
    print(f"restructured IA into {path}")


if __name__ == "__main__":
    main()
