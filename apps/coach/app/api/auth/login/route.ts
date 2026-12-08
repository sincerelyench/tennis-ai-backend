import { json, setSessionCookie } from "@/lib/auth-http";
import { homePathForAccount, loginCoach } from "@/lib/store";

export async function POST(request: Request) {
  let body: { username?: string; password?: string } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }

  const result = loginCoach(String(body.username || ""), String(body.password || ""));
  if (!result.ok) return json({ error: result.error }, 401);

  return new Response(
    JSON.stringify({
      ok: true,
      account: result.account,
      next: homePathForAccount(result.account),
    }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "Set-Cookie": setSessionCookie(result.token),
      },
    },
  );
}
