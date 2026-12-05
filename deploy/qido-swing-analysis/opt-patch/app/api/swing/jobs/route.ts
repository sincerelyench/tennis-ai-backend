import { json, preflight } from "@/lib/auth-http";
import { listJobs, swingSession } from "@/lib/qido-swing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request) {
  return preflight(request);
}

export async function GET(request: Request) {
  const session = await swingSession(request);
  if (!session?.phone) return json(request, { error: "请先登录" }, 401);
  return json(request, { ok: true, items: listJobs(session.phone) });
}
