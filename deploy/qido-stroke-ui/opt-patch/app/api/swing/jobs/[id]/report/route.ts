import { json, preflight } from "@/lib/auth-http";
import { noteReport, ownedJob, qidoFetch, rewriteReportMedia, swingSession } from "@/lib/qido-swing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request) {
  return preflight(request);
}

export async function GET(
  request: Request,
  ctx: { params: { id: string } | Promise<{ id: string }> },
) {
  const session = await swingSession(request);
  if (!session?.phone) return json(request, { error: "请先登录" }, 401);
  const { id } = await Promise.resolve(ctx.params);
  if (!ownedJob(id, session.phone)) return json(request, { error: "找不到这份测评" }, 404);
  try {
    const upstream = await qidoFetch(`/api/jobs/${encodeURIComponent(id)}/report`);
    const data = (await upstream.json().catch(() => null)) as {
      score?: number;
      n_swings?: number;
    } | null;
    if (!upstream.ok || !data) return json(request, { error: "报告还没好" }, upstream.ok ? 502 : upstream.status);
    noteReport(id, typeof data.score === "number" ? data.score : null, typeof data.n_swings === "number" ? data.n_swings : null);
    return json(request, rewriteReportMedia(data, id));
  } catch {
    return json(request, { error: "测评服务暂时连不上" }, 502);
  }
}
