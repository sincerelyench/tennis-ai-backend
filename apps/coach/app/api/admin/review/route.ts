import { json, requireCoach } from "@/lib/auth-http";
import { isAdmin } from "@/lib/auth-gates";
import { publicIntroByCoachId, reviewCoachApplication } from "@/lib/store";
import { syncIntroToStudentCatalog } from "@/lib/student-publish-sync";

export async function POST(request: Request) {
  const { account } = await requireCoach(request);
  if (!account) return json({ error: "请先登录" }, 401);
  if (!isAdmin(account)) return json({ error: "需要管理员权限" }, 403);

  let body: { accountId?: string; decision?: string; note?: string } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }

  const decision =
    body.decision === "rejected"
      ? "rejected"
      : body.decision === "certified"
        ? "certified"
        : "";
  if (!decision) return json({ error: "decision 须为 certified 或 rejected" }, 400);
  const accountId = String(body.accountId || "").trim();
  if (!accountId) return json({ error: "缺少 accountId" }, 400);

  const result = reviewCoachApplication({
    accountId,
    decision,
    note: body.note,
    adminUsername: account.username,
  });
  if (!result.ok) return json({ error: result.error }, 400);

  let studentSync: { synced: boolean; warning?: string; path?: string } | undefined;
  const intro = publicIntroByCoachId(result.account.coachId);
  if (intro && result.account.certStatus === "certified") {
    // Force published so web / 小程序 / APK catalog picks them up.
    studentSync = syncIntroToStudentCatalog(intro, { forcePublished: true });
  } else if (intro && result.account.certStatus === "rejected") {
    studentSync = syncIntroToStudentCatalog(intro, {
      markRejected: true,
      rejectedReason: result.account.reviewNote || "未通过认证",
    });
  }

  return json({ ok: true, account: result.account, studentSync });
}
