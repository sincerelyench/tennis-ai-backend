import { json, requireCoach } from "@/lib/auth-http";
import { publicIntroByCoachId, updateCoachIntro } from "@/lib/store";
import { syncIntroToStudentCatalog } from "@/lib/student-publish-sync";

export async function GET(request: Request) {
  const { account } = await requireCoach(request);
  if (!account) return json({ ok: false, account: null }, 401);
  return json({ ok: true, account });
}

export async function PUT(request: Request) {
  const { account } = await requireCoach(request);
  if (!account) return json({ ok: false, error: "未登录" }, 401);

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: "无效 JSON" }, 400);
  }

  const result = updateCoachIntro(account.id, {
    displayName: body.displayName != null ? String(body.displayName) : undefined,
    specialty: body.specialty != null ? String(body.specialty) : undefined,
    achievements: body.achievements != null ? String(body.achievements) : undefined,
    styleTagline: body.styleTagline != null ? String(body.styleTagline) : undefined,
    typicalReplyWindow:
      body.typicalReplyWindow != null ? String(body.typicalReplyWindow) : undefined,
  });
  if (!result.ok) return json({ ok: false, error: result.error }, 400);

  const intro = publicIntroByCoachId(result.account.coachId);
  const sync = intro
    ? syncIntroToStudentCatalog(intro)
    : { synced: false as const, warning: "missing intro" };

  return json({
    ok: true,
    account: result.account,
    studentSync: sync,
  });
}
