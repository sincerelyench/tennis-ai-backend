/**
 * Same-host wire: mirror Coach intro into tennis-ai coach-publish.json
 * so 学员侧「特长/介绍」能立刻展示。未配置且默认路径不存在时跳过。
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "fs";
import type { CoachPublicIntro } from "./store";

function publishJsonPath() {
  const fromEnv = String(process.env.COACH_STUDENT_PUBLISH_JSON || "").trim();
  if (fromEnv) return fromEnv;
  const def = "/opt/tennis-ai/.data/coach-publish.json";
  return existsSync(def) ? def : "";
}

export function syncIntroToStudentCatalog(intro: CoachPublicIntro): {
  synced: boolean;
  path?: string;
  warning?: string;
} {
  const fp = publishJsonPath();
  if (!fp) {
    return { synced: false, warning: "student publish json not found; local-only" };
  }
  try {
    const raw = existsSync(fp) ? readFileSync(fp, "utf8") : "{}";
    const store = JSON.parse(raw || "{}") as Record<string, Record<string, unknown>>;
    if (!store || typeof store !== "object" || Array.isArray(store)) {
      return { synced: false, path: fp, warning: "unexpected publish json shape" };
    }
    const prev = store[intro.coachId] && typeof store[intro.coachId] === "object"
      ? store[intro.coachId]
      : {};
    const now = new Date().toISOString();
    store[intro.coachId] = {
      ...prev,
      coachId: intro.coachId,
      displayName: intro.displayName || String(prev.displayName || intro.coachId),
      specialty: intro.specialty,
      achievements: intro.achievements,
      styleTagline: intro.styleTagline,
      typicalReplyWindow: intro.typicalReplyWindow,
      // keep publish status if already published; otherwise leave as-is / draft
      status: prev.status || "published",
      publishedAt: prev.publishedAt || (prev.status === "published" ? prev.updatedAt : now),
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
