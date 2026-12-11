#!/usr/bin/env python3
"""ZQ-201: inject 擂台 tab UI into live friends-view.tsx (surgical; keep other live edits)."""
from __future__ import annotations

import pathlib
import re
import sys

MARKER = "ZQ-201-arena"

STATE_SNIPPET = """
  /** ZQ-201 · 约球子模式：匹配 | 擂台 */
  const [matchSubMode, setMatchSubMode] = useState<"match" | "arena">("match");
  const [arenaLevelMin, setArenaLevelMin] = useState(3.0);
  const [arenaLevelMax, setArenaLevelMax] = useState(4.0);
  const [arenaStartsAt, setArenaStartsAt] = useState("");
  const [arenaVenueNote, setArenaVenueNote] = useState("");
  const [arenaOpenList, setArenaOpenList] = useState<MatchIntroRow[]>([]);
  const [arenaBusy, setArenaBusy] = useState(false);
  const [arenaNote, setArenaNote] = useState("");
  // """ + MARKER + """-state
"""

HELPERS_SNIPPET = r'''
  async function refreshArenaOpen() {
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

  async function publishArena() {
    setArenaBusy(true);
    setArenaNote("");
    try {
      const startsAt = arenaStartsAt
        ? new Date(arenaStartsAt).toISOString()
        : new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const res = await fetch("/tennis/api/friends/arena", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create",
          cityId,
          locale,
          levelMin: arenaLevelMin,
          levelMax: arenaLevelMax,
          startsAt,
          venueNote: arenaVenueNote.trim() || undefined,
        }),
      });
      const data = (await res.json()) as { error?: string; intro?: MatchIntroRow };
      if (!res.ok) {
        setArenaNote(data.error || t("friends.arenaPublishFail"));
        return;
      }
      setArenaNote(t("friends.arenaPublished"));
      setArenaVenueNote("");
      await refreshIntros();
      await refreshArenaOpen();
    } catch {
      setArenaNote(t("friends.arenaPublishFail"));
    } finally {
      setArenaBusy(false);
    }
  }

  async function acceptArena(id: string) {
    setArenaBusy(true);
    setArenaNote("");
    try {
      const res = await fetch("/tennis/api/friends/arena", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "accept", id, locale }),
      });
      const data = (await res.json()) as { error?: string; intro?: MatchIntroRow };
      if (!res.ok) {
        setArenaNote(data.error || t("friends.arenaAcceptFail"));
        return;
      }
      setArenaNote(t("friends.arenaAcceptOk"));
      await refreshIntros();
      await refreshArenaOpen();
    } catch {
      setArenaNote(t("friends.arenaAcceptFail"));
    } finally {
      setArenaBusy(false);
    }
  }

  async function cancelArena(id: string) {
    setArenaBusy(true);
    setArenaNote("");
    try {
      const res = await fetch("/tennis/api/friends/arena", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel", id, locale }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setArenaNote(data.error || t("friends.arenaPublishFail"));
        return;
      }
      await refreshIntros();
      await refreshArenaOpen();
    } catch {
      setArenaNote(t("friends.arenaPublishFail"));
    } finally {
      setArenaBusy(false);
    }
  }

  useEffect(() => {
    if (!isMatchSurface || matchSubMode !== "arena") return;
    void refreshArenaOpen();
    const timer = setInterval(() => void refreshArenaOpen(), 8000);
    return () => clearInterval(timer);
    // ''' + MARKER + r'''-refresh
  }, [isMatchSurface, matchSubMode, cityId, session.phone]);

  const myOpenArenas = sentPending.filter((row) => row.kind === "arena" && row.openArena);

  const arenaBlock = (
    <section className="space-y-3" data-arena="true" aria-label={t("friends.arenaTitle")}>
      <div>
        <h2 className="text-sm font-semibold text-foreground">{t("friends.arenaTitle")}</h2>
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

      {myOpenArenas.length > 0 ? (
        <div className="space-y-2" data-arena-my-open="true">
          <h3 className="text-xs font-semibold text-foreground">{t("friends.arenaMyOpen")}</h3>
          {myOpenArenas.map((row) => (
            <div
              key={row.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2"
              data-arena-my-row={row.id}
            >
              <div className="min-w-0 text-xs text-muted-foreground">
                <p className="truncate text-sm font-medium text-foreground">
                  {(row.levelMin ?? 2).toFixed(1)}–{(row.levelMax ?? 5).toFixed(1)}
                </p>
                <p className="truncate">
                  {row.startsAt ? new Date(row.startsAt).toLocaleString() : ""}
                </p>
              </div>
              <button
                type="button"
                data-arena-cancel={row.id}
                disabled={arenaBusy}
                onClick={() => void cancelArena(row.id)}
                className="shrink-0 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium"
              >
                {t("friends.arenaCancel")}
              </button>
            </div>
          ))}
        </div>
      ) : null}

      <div className="space-y-2" data-arena-open-list="true">
        <h3 className="text-xs font-semibold text-foreground">{t("friends.arenaOpenList")}</h3>
        {arenaOpenList.length === 0 ? (
          <p className="text-xs text-muted-foreground" data-arena-open-empty="true">
            {t("friends.arenaOpenEmpty")}
          </p>
        ) : (
          arenaOpenList.map((row) => (
            <div
              key={row.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2"
              data-arena-open-row={row.id}
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">{row.fromName}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {(row.levelMin ?? 2).toFixed(1)}–{(row.levelMax ?? 5).toFixed(1)}
                  {row.startsAt ? ` · ${new Date(row.startsAt).toLocaleString()}` : ""}
                </p>
              </div>
              <button
                type="button"
                data-arena-accept={row.id}
                disabled={arenaBusy}
                onClick={() => void acceptArena(row.id)}
                className="shrink-0 rounded-md bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-60"
              >
                {t("friends.arenaAccept")}
              </button>
            </div>
          ))
        )}
      </div>
    </section>
  );
  // ''' + MARKER + r'''-helpers
'''

MODE_TABS = r'''
      <div
        className="flex gap-2 rounded-lg border border-border bg-card p-1"
        role="tablist"
        aria-label={t("friends.matchTitle")}
        data-match-submode-tabs="true"
      >
        <button
          type="button"
          role="tab"
          data-match-submode="match"
          aria-selected={matchSubMode === "match"}
          onClick={() => setMatchSubMode("match")}
          className={
            matchSubMode === "match"
              ? "flex-1 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground"
              : "flex-1 rounded-md px-3 py-2 text-sm font-medium text-foreground hover:bg-muted"
          }
        >
          {t("friends.matchModeMatch")}
        </button>
        <button
          type="button"
          role="tab"
          data-match-submode="arena"
          aria-selected={matchSubMode === "arena"}
          onClick={() => setMatchSubMode("arena")}
          className={
            matchSubMode === "arena"
              ? "flex-1 rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground"
              : "flex-1 rounded-md px-3 py-2 text-sm font-medium text-foreground hover:bg-muted"
          }
        >
          {t("friends.matchModeArena")}
        </button>
      </div>
      {matchSubMode === "match" ? matchmakingBlock : arenaBlock}
'''


def inject(path: pathlib.Path) -> None:
    text = path.read_text(encoding="utf-8")
    if MARKER + "-state" in text and MARKER + "-helpers" in text and "data-match-submode-tabs" in text:
        print(f"already injected: {path}")
        return

    # 1) state
    if MARKER + "-state" not in text:
        m = re.search(r"const \[matchPhase, setMatchPhase\] = useState<MatchPhase>\(\"idle\"\);", text)
        if not m:
            raise SystemExit("anchor matchPhase not found")
        insert_at = m.end()
        text = text[:insert_at] + STATE_SNIPPET + text[insert_at:]

    # 2) helpers before matchmakingBlock
    if MARKER + "-helpers" not in text:
        anchor = "  const matchmakingBlock = ("
        idx = text.find(anchor)
        if idx < 0:
            raise SystemExit("anchor matchmakingBlock not found")
        text = text[:idx] + HELPERS_SNIPPET + "\n" + text[idx:]

    # 3) wrap first match-panel {matchmakingBlock} with 匹配|擂台 tabs
    if "data-match-submode-tabs" not in text:
        m = re.search(
            r'(<div className="space-y-6" data-friends-main-panel="match"[^\n]*>\n)'
            r"(      \{matchmakingBlock\}\n)",
            text,
        )
        if not m:
            raise SystemExit("anchor match panel matchmakingBlock not found")
        text = text[: m.start(2)] + MODE_TABS + "\n" + text[m.end(2) :]

    # Widen MatchIntroRow typing loosely via any optional fields used — rows already any-ish from API.
    # Ensure kind/openArena/levelMin used on rows compile: extend local type if present.
    if "openArena?" not in text:
        text2, n = re.subn(
            r'type MatchIntroRow = \{\n  id: string;\n  kind: "match" \| "challenge";',
            'type MatchIntroRow = {\n  openArena?: boolean;\n'
            "  levelMin?: number | null;\n  levelMax?: number | null;\n"
            "  startsAt?: string | null;\n  expiresAt?: string | null;\n"
            "  venueNote?: string | null;\n"
            '  id: string;\n  kind: "match" | "challenge" | "arena";',
            text,
            count=1,
        )
        if n != 1:
            raise SystemExit("MatchIntroRow type widen failed")
        text = text2

    path.write_text(text, encoding="utf-8")
    print(f"injected {MARKER} into {path}")


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit("usage: inject-friends-arena.py <friends-view.tsx>")
    inject(pathlib.Path(sys.argv[1]))


if __name__ == "__main__":
    main()
