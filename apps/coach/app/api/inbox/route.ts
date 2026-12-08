import { json, requireCoach } from "@/lib/auth-http";
import { fetchInbox } from "@/lib/upstream";

export async function GET(request: Request) {
  const { account } = await requireCoach(request);
  if (!account) return json({ error: "请先登录" }, 401);
  const result = await fetchInbox(account.coachId);
  return json({
    ok: true,
    coachId: account.coachId,
    ...result,
  });
}
