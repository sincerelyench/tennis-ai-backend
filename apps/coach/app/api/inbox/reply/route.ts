import { json, requireCoach } from "@/lib/auth-http";
import { canUseCoachMain } from "@/lib/auth-gates";
import { sendReply } from "@/lib/upstream";

export async function POST(request: Request) {
  const { account } = await requireCoach(request);
  if (!account) return json({ error: "请先登录" }, 401);
  if (!canUseCoachMain(account)) {
    return json({ error: "认证通过后才能回复", next: "/status" }, 403);
  }

  let body: {
    text?: string;
    studentKey?: string;
    studentLabel?: string;
    videoUrl?: string;
    videoName?: string;
  } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }

  const result = await sendReply({
    coachId: account.coachId,
    text: String(body.text || ""),
    studentKey: body.studentKey ? String(body.studentKey) : undefined,
    studentLabel: body.studentLabel ? String(body.studentLabel) : undefined,
    videoUrl: body.videoUrl ? String(body.videoUrl) : undefined,
    videoName: body.videoName ? String(body.videoName) : undefined,
    fromName: account.displayName,
  });
  if (!result.ok) return json({ error: result.error }, 400);
  return json({ ok: true, message: result.message, source: result.source });
}
