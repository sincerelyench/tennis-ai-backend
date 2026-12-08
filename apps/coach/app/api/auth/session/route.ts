import { json, requireCoach } from "@/lib/auth-http";

export async function GET(request: Request) {
  const { account } = await requireCoach(request);
  if (!account) return json({ ok: false, account: null }, 401);
  return json({ ok: true, account });
}
