import { json, requireCoach } from "@/lib/auth-http";
import { saveCertFile } from "@/lib/media-store";

/** Authenticated cert upload (profile editor). Register uses multipart on /api/auth/register. */
export async function POST(request: Request) {
  const { account } = await requireCoach(request);
  if (!account) return json({ error: "请先登录" }, 401);

  const form = await request.formData();
  const file = form.get("certificate") || form.get("file");
  if (!file || typeof file === "string") {
    return json({ error: "缺少证书文件" }, 400);
  }
  const saved = await saveCertFile(file as File, account.coachId || account.username);
  if (!saved) return json({ error: "证书上传失败（空文件或过大）" }, 400);

  return json({
    ok: true,
    certificate: {
      url: saved.url,
      name: saved.name,
      uploadedAt: saved.uploadedAt,
    },
  });
}
