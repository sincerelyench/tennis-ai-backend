import { json, requireCoach } from "@/lib/auth-http";
import { isAdmin } from "@/lib/auth-gates";
import { publicIntroByCoachId, updateCoachIntro, type CertFile } from "@/lib/store";
import { syncIntroToStudentCatalog } from "@/lib/student-publish-sync";

export async function GET(request: Request) {
  const { account } = await requireCoach(request);
  if (!account) return json({ ok: false, account: null }, 401);
  return json({ ok: true, account });
}

export async function PUT(request: Request) {
  const { account } = await requireCoach(request);
  if (!account) return json({ ok: false, error: "未登录" }, 401);
  if (isAdmin(account)) {
    return json({ ok: false, error: "管理员无需编辑教练资料" }, 400);
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: "无效 JSON" }, 400);
  }

  const certificates = Array.isArray(body.certificates)
    ? (body.certificates as CertFile[])
    : undefined;

  const result = updateCoachIntro(account.id, {
    displayName: body.displayName != null ? String(body.displayName) : undefined,
    specialty: body.specialty != null ? String(body.specialty) : undefined,
    achievements: body.achievements != null ? String(body.achievements) : undefined,
    styleTagline: body.styleTagline != null ? String(body.styleTagline) : undefined,
    typicalReplyWindow:
      body.typicalReplyWindow != null ? String(body.typicalReplyWindow) : undefined,
    city: body.city != null ? String(body.city) : undefined,
    area: body.area != null ? String(body.area) : undefined,
    nearestCourt: body.nearestCourt != null ? String(body.nearestCourt) : undefined,
    bio: body.bio != null ? String(body.bio) : undefined,
    certificates,
  });
  if (!result.ok) return json({ ok: false, error: result.error }, 400);

  let studentSync: { synced: boolean; warning?: string } = {
    synced: false,
    warning: "未认证，不同步学员侧",
  };
  if (result.account.certStatus === "certified") {
    const intro = publicIntroByCoachId(result.account.coachId);
    // Certified coaches stay published when they edit intro (do not drop to draft).
    studentSync = intro
      ? syncIntroToStudentCatalog(intro, { forcePublished: true })
      : { synced: false, warning: "missing intro" };
  }

  return json({
    ok: true,
    account: result.account,
    studentSync,
  });
}
