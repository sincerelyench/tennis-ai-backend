import { json, requireCoach } from "@/lib/auth-http";
import { statsForCoach } from "@/lib/store";

export async function GET(request: Request) {
  const { account } = await requireCoach(request);
  if (!account) return json({ error: "请先登录" }, 401);
  return json({ ok: true, coachId: account.coachId, stats: statsForCoach(account.coachId) });
}
