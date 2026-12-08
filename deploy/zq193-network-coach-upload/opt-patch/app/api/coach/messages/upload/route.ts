/**
 * POST /api/coach/messages/upload — multipart video for network coach 留言 (ZQ-182).
 * Returns { ok, videoUrl, videoName } under /tennis/network-coach-media/…
 */
import { cookies } from "next/headers";
import { promises as fs } from "fs";
import path from "path";
import { getSession, sessionCookie } from "@/lib/auth-store";
import { bearerToken, json, preflight } from "@/lib/auth-http";

export const runtime = "nodejs";

const UPLOAD_DIR = path.join(process.cwd(), "public", "network-coach-media");
const MAX_BYTES = 80 * 1024 * 1024;
const ALLOWED = new Set([
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "application/octet-stream",
]);

export async function OPTIONS(request: Request) {
  return preflight(request);
}

async function requireSession(request: Request) {
  const jar = await cookies();
  const token = bearerToken(request) || jar.get(sessionCookie)?.value || "";
  return getSession(token);
}

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (!session) return json(request, { error: "请先登录" }, 401);

  const contentType = request.headers.get("content-type") || "";
  if (!contentType.includes("multipart/form-data")) {
    return json(request, { error: "请使用 multipart 上传视频" }, 400);
  }

  try {
    const form = await request.formData();
    const file = form.get("video") || form.get("file");
    if (!(file instanceof File) || file.size <= 0) {
      return json(request, { error: "缺少视频文件" }, 400);
    }
    if (file.size > MAX_BYTES) {
      return json(request, { error: "视频过大（最大 80MB）" }, 400);
    }
    const type = file.type || "application/octet-stream";
    if (!ALLOWED.has(type) && !/\.(mp4|webm|mov)$/i.test(file.name || "")) {
      return json(request, { error: "请使用 mp4 / webm / mov" }, 400);
    }

    await fs.mkdir(UPLOAD_DIR, { recursive: true });
    const ext = (file.name && path.extname(file.name)) || ".mp4";
    const safeExt = /^\.(mp4|webm|mov)$/i.test(ext) ? ext.toLowerCase() : ".mp4";
    const who = String(session.phone || "anon").replace(/[^\w.-]/g, "").slice(-16) || "anon";
    const filename = `${who}-${Date.now()}${safeExt}`;
    const abs = path.join(UPLOAD_DIR, filename);
    const buf = Buffer.from(await file.arrayBuffer());
    await fs.writeFile(abs, buf);

    return json(request, {
      ok: true,
      videoUrl: `/tennis/network-coach-media/${filename}`,
      videoName: String(file.name || filename).slice(0, 200),
    });
  } catch (err) {
    return json(request, { error: "上传失败", detail: String(err) }, 500);
  }
}
