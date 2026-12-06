import { json, preflight } from "@/lib/auth-http";
import {
  assertUploadSize,
  qidoFetch,
  rememberJob,
  swingSession,
} from "@/lib/qido-swing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request) {
  return preflight(request);
}

export async function POST(request: Request) {
  const session = await swingSession(request);
  if (!session?.phone) return json(request, { error: "请先登录" }, 401);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json(request, { error: "请使用 multipart 上传" }, 400);
  }

  const sample = String(form.get("sample") || "") === "1";
  let side: File | null = null;
  let back: File | null = null;
  try {
    side = assertUploadSize(form.get("side"));
    back = assertUploadSize(form.get("back"));
  } catch (err) {
    return json(request, { error: err instanceof Error ? err.message : "视频过大" }, 400);
  }
  if (!sample && !side) return json(request, { error: "请上传侧面录像" }, 400);

  const player =
    String(form.get("player") || "").trim() ||
    String(session.displayName || "").trim() ||
    "学员";
  const technique = String(form.get("technique") || "forehand");
  const outbound = new FormData();
  if (side) outbound.append("side", side, side.name || "side.mp4");
  if (back) outbound.append("back", back, back.name || "back.mp4");
  if (sample) outbound.append("sample", "1");
  outbound.append("technique", technique);
  outbound.append("backhand", String(form.get("backhand") || "two"));
  outbound.append("handed", String(form.get("handed") || "right"));
  outbound.append("age", String(form.get("age") || "adult"));
  outbound.append("level", String(form.get("level") || ""));
  outbound.append("player", player);
  outbound.append("brand", "zhangqiu");

  let upstream: Response;
  try {
    upstream = await qidoFetch("/api/analyze", { method: "POST", body: outbound });
  } catch {
    return json(request, { error: "测评服务暂时连不上" }, 502);
  }
  const data = (await upstream.json().catch(() => ({}))) as {
    job_id?: string;
    detail?: string;
  };
  if (!upstream.ok || !data.job_id) {
    return json(request, { error: data.detail || "测评没有开始" }, upstream.ok ? 502 : upstream.status);
  }

  rememberJob({
    id: data.job_id,
    phone: session.phone,
    player,
    technique,
    createdAt: new Date().toISOString(),
  });
  return json(request, { ok: true, job_id: data.job_id });
}
