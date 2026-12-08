import { json } from "@/lib/auth-http";
import { publicIntroByCoachId } from "@/lib/store";

/** Public intro for a coachId — no auth; no secrets. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const coachId = url.searchParams.get("coachId") || "";
  const intro = publicIntroByCoachId(coachId);
  if (!intro) return json({ ok: false, error: "not found" }, 404);
  return json({ ok: true, intro });
}
