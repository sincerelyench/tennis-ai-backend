/**
 * QIDO 3.0 swing analysis, owned by the signed-in 涨球乐 user.
 * Tokyo stores job ids; the GPU service at QIDO_API_BASE does the work.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";
import { cookies } from "next/headers";
import { getSession, sessionCookie } from "@/lib/auth-store";
import { bearerToken } from "@/lib/auth-http";

export const QIDO_BASE = (
  process.env.QIDO_API_BASE || "https://qido.47.93.203.28.sslip.io"
).replace(/\/$/, "");

const MAX_BYTES = 400 * 1024 * 1024;
const FILE_NAME = /^[A-Za-z0-9._-]+$/;
const JOB_ID = /^[A-Za-z0-9_-]+$/;

export type SwingOwner = {
  id: string;
  phone: string;
  player: string;
  technique: string;
  createdAt: string;
  score?: number | null;
  nSwings?: number | null;
};

type Db = { jobs: Record<string, SwingOwner> };

function dataDir() {
  return (
    String(process.env.TENNIS_DATA_DIR || "").trim() ||
    path.join(process.cwd(), "data")
  );
}

function filePath() {
  return path.join(dataDir(), "swing-jobs.json");
}

function load(): Db {
  try {
    const fp = filePath();
    if (!existsSync(fp)) return { jobs: {} };
    const parsed = JSON.parse(readFileSync(fp, "utf8")) as Db;
    return parsed?.jobs && typeof parsed.jobs === "object" ? parsed : { jobs: {} };
  } catch {
    return { jobs: {} };
  }
}

function save(db: Db) {
  const fp = filePath();
  mkdirSync(path.dirname(fp), { recursive: true });
  writeFileSync(fp, JSON.stringify(db, null, 2) + "\n", "utf8");
}

export async function swingSession(request: Request) {
  const jar = await cookies();
  const token = bearerToken(request) || jar.get(sessionCookie)?.value || "";
  return getSession(token);
}

export function rememberJob(row: SwingOwner) {
  const db = load();
  db.jobs[row.id] = row;
  save(db);
}

export function ownedJob(id: string, phone: string) {
  if (!JOB_ID.test(id)) return null;
  const row = load().jobs[id];
  if (!row || row.phone !== phone) return null;
  return row;
}

export function listJobs(phone: string) {
  return Object.values(load().jobs)
    .filter((row) => row.phone === phone)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .slice(0, 20);
}

export function noteReport(id: string, score: number | null, nSwings: number | null) {
  const db = load();
  const row = db.jobs[id];
  if (!row) return;
  row.score = score;
  row.nSwings = nSwings;
  save(db);
}

export function assertUploadSize(file: FormDataEntryValue | null) {
  if (!(file instanceof File) || file.size <= 0) return null;
  if (file.size > MAX_BYTES) {
    throw new Error("视频过大（最大 400MB）");
  }
  return file;
}

export async function qidoFetch(rel: string, init?: RequestInit) {
  const res = await fetch(`${QIDO_BASE}${rel}`, { cache: "no-store", ...init });
  return res;
}

/** Only QIDO job files, rewritten onto the 涨球乐 origin. */
export function mediaHref(raw: unknown, jobId: string): string | null {
  if (typeof raw !== "string" || !raw) return null;
  let pathname = raw;
  if (raw.startsWith("http://") || raw.startsWith("https://")) {
    try {
      const url = new URL(raw);
      const host = new URL(QIDO_BASE).host;
      if (url.host !== host) return null;
      pathname = url.pathname;
    } catch {
      return null;
    }
  }
  if (!pathname.startsWith("/")) pathname = `/${pathname}`;
  const match = pathname.match(/^\/jobs\/([A-Za-z0-9_-]+)\/([A-Za-z0-9._-]+)$/);
  if (!match || match[1] !== jobId || !FILE_NAME.test(match[2])) return null;
  return `/tennis/api/swing/media?job=${encodeURIComponent(match[1])}&name=${encodeURIComponent(match[2])}`;
}

const MEDIA_KEYS = new Set([
  "video_url",
  "cover_url",
  "contact_image_url",
  "video",
  "cover",
]);

export function rewriteReportMedia(value: unknown, jobId: string): unknown {
  if (Array.isArray(value)) return value.map((item) => rewriteReportMedia(item, jobId));
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (MEDIA_KEYS.has(key)) {
      out[key] = mediaHref(item, jobId) || item;
    } else {
      out[key] = rewriteReportMedia(item, jobId);
    }
  }
  return out;
}

export function safeJobFile(job: string, name: string) {
  if (!JOB_ID.test(job) || !FILE_NAME.test(name)) return null;
  return `/jobs/${job}/${name}`;
}
