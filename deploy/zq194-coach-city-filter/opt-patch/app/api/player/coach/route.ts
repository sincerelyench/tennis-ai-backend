import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  DEFAULT_COACH_ID,
  DEFAULT_COACH_NAME_ZH,
  normalizeDisplayName,
} from "@/lib/coach-publish";
import {
  getPlayerCoach,
  getProfile,
  listPublished,
  setPlayerCoach,
} from "@/lib/coach-publish-store";
import { getSession, sessionCookie } from "@/lib/auth-store";
import { bearerToken } from "@/lib/auth-http";
import { resolveCoachCityId } from "@/lib/coach-city";

export const runtime = "nodejs";

function publicCoachCard(profile: {
  coachId: string;
  displayName: string;
  styleTagline?: string;
  specialty?: string;
  achievements?: string;
  typicalReplyWindow?: string;
  publishedAt: string | null;
  libraryStrokeCount: number;
  city?: string;
  area?: string;
  nearestCourt?: string;
  cityId?: string | null;
}) {
  const specialty =
    String(profile.specialty || "").trim() || String(profile.styleTagline || "").trim();
  const city = String(profile.city || "").trim();
  const area = String(profile.area || "").trim();
  const nearestCourt = String(profile.nearestCourt || "").trim();
  const cityId = resolveCoachCityId({
    coachId: profile.coachId,
    cityId: profile.cityId,
    city,
    area,
    nearestCourt,
    styleTagline: profile.styleTagline,
    specialty,
    achievements: profile.achievements,
  });
  return {
    coachId: profile.coachId,
    displayName: normalizeDisplayName(profile.displayName) || DEFAULT_COACH_NAME_ZH,
    styleTagline: profile.styleTagline || "",
    specialty,
    achievements: String(profile.achievements || "").trim(),
    typicalReplyWindow: String(profile.typicalReplyWindow || "").trim(),
    publishedAt: profile.publishedAt,
    libraryStrokeCount: profile.libraryStrokeCount,
    city,
    area,
    nearestCourt,
    cityId,
  };
}

async function resolvePlayerId(
  req: NextRequest,
  body?: { playerId?: string },
): Promise<{ playerId: string; authed: boolean }> {
  const q = req.nextUrl.searchParams.get("playerId");
  if (q?.trim()) return { playerId: q.trim(), authed: false };
  if (body?.playerId?.trim()) return { playerId: body.playerId.trim(), authed: false };

  try {
    const jar = await cookies();
    const token = bearerToken(req) || jar.get(sessionCookie)?.value || "";
    const session = token ? await getSession(token) : null;
    if (session?.phone) return { playerId: session.phone, authed: true };
  } catch {
    /* fall through */
  }
  return { playerId: "player_local", authed: false };
}

/**
 * GET — selected network coach (guest-readable when middleware allows).
 * PUT — requires published coachId; prefers session phone as playerId.
 */
export async function GET(req: NextRequest) {
  try {
    const { playerId } = await resolvePlayerId(req);
    let coachId = await getPlayerCoach(playerId);
    // Migrate: if authed user has no row but shared player_local has one, inherit once.
    if ((!coachId || coachId === DEFAULT_COACH_ID || coachId === "poppy") && playerId !== "player_local") {
      const shared = await getPlayerCoach("player_local");
      if (shared && shared !== DEFAULT_COACH_ID && shared !== "poppy") {
        coachId = shared;
        await setPlayerCoach(playerId, shared);
      }
    }

    const published = await listPublished();
    const match = published.find((p) => p.coachId === coachId) || null;
    const profile = match || (await getProfile(coachId));
    const coach = profile.status === "published" ? publicCoachCard(profile) : null;

    return NextResponse.json({
      ok: true,
      playerId,
      coachId: coach ? coach.coachId : DEFAULT_COACH_ID,
      coach,
      needsReselect: !coach && published.length > 0,
    });
  } catch (err) {
    return NextResponse.json(
      { error: "Failed to load selected coach", detail: String(err) },
      { status: 500 },
    );
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const { playerId, authed } = await resolvePlayerId(req, body);
    const coachId = String(body?.coachId || "").trim();
    if (!coachId) {
      return NextResponse.json({ error: "coachId required" }, { status: 400 });
    }

    // Prefer authenticated write; still allow player_local for guest picker UX.
    const published = await listPublished();
    const match = published.find((p) => p.coachId === coachId);
    if (!match) {
      return NextResponse.json({ error: "Coach is not published", coachId }, { status: 409 });
    }

    await setPlayerCoach(playerId, coachId);
    // Keep shared bucket in sync so guest→login handoff sees the same pick.
    if (authed && playerId !== "player_local") {
      await setPlayerCoach("player_local", coachId);
    }

    return NextResponse.json({
      ok: true,
      playerId,
      coachId,
      coach: publicCoachCard(match),
    });
  } catch (err) {
    return NextResponse.json(
      { error: "Failed to select coach", detail: String(err) },
      { status: 500 },
    );
  }
}
