import { NextResponse } from "next/server";
import { buildMomentsFeed } from "@/lib/moments-feed";
import type { LadderFormat } from "@/lib/local-ladder";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CACHE_HEADERS = {
  "Cache-Control": "public, max-age=0, s-maxage=30, stale-while-revalidate=60",
};

function parseFormat(raw: string | null): LadderFormat | null {
  const v = String(raw || "").trim();
  if (!v) return null;
  if (v === "doubles") return "doubles";
  if (v === "womens_singles" || v === "womens" || v === "female") return "womens_singles";
  if (v === "singles") return "singles";
  return null;
}

/**
 * GET /api/guest/moments?cityId=&format=&limit=
 *
 * 访客公开只读：本城已确认且公开的比赛综述 + 精彩片段混排。
 * 不要求登录；不接受写操作。middleware 仅放行 GET / HEAD。
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const cityId = (url.searchParams.get("cityId") || "").trim().slice(0, 40);
  const format = parseFormat(url.searchParams.get("format"));
  const limitRaw = Number(url.searchParams.get("limit") || "80");
  const limit = Number.isFinite(limitRaw) ? limitRaw : 80;

  try {
    const items = buildMomentsFeed({ cityId: cityId || null, format, limit });
    return NextResponse.json(
      {
        ok: true,
        cityId: cityId || "",
        format: format || "",
        count: items.length,
        empty: items.length === 0,
        items,
        generatedAt: new Date().toISOString(),
      },
      { headers: CACHE_HEADERS },
    );
  } catch {
    return NextResponse.json(
      { ok: false, error: "moments_unavailable" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
