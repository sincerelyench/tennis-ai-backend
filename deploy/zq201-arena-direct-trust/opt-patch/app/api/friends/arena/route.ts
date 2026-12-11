import { cookies } from "next/headers";
import { getSession, sessionCookie } from "@/lib/auth-store";
import { bearerToken, json, preflight } from "@/lib/auth-http";
import {
  acceptArenaChallenge,
  cancelIntro,
  createArenaChallenge,
  listArenaBoard,
  listOpenArenaChallenges,
  publicIntro,
} from "@/lib/match-intros";

export async function OPTIONS(request: Request) {
  return preflight(request);
}

/**
 * GET /api/friends/arena?cityId=
 * 擂台看板：mine + upcoming/open/live/ended（同城全员可见）.
 * 保留 open 字段兼容旧客户端。
 */
export async function GET(request: Request) {
  const jar = await cookies();
  const token = bearerToken(request) || jar.get(sessionCookie)?.value || "";
  const session = getSession(token);
  if (!session) return json(request, { error: "Please sign in" }, 401);

  const url = new URL(request.url);
  const cityId = (url.searchParams.get("cityId") || session.cityId || "").trim();
  const sessionUser = {
    phone: session.phone,
    displayName: session.displayName || "",
  };
  const locale = request.headers.get("accept-language") || "";
  const board = listArenaBoard({ cityId, viewer: sessionUser });
  // Accept-eligible open list still level-filters (excluding own)
  const openEligible = listOpenArenaChallenges({ cityId, viewer: sessionUser });

  const pub = (row: (typeof board.mine)[number]) => publicIntro(row, locale, sessionUser);

  return json(request, {
    ok: true,
    cityId,
    mine: board.mine.map(pub),
    upcoming: board.upcoming.map(pub),
    open: board.open.map(pub),
    live: board.live.map(pub),
    ended: board.ended.map(pub),
    /** 可应战子集（水平过滤、不含自己） */
    openEligible: openEligible.map(pub),
    count: board.upcoming.length + board.open.length + board.live.length + board.ended.length,
    empty:
      board.upcoming.length + board.open.length + board.live.length + board.ended.length === 0,
  });
}

/**
 * POST /api/friends/arena
 * action: create | accept | cancel
 */
export async function POST(request: Request) {
  const jar = await cookies();
  const token = bearerToken(request) || jar.get(sessionCookie)?.value || "";
  const session = getSession(token);
  if (!session) return json(request, { error: "Please sign in" }, 401);

  let body: {
    action?: string;
    id?: string;
    cityId?: string;
    locale?: string;
    levelMin?: number;
    levelMax?: number;
    startsAt?: string;
    expiresAt?: string;
    venueNote?: string;
  } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json(request, { error: "Invalid JSON" }, 400);
  }

  const action = String(body.action || "create");
  const localeHint = body.locale || request.headers.get("accept-language") || "zh";
  const sessionUser = { phone: session.phone, displayName: session.displayName || "" };

  if (action === "create") {
    const result = createArenaChallenge({
      fromPhone: session.phone,
      fromName: session.displayName || "",
      cityId: body.cityId || session.cityId || "",
      locale: localeHint,
      levelMin: Number(body.levelMin),
      levelMax: Number(body.levelMax),
      startsAt: String(body.startsAt || ""),
      expiresAt: body.expiresAt ? String(body.expiresAt) : undefined,
      venueNote: typeof body.venueNote === "string" ? body.venueNote : undefined,
    });
    if ("error" in result) return json(request, { error: result.error }, 400);
    return json(request, { ok: true, intro: publicIntro(result.intro, localeHint, sessionUser) });
  }

  const id = String(body.id || "");
  if (!id) return json(request, { error: "Missing id" }, 400);

  if (action === "accept") {
    const result = acceptArenaChallenge(id, sessionUser);
    if ("error" in result) return json(request, { error: result.error }, 400);
    return json(request, { ok: true, intro: publicIntro(result.intro, localeHint, sessionUser) });
  }

  if (action === "cancel") {
    const result = cancelIntro(id, sessionUser);
    if ("error" in result) return json(request, { error: result.error }, 400);
    return json(request, { ok: true, intro: publicIntro(result.intro, localeHint, sessionUser) });
  }

  return json(request, { error: "Unknown action" }, 400);
}
