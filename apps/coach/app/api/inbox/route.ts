import { json, requireCoach } from "@/lib/auth-http";
import { canUseCoachMain } from "@/lib/auth-gates";
import { listStudentInboxCards } from "@/lib/store";
import { fetchInbox } from "@/lib/upstream";

export async function GET(request: Request) {
  const { account } = await requireCoach(request);
  if (!account) return json({ error: "请先登录" }, 401);
  if (!canUseCoachMain(account)) {
    return json({ error: "认证通过后才能查看学员留言", next: "/status" }, 403);
  }

  const upstream = await fetchInbox(account.coachId);
  const cards = listStudentInboxCards(account.coachId);
  // If upstream returned rows, still prefer local cards for level/profile UX;
  // merge upstream messages into response for thread detail.
  return json({
    ok: true,
    coachId: account.coachId,
    source: upstream.source,
    warning: upstream.warning,
    cards,
    messages: upstream.messages,
  });
}
