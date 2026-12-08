import { json } from "@/lib/auth-http";

export async function GET() {
  return json({
    ok: true,
    service: "coach",
    product: "涨球乐",
    site: "Coach",
  });
}
