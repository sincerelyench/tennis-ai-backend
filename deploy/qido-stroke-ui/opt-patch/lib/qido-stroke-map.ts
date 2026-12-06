/**
 * Map QIDO 3.0 report fields onto 涨球乐 动作指导 product shape:
 * 四维评分（重心 / 击球点 / 动力链 / 击球效果）+ speeds.
 */
import type { CoachVideoAxis, CoachVideoResult } from "@/lib/coach-video-guidance";

export type QidoHex = { name?: string; score?: number; basis?: string };

export type QidoReport = {
  id?: string;
  score?: number;
  player?: string;
  technique?: string;
  technique_label?: string;
  n_swings?: number;
  hexagon?: QidoHex[];
  views?: {
    video_url?: string;
    cover_url?: string;
    data?: {
      view_label?: string;
      summary?: {
        ball_kmh?: { avg?: number; max?: number };
        wrist_kmh?: { avg?: number; max?: number };
        elbow_takeback?: { avg?: number };
        elbow_contact?: { avg?: number };
        elbow_follow?: { avg?: number };
        cog_level?: string;
        takeback_level?: string;
        shot_mix?: Record<string, number>;
      };
      swings?: unknown[];
      checks?: {
        kind?: string;
        label?: string;
        n_swings?: number;
        items?: { key?: string; label?: string; done?: number; total?: number }[];
      }[];
    };
  }[];
  ai?: {
    status?: string;
    headline?: string;
    ntrp?: string;
    ntrp_note?: string;
    summary?: string;
    message?: string;
    strengths?: string[];
    problems?: string[];
    drills?: string[];
    courses?: { name?: string; detail?: string }[];
    dimensions?: { name?: string; comment?: string }[];
  };
};

/** QIDO hexagon Chinese name → product four-axis key. */
const HEX_TO_AXIS: Record<string, { key: string; max: number }> = {
  重心控制: { key: "balance", max: 5 },
  击球时机: { key: "contact", max: 5 },
  节奏连贯性: { key: "chain", max: 5 },
  动作稳定性: { key: "chain", max: 5 },
  球速旋转: { key: "effect", max: 5 },
  "球速/旋转": { key: "effect", max: 5 },
};

const AXIS_ORDER = ["balance", "contact", "chain", "effect"] as const;

export type StrokeSpeeds = {
  ball_kmh?: number | null;
  ball_kmh_max?: number | null;
  wrist_kmh?: number | null;
  wrist_kmh_max?: number | null;
};

export function primaryView(report: QidoReport | null | undefined) {
  const views = report?.views || [];
  return views.slice().sort((a, b) => (b.data?.swings?.length || 0) - (a.data?.swings?.length || 0))[0];
}

export function mapHexagonToAxes(hexagon: QidoHex[] | undefined, comments?: Record<string, string>): CoachVideoAxis[] {
  const byKey = new Map<string, CoachVideoAxis>();
  for (const dim of hexagon || []) {
    const name = String(dim.name || "").trim();
    const meta = HEX_TO_AXIS[name];
    if (!meta) continue;
    if (byKey.has(meta.key) && meta.key === "chain" && name !== "节奏连贯性") continue;
    const tip = comments?.[name] || dim.basis || undefined;
    byKey.set(meta.key, {
      key: meta.key,
      score: Number.isFinite(Number(dim.score)) ? Number(dim.score) : 0,
      max: meta.max,
      tip,
    });
  }
  return AXIS_ORDER.map((key) => byKey.get(key)).filter(Boolean) as CoachVideoAxis[];
}

export function mapSpeeds(report: QidoReport | null | undefined): StrokeSpeeds {
  const summary = primaryView(report)?.data?.summary;
  return {
    ball_kmh: summary?.ball_kmh?.avg ?? null,
    ball_kmh_max: summary?.ball_kmh?.max ?? null,
    wrist_kmh: summary?.wrist_kmh?.avg ?? null,
    wrist_kmh_max: summary?.wrist_kmh?.max ?? null,
  };
}

export function dimComments(report: QidoReport | null | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  for (const dim of report?.ai?.dimensions || []) {
    if (dim.name && dim.comment) map[dim.name] = dim.comment;
  }
  return map;
}

/** QIDO report → legacy CoachVideoResult for chat guidance bubbles. */
export function coachResultFromQido(
  report: QidoReport,
  jobId: string,
  pickerTechnique?: string | null,
): CoachVideoResult {
  const comments = dimComments(report);
  const axes = mapHexagonToAxes(report.hexagon, comments);
  const total =
    typeof report.score === "number"
      ? report.score
      : axes.length
        ? Math.round((axes.reduce((s, a) => s + a.score, 0) / axes.length) * 10) / 10
        : null;
  return {
    jobId,
    stroke: pickerTechnique || report.technique || report.technique_label || null,
    total,
    grade: report.ai?.ntrp ? `NTRP ${report.ai.ntrp}` : null,
    focus: report.ai?.headline || report.ai?.summary || null,
    axes,
    sourceName: report.player || null,
  };
}

/** Map eight-technique / picker ids onto QIDO technique form values. */
export function qidoTechniqueFromPicker(pickerId: string): {
  technique: string;
  backhand: string;
} {
  const id = String(pickerId || "forehand").toLowerCase();
  if (id === "serve" || id.includes("serve") || id.includes("发球")) {
    return { technique: "serve", backhand: "two" };
  }
  if (id.includes("bh") || id.includes("back") || id.includes("反手")) {
    return { technique: "backhand", backhand: "two" };
  }
  if (id === "mixed" || id.includes("mixed")) {
    return { technique: "mixed", backhand: "two" };
  }
  if (id === "auto") {
    return { technique: "forehand", backhand: "two" };
  }
  return { technique: "forehand", backhand: "two" };
}

/** Progress → multi-step title only (prefs: no long sub-explanations). */
export function strokeStepTitle(
  status: { status?: string; progress?: number; stage?: string; message?: string } | null,
  zh: boolean,
): string {
  const progress = Number(status?.progress || 0);
  const stage = String(status?.stage || status?.status || "");
  if (stage === "queued" || status?.status === "queued") return zh ? "排队中" : "Queued";
  if (stage === "upload" || progress < 8) return zh ? "上传视频" : "Uploading";
  if (progress < 65 || stage === "pose" || /骨骼|识别/.test(String(status?.message || ""))) {
    return zh ? "骨骼识别" : "Pose tracking";
  }
  if (progress < 92 || stage === "render" || stage === "video") {
    return zh ? "生成报告" : "Building report";
  }
  if (status?.status === "done" && progress >= 100) return zh ? "完成" : "Done";
  return zh ? "教练点评" : "Coach notes";
}
