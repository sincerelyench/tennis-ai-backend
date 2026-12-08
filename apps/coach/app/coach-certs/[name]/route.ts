/**
 * Legacy static URL shim: /coach/coach-certs/:name → .data/certs (or public fallback).
 * New uploads use /coach/api/certs/file/:name.
 */
import { readStoredFile } from "@/lib/media-store";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ name: string }> };

export async function GET(_request: Request, ctx: Ctx) {
  const { name } = await ctx.params;
  const file = readStoredFile("certs", name);
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(file.body), {
    status: 200,
    headers: {
      "Content-Type": file.contentType,
      "Cache-Control": "private, max-age=3600",
    },
  });
}
