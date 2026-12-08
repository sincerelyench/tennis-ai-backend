import { existsSync, mkdirSync, writeFileSync } from "fs";
import path from "path";
import { json, requireCoach } from "@/lib/auth-http";
import { basePath } from "@/lib/paths";
import { newId } from "@/lib/crypto";

export async function POST(request: Request) {
  const { account } = await requireCoach(request);
  if (!account) return json({ error: "请先登录" }, 401);

  const form = await request.formData();
  const file = form.get("video");
  if (!file || typeof file === "string") {
    return json({ error: "缺少 video 文件" }, 400);
  }

  const blob = file as File;
  if (!blob.size) return json({ error: "空文件" }, 400);
  if (blob.size > 200 * 1024 * 1024) return json({ error: "视频过大" }, 400);

  const ext = path.extname(blob.name || "").toLowerCase() || ".mp4";
  const safeExt = [".mp4", ".mov", ".webm", ".m4v"].includes(ext) ? ext : ".mp4";
  const filename = `${account.coachId}-${newId("vid")}${safeExt}`;
  const dir = path.join(process.cwd(), "public", "coach-media");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const buf = Buffer.from(await blob.arrayBuffer());
  writeFileSync(path.join(dir, filename), buf);

  const prefix = basePath();
  const videoUrl = `${prefix}/coach-media/${filename}`;
  return json({
    ok: true,
    videoUrl,
    videoName: blob.name || filename,
  });
}
