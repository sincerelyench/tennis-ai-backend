/**
 * Same-host wire: mirror certified Coach into tennis-ai coach-publish.json
 * so 学员侧 web / 小程序 / APK（/tennis/api/coaches?published=1）立刻可见。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "fs";
import path from "path";
import type { CoachPublicIntro } from "./store";

function publishJsonPath() {
  const fromEnv = String(process.env.COACH_STUDENT_PUBLISH_JSON || "").trim();
  if (fromEnv) return fromEnv;
  const def = "/opt/tennis-ai/.data/coach-publish.json";
  const parent = path.dirname(def);
  // Create file when student data dir exists (first approved coach).
  if (existsSync(def) || existsSync(parent)) return def;
  return "";
}

export type StudentSyncOpts = {
  /** CYQ approve path — force catalog status=published for web/MP/APK. */
  forcePublished?: boolean;
  /** Reject path — mark catalog rejected if entry exists. */
  markRejected?: boolean;
  rejectedReason?: string;
};

function locationBlurb(intro: CoachPublicIntro) {
  return [intro.city, intro.area, intro.nearestCourt].filter(Boolean).join(" · ");
}

export function syncIntroToStudentCatalog(
  intro: CoachPublicIntro,
  opts: StudentSyncOpts = {},
): {
  synced: boolean;
  path?: string;
  warning?: string;
} {
  const fp = publishJsonPath();
  if (!fp) {
    return { synced: false, warning: "student publish json not found; local-only" };
  }
  try {
    const parent = path.dirname(fp);
    if (!existsSync(parent)) mkdirSync(parent, { recursive: true });
    const raw = existsSync(fp) ? readFileSync(fp, "utf8") : "{}";
    const store = JSON.parse(raw || "{}") as Record<string, Record<string, unknown>>;
    if (!store || typeof store !== "object" || Array.isArray(store)) {
      return { synced: false, path: fp, warning: "unexpected publish json shape" };
    }
    const prev =
      store[intro.coachId] && typeof store[intro.coachId] === "object"
        ? store[intro.coachId]
        : {};
    const now = new Date().toISOString();
    const specialty =
      String(intro.specialty || "").trim() ||
      String(intro.bio || "").trim().slice(0, 400) ||
      String(prev.specialty || "");
    const styleTagline =
      String(intro.styleTagline || "").trim() ||
      locationBlurb(intro) ||
      String(prev.styleTagline || "");
    const achievements =
      String(intro.achievements || "").trim() || String(prev.achievements || "");
    const typicalReplyWindow =
      String(intro.typicalReplyWindow || "").trim() ||
      String(prev.typicalReplyWindow || "") ||
      "一般 24 小时内回复";

    let status = String(prev.status || "draft");
    let publishedAt = (prev.publishedAt as string | null) || null;
    let rejectedReason = (prev.rejectedReason as string | null) || null;

    if (opts.forcePublished) {
      status = "published";
      publishedAt = publishedAt || now;
      rejectedReason = null;
    } else if (opts.markRejected) {
      status = "rejected";
      rejectedReason = String(opts.rejectedReason || "未通过认证").slice(0, 200);
    } else if (!prev.status) {
      // profile save without prior entry — don't auto-publish; leave draft
      status = "draft";
    }

    store[intro.coachId] = {
      ...prev,
      coachId: intro.coachId,
      displayName: intro.displayName || String(prev.displayName || intro.coachId),
      specialty,
      achievements,
      styleTagline,
      typicalReplyWindow,
      // Location hints for richer student cards (ignored by older clients)
      city: intro.city || String(prev.city || ""),
      area: intro.area || String(prev.area || ""),
      nearestCourt: intro.nearestCourt || String(prev.nearestCourt || ""),
      bio: intro.bio || String(prev.bio || ""),
      status,
      publishedAt,
      rejectedReason,
      libraryStrokeCount:
        typeof prev.libraryStrokeCount === "number" ? prev.libraryStrokeCount : 0,
      trainJob: prev.trainJob ?? null,
      submittedAt: prev.submittedAt ?? (opts.forcePublished ? now : null),
      updatedAt: now,
    };
    const tmp = `${fp}.tmp-coach-intro`;
    writeFileSync(tmp, JSON.stringify(store, null, 2), "utf8");
    renameSync(tmp, fp);
    return { synced: true, path: fp };
  } catch (err) {
    return {
      synced: false,
      path: fp,
      warning: `student sync failed: ${err instanceof Error ? err.message : "error"}`,
    };
  }
}
