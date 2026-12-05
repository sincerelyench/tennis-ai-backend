import { json, preflight } from "@/lib/auth-http";
import { ownedJob, qidoFetch, safeJobFile, swingSession } from "@/lib/qido-swing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request) {
  return preflight(request);
}

export async function GET(request: Request) {
  const session = await swingSession(request);
  if (!session?.phone) return json(request, { error: "请先登录" }, 401);
  const url = new URL(request.url);
  const job = String(url.searchParams.get("job") || "");
  const name = String(url.searchParams.get("name") || "");
  const rel = safeJobFile(job, name);
  if (!rel || !ownedJob(job, session.phone)) return json(request, { error: "找不到这个文件" }, 404);
  try {
    const upstream = await qidoFetch(rel);
    if (!upstream.ok || !upstream.body) {
      return json(request, { error: "文件还没准备好" }, upstream.status || 502);
    }
    const headers = new Headers();
    const type = upstream.headers.get("content-type");
    if (type) headers.set("content-type", type);
    const length = upstream.headers.get("content-length");
    if (length) headers.set("content-length", length);
    headers.set("cache-control", "private, max-age=3600");
    return new Response(upstream.body, { status: 200, headers });
  } catch {
    return json(request, { error: "测评服务暂时连不上" }, 502);
  }
}
