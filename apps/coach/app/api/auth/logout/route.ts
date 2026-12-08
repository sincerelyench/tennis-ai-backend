import { clearSessionCookie, destroySession, json } from "@/lib/auth-http";

export async function POST(request: Request) {
  await destroySession(request);
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Set-Cookie": clearSessionCookie(),
      "Cache-Control": "no-store",
    },
  });
}
