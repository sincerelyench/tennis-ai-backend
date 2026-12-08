/**
 * Runtime uploads live under COACH_DATA_DIR (default .data/), not public/.
 * Next standalone + apply --delete wipe public/; serving via API avoids 404.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";
import { newId } from "./crypto";
import { basePath, dataDir } from "./paths";

const CERT_EXT = [".jpg", ".jpeg", ".png", ".webp", ".pdf", ".heic"];
const VIDEO_EXT = [".mp4", ".mov", ".webm", ".m4v"];

function safeExt(name: string, allowed: string[], fallback: string) {
  const ext = path.extname(name || "").toLowerCase();
  return allowed.includes(ext) ? ext : fallback;
}

function ensureDir(dir: string) {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

export function certsDir() {
  const dir = path.join(dataDir(), "certs");
  ensureDir(dir);
  return dir;
}

export function mediaDir() {
  const dir = path.join(dataDir(), "media");
  ensureDir(dir);
  return dir;
}

export function certPublicUrl(filename: string) {
  const prefix = basePath();
  return `${prefix}/api/certs/file/${encodeURIComponent(filename)}`;
}

export function mediaPublicUrl(filename: string) {
  const prefix = basePath();
  return `${prefix}/api/media/file/${encodeURIComponent(filename)}`;
}

export async function saveCertFile(
  file: File,
  slug: string,
): Promise<{ url: string; name: string; uploadedAt: string; filename: string } | null> {
  if (!file?.size) return null;
  if (file.size > 20 * 1024 * 1024) return null;
  const ext = safeExt(file.name || "", CERT_EXT, ".jpg");
  const filename = `cert-${String(slug || "coach")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .slice(0, 40)}-${newId("c")}${ext}`;
  writeFileSync(path.join(certsDir(), filename), Buffer.from(await file.arrayBuffer()));
  return {
    filename,
    url: certPublicUrl(filename),
    name: file.name || filename,
    uploadedAt: new Date().toISOString(),
  };
}

export async function saveVideoFile(
  file: File,
  slug: string,
): Promise<{ url: string; name: string; filename: string } | null> {
  if (!file?.size) return null;
  if (file.size > 200 * 1024 * 1024) return null;
  const ext = safeExt(file.name || "", VIDEO_EXT, ".mp4");
  const filename = `vid-${String(slug || "coach")
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .slice(0, 40)}-${newId("v")}${ext}`;
  writeFileSync(path.join(mediaDir(), filename), Buffer.from(await file.arrayBuffer()));
  return {
    filename,
    url: mediaPublicUrl(filename),
    name: file.name || filename,
  };
}

const MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".heic": "image/heic",
  ".pdf": "application/pdf",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".m4v": "video/x-m4v",
};

export function readStoredFile(
  kind: "certs" | "media",
  rawName: string,
): { body: Buffer; contentType: string; filename: string } | null {
  const filename = path.basename(decodeURIComponent(String(rawName || "").trim()));
  if (!filename || filename.includes("..")) return null;
  const root = kind === "certs" ? certsDir() : mediaDir();
  const fp = path.join(root, filename);
  // Legacy fallback: public/coach-certs or public/coach-media (pre-.data uploads)
  const legacy = path.join(
    process.cwd(),
    "public",
    kind === "certs" ? "coach-certs" : "coach-media",
    filename,
  );
  const target = existsSync(fp) ? fp : existsSync(legacy) ? legacy : "";
  if (!target) return null;
  const ext = path.extname(filename).toLowerCase();
  return {
    body: readFileSync(target),
    contentType: MIME[ext] || "application/octet-stream",
    filename,
  };
}
