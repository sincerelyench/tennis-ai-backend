import { json } from "@/lib/auth-http";
import { saveCertFile } from "@/lib/media-store";
import { registerCoach, type CertFile } from "@/lib/store";

export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") || "";
  let username = "";
  let password = "";
  let displayName = "";
  let city = "";
  let area = "";
  let nearestCourt = "";
  let bio = "";
  const certificates: CertFile[] = [];

  try {
    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      username = String(form.get("username") || "");
      password = String(form.get("password") || "");
      displayName = String(form.get("displayName") || "");
      city = String(form.get("city") || "");
      area = String(form.get("area") || "");
      nearestCourt = String(form.get("nearestCourt") || "");
      bio = String(form.get("bio") || "");
      const files = form.getAll("certificates");
      for (const item of files) {
        if (!item || typeof item === "string") continue;
        const saved = await saveCertFile(item as File, username || "coach");
        if (saved) {
          certificates.push({
            url: saved.url,
            name: saved.name,
            uploadedAt: saved.uploadedAt,
          });
        }
      }
    } else {
      const body = (await request.json()) as Record<string, unknown>;
      username = String(body.username || "");
      password = String(body.password || "");
      displayName = String(body.displayName || "");
      city = String(body.city || "");
      area = String(body.area || "");
      nearestCourt = String(body.nearestCourt || "");
      bio = String(body.bio || "");
      if (Array.isArray(body.certificates)) {
        for (const c of body.certificates) {
          const row = c as Partial<CertFile>;
          if (row.url) {
            certificates.push({
              url: String(row.url),
              name: String(row.name || "cert"),
              uploadedAt: String(row.uploadedAt || new Date().toISOString()),
            });
          }
        }
      }
    }
  } catch {
    return json({ error: "Invalid body" }, 400);
  }

  const result = registerCoach({
    username,
    password,
    displayName,
    city,
    area,
    nearestCourt,
    bio,
    certificates,
  });
  if (!result.ok) return json({ error: result.error }, 400);
  return json({
    ok: true,
    account: result.account,
    next: "/status",
    message: "注册成功，请等待认证审核",
  });
}
