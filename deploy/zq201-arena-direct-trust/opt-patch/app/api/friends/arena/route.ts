import { cookies } from "next/headers";
import { getSession, sessionCookie } from "@/lib/auth-store";
import { bearerToken, json, preflight } from "@/lib/auth-http";
import {
  acceptArenaChallenge,
  cancelIntro,
  createArenaChallenge,
  listOpenArenaChallenges,
  publicIntro,
} from "@/lib/match-intros";

export async function OPTIONS(request: Request) {
  return preflight(request);
}

/**
 * GET /api/friends/arena?cityId=
 * Open 擂台 list for the city (same-city rule). Filters by viewer level when set.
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
  const open = listOpenArenaChallenges({ cityId, viewer: sessionUser });

  return json(request, {
    ok: true,
    cityId,
    open: open.map((row) => publicIntro(row, locale, sessionUser)),
    count: open.length,
    empty: open.length === 0,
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
