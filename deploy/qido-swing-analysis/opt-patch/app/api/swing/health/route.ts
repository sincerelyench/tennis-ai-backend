import { json, preflight } from "@/lib/auth-http";
import { qidoFetch, swingSession } from "@/lib/qido-swing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request) {
  return preflight(request);
}

export async function GET(request: Request) {
  const session = await swingSession(request);
  if (!session?.phone) return json(request, { error: "请先登录" }, 401);
  try {
    const upstream = await qidoFetch("/api/health");
    const data = (await upstream.json().catch(() => ({}))) as { ok?: boolean; sample?: boolean; version?: string };
    if (!upstream.ok) return json(request, { error: "测评服务暂时不可用" }, 502);
    return json(request, {
      ok: Boolean(data.ok),
      sample: Boolean(data.sample),
      version: data.version || "",
    });
  } catch {
    return json(request, { error: "测评服务暂时连不上" }, 502);
  }
}
