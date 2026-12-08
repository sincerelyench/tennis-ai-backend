import { existsSync, mkdirSync, writeFileSync } from "fs";
import path from "path";
import { json, requireCoach } from "@/lib/auth-http";
import { basePath } from "@/lib/paths";
import { newId } from "@/lib/crypto";

const ALLOWED_EXT = [".jpg", ".jpeg", ".png", ".webp", ".pdf", ".heic"];

/** Authenticated cert upload (profile editor). Register uses multipart on /api/auth/register. */
export async function POST(request: Request) {
  const { account } = await requireCoach(request);
  if (!account) return json({ error: "请先登录" }, 401);

  const form = await request.formData();
  const file = form.get("certificate") || form.get("file");
  if (!file || typeof file === "string") {
    return json({ error: "缺少证书文件" }, 400);
  }
  const blob = file as File;
  if (!blob.size) return json({ error: "空文件" }, 400);
  if (blob.size > 20 * 1024 * 1024) return json({ error: "文件过大" }, 400);

  const ext = path.extname(blob.name || "").toLowerCase() || ".jpg";
  const safeExt = ALLOWED_EXT.includes(ext) ? ext : ".jpg";
  const filename = `cert-${account.coachId}-${newId("c")}${safeExt}`;
  const dir = path.join(process.cwd(), "public", "coach-certs");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, filename), Buffer.from(await blob.arrayBuffer()));

  const prefix = basePath();
  return json({
    ok: true,
    certificate: {
      url: `${prefix}/coach-certs/${filename}`,
      name: blob.name || filename,
      uploadedAt: new Date().toISOString(),
    },
  });
}
