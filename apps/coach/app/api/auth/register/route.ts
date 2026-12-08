import { json } from "@/lib/auth-http";
import { registerCoach } from "@/lib/store";

export async function POST(request: Request) {
  let body: {
    username?: string;
    password?: string;
    displayName?: string;
    coachId?: string;
  } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }

  const result = registerCoach({
    username: String(body.username || ""),
    password: String(body.password || ""),
    displayName: String(body.displayName || ""),
    coachId: String(body.coachId || ""),
  });
  if (!result.ok) return json({ error: result.error }, 400);
  return json({ ok: true, account: result.account });
}
