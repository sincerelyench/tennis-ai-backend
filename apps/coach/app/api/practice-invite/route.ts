import { json, requireCoach } from "@/lib/auth-http";
import { canUseCoachMain } from "@/lib/auth-gates";
import { createPracticeInvite, listInvites } from "@/lib/store";

export async function GET(request: Request) {
  const { account } = await requireCoach(request);
  if (!account) return json({ error: "请先登录" }, 401);
  if (!canUseCoachMain(account)) {
    return json({ error: "认证通过后可用", next: "/status" }, 403);
  }
  return json({ ok: true, invites: listInvites(account.coachId) });
}

export async function POST(request: Request) {
  const { account } = await requireCoach(request);
  if (!account) return json({ error: "请先登录" }, 401);
  if (!canUseCoachMain(account)) {
    return json({ error: "认证通过后才能约练", next: "/status" }, 403);
  }

  let body: {
    studentKey?: string;
    studentLabel?: string;
    note?: string;
    feeCents?: number;
  } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }

  const studentKey = String(body.studentKey || "").trim();
  if (!studentKey) return json({ error: "缺少学员 studentKey" }, 400);

  // 费用由学员决定——忽略教练传入的 feeCents
  if (body.feeCents != null) {
    return json(
      { error: "约练费用由学员设定，教练端不可报价" },
      400,
    );
  }

  const invite = createPracticeInvite({
    accountId: account.id,
    coachId: account.coachId,
    studentKey,
    studentLabel: body.studentLabel ? String(body.studentLabel) : undefined,
    note: body.note ? String(body.note) : undefined,
  });
  return json({ ok: true, invite });
}
