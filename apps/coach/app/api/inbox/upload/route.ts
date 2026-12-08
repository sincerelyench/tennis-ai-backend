import { json, requireCoach } from "@/lib/auth-http";
import { canUseCoachMain } from "@/lib/auth-gates";
import { saveVideoFile } from "@/lib/media-store";

export async function POST(request: Request) {
  const { account } = await requireCoach(request);
  if (!account) return json({ error: "请先登录" }, 401);
  if (!canUseCoachMain(account)) {
    return json({ error: "认证通过后才能上传", next: "/status" }, 403);
  }

  const form = await request.formData();
  const file = form.get("video");
  if (!file || typeof file === "string") {
    return json({ error: "缺少 video 文件" }, 400);
  }

  const saved = await saveVideoFile(file as File, account.coachId || account.username);
  if (!saved) return json({ error: "视频上传失败（空文件或过大）" }, 400);

  return json({
    ok: true,
    videoUrl: saved.url,
    videoName: saved.name,
  });
}
