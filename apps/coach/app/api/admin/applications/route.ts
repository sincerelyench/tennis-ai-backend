import { json, requireCoach } from "@/lib/auth-http";
import { isAdmin } from "@/lib/auth-gates";
import { listReviewQueue } from "@/lib/store";

export async function GET(request: Request) {
  const { account } = await requireCoach(request);
  if (!account) return json({ error: "请先登录" }, 401);
  if (!isAdmin(account)) return json({ error: "需要管理员权限" }, 403);
  const all = listReviewQueue();
  return json({
    ok: true,
    pending: all.filter((a) => a.certStatus === "pending"),
    certified: all.filter((a) => a.certStatus === "certified"),
    rejected: all.filter((a) => a.certStatus === "rejected"),
  });
}
