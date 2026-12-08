import { existsSync, mkdirSync, writeFileSync } from "fs";
import path from "path";
import { json } from "@/lib/auth-http";
import { basePath } from "@/lib/paths";
import { newId } from "@/lib/crypto";
import { registerCoach, type CertFile } from "@/lib/store";

const ALLOWED_EXT = [".jpg", ".jpeg", ".png", ".webp", ".pdf", ".heic"];

async function saveCert(file: File, username: string): Promise<CertFile | null> {
  if (!file.size) return null;
  if (file.size > 20 * 1024 * 1024) return null;
  const ext = path.extname(file.name || "").toLowerCase() || ".jpg";
  const safeExt = ALLOWED_EXT.includes(ext) ? ext : ".jpg";
  const filename = `cert-${username.replace(/\s+/g, "_")}-${newId("c")}${safeExt}`;
  const dir = path.join(process.cwd(), "public", "coach-certs");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, filename), Buffer.from(await file.arrayBuffer()));
  const prefix = basePath();
  return {
    url: `${prefix}/coach-certs/${filename}`,
    name: file.name || filename,
    uploadedAt: new Date().toISOString(),
  };
}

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
        const saved = await saveCert(item as File, username || "coach");
        if (saved) certificates.push(saved);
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
