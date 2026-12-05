import { json, preflight } from "@/lib/auth-http";
import { ownedJob, qidoFetch, swingSession } from "@/lib/qido-swing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request) {
  return preflight(request);
}

export async function POST(
  request: Request,
  ctx: { params: { id: string } | Promise<{ id: string }> },
) {
  const session = await swingSession(request);
  if (!session?.phone) return json(request, { error: "请先登录" }, 401);
  const { id } = await Promise.resolve(ctx.params);
  if (!ownedJob(id, session.phone)) return json(request, { error: "找不到这份测评" }, 404);
  try {
    const upstream = await qidoFetch(`/api/jobs/${encodeURIComponent(id)}/ai`, { method: "POST" });
    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) return json(request, { error: "点评暂时生成不了" }, upstream.status);
    return json(request, data);
  } catch {
    return json(request, { error: "测评服务暂时连不上" }, 502);
  }
}
