"use client";

/**
 * 教练 → 视频指导 → 动作指导
 * UI borrows QIDO v3 layout; analysis goes through /tennis/api/swing → GPU QIDO
 * (https://qido.47.93.203.28.sslip.io/). No iframe / no /tai.
 */

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { EmptyState, LoadingState } from "@/components/empty-state";
import { VideoTrimmer } from "@/components/video-trimmer";
import {
  buildGuidanceBundle,
  type GuidanceBundle,
} from "@/lib/coach-video-guidance";
import {
  clearCoachActiveJob,
  patchCoachActiveJob,
  readCoachActiveJob,
  writeCoachActiveJob,
} from "@/lib/coach-active-job";
import {
  coachResultFromQido,
  dimComments,
  mapHexagonToAxes,
  mapSpeeds,
  primaryView,
  qidoTechniqueFromPicker,
  strokeStepTitle,
  type QidoReport,
} from "@/lib/qido-stroke-map";
import { cn } from "@/lib/utils";

type Phase = "idle" | "trim" | "uploading" | "analyzing" | "done" | "error";

type Props = {
  locale: "zh" | "en";
  disabled?: boolean;
  onGuidance: (bundle: GuidanceBundle, meta: { jobId: string; strokeId: string; fileName: string }) => void;
  className?: string;
};

type JobStatus = {
  status?: string;
  progress?: number;
  message?: string;
  stage?: string;
  queue_position?: number;
  data_ready?: boolean;
};

type Choice = { value: string; labelZh: string; labelEn: string };

const TECHNIQUES: Choice[] = [
  { value: "forehand", labelZh: "正手", labelEn: "Forehand" },
  { value: "backhand", labelZh: "反手", labelEn: "Backhand" },
  { value: "serve", labelZh: "发球", labelEn: "Serve" },
  { value: "mixed", labelZh: "正反手都有", labelEn: "Mixed" },
];

const HANDED: Choice[] = [
  { value: "right", labelZh: "右手", labelEn: "Right" },
  { value: "left", labelZh: "左手", labelEn: "Left" },
  { value: "auto", labelZh: "不确定", labelEn: "Auto" },
];

const BACKHANDS: Choice[] = [
  { value: "two", labelZh: "双手反拍", labelEn: "Two-handed" },
  { value: "one", labelZh: "单手反拍", labelEn: "One-handed" },
];

const AXIS_LABEL: Record<string, { zh: string; en: string }> = {
  balance: { zh: "重心", en: "Balance" },
  contact: { zh: "击球点", en: "Contact" },
  chain: { zh: "动力链", en: "Kinetic chain" },
  effect: { zh: "击球效果", en: "Ball effect" },
};

const MIN_PLAYABLE_BYTES = 8_000;
const POLL_MS = 1000;
const POLL_TRIES = 900;

function fmt(value: unknown, digits = 0) {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return "–";
  return n.toFixed(digits);
}

async function readJson(res: Response) {
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    detail?: string;
    job_id?: string;
    ok?: boolean;
    sample?: boolean;
  };
  if (!res.ok) {
    const err = new Error(data.error || data.detail || "request failed") as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data;
}

function ChoiceRow({
  label,
  value,
  options,
  zh,
  onChange,
}: {
  label: string;
  value: string;
  options: Choice[];
  zh: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <p className="mb-2 text-sm font-semibold text-foreground">{label}</p>
      <div className="flex flex-wrap gap-2">
        {options.map((item) => {
          const on = item.value === value;
          return (
            <button
              key={item.value}
              type="button"
              onClick={() => onChange(item.value)}
              className={
                on
                  ? "rounded-full bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground"
                  : "rounded-full border border-border bg-card px-3 py-1.5 text-sm text-foreground"
              }
            >
              {zh ? item.labelZh : item.labelEn}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function FourRadar({
  axes,
  zh,
}: {
  axes: { key: string; score: number; max: number }[];
  zh: boolean;
}) {
  const size = 220;
  const cx = size / 2;
  const cy = size / 2;
  const r = 78;
  const keys = ["balance", "contact", "chain", "effect"] as const;
  const n = keys.length;
  const ratios = keys.map((key) => {
    const hit = axes.find((a) => a.key === key);
    const max = hit?.max || 5;
    return Math.max(0, Math.min(1, (hit?.score || 0) / max));
  });
  const pts = (values: number[]) =>
    values
      .map((v, i) => {
        const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
        const rr = r * v;
        return `${cx + rr * Math.cos(ang)},${cy + rr * Math.sin(ang)}`;
      })
      .join(" ");
  const rings = [0.25, 0.5, 0.75, 1].map((t) => pts(Array(n).fill(t)));
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="mx-auto h-56 w-56" data-stroke-radar="true">
      {rings.map((d, i) => (
        <polygon
          key={i}
          points={d}
          fill={i % 2 ? "hsl(var(--muted))" : "transparent"}
          stroke="hsl(var(--border))"
          strokeWidth="1"
        />
      ))}
      <polygon points={pts(ratios)} fill="hsl(var(--primary) / 0.25)" stroke="hsl(var(--primary))" strokeWidth="2" />
      {keys.map((key, i) => {
        const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
        const lx = cx + (r + 28) * Math.cos(ang);
        const ly = cy + (r + 28) * Math.sin(ang);
        const hit = axes.find((a) => a.key === key);
        return (
          <g key={key}>
            <circle
              cx={cx + r * ratios[i] * Math.cos(ang)}
              cy={cy + r * ratios[i] * Math.sin(ang)}
              r="3.5"
              fill="hsl(var(--primary))"
            />
            <text x={lx} y={ly} textAnchor="middle" className="fill-foreground" fontSize="11" fontWeight="600">
              {zh ? AXIS_LABEL[key].zh : AXIS_LABEL[key].en}
            </text>
            <text x={lx} y={ly + 12} textAnchor="middle" className="fill-muted-foreground" fontSize="10">
              {hit ? fmt(hit.score, 1) : "–"}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function DropZone({
  label,
  hint,
  file,
  onPick,
  inputRef,
  optional,
}: {
  label: string;
  hint: string;
  file: File | null;
  onPick: (file: File) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  optional?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={() => inputRef.current?.click()}
      className={cn(
        "flex min-h-[108px] w-full flex-col items-center justify-center rounded-xl border border-dashed px-3 py-4 text-center transition",
        file ? "border-primary bg-primary/5" : "border-border bg-muted/30 hover:bg-muted/50",
      )}
      data-coach-drop={optional ? "back" : "side"}
    >
      <span className="text-sm font-semibold text-foreground">{label}</span>
      <span className="mt-1 text-xs text-muted-foreground">
        {file ? `${file.name} · ${(file.size / (1024 * 1024)).toFixed(1)}MB` : hint}
      </span>
      <input
        ref={inputRef}
        type="file"
        accept="video/*"
        className="sr-only"
        onChange={(e) => {
          const next = e.target.files?.[0];
          if (next) onPick(next);
          e.currentTarget.value = "";
        }}
      />
    </button>
  );
}

export function CoachVideoUpload({ locale, disabled, onGuidance, className }: Props) {
  const zh = locale === "zh";
  const sideRef = useRef<HTMLInputElement>(null);
  const backRef = useRef<HTMLInputElement>(null);
  const pollGen = useRef(0);
  const mounted = useRef(true);
  const onGuidanceRef = useRef(onGuidance);
  onGuidanceRef.current = onGuidance;

  const [technique, setTechnique] = useState("forehand");
  const [backhand, setBackhand] = useState("two");
  const [handed, setHanded] = useState("right");
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState("");
  const [needLogin, setNeedLogin] = useState(false);
  const [sideFile, setSideFile] = useState<File | null>(null);
  const [backFile, setBackFile] = useState<File | null>(null);
  const [sourceUrl, setSourceUrl] = useState("");
  const [clipFile, setClipFile] = useState<File | null>(null);
  const [fileName, setFileName] = useState("");
  const [jobId, setJobId] = useState("");
  const [status, setStatus] = useState<JobStatus | null>(null);
  const [report, setReport] = useState<QidoReport | null>(null);
  const [sampleOk, setSampleOk] = useState(false);

  useEffect(() => {
    mounted.current = true;
    void fetch("/tennis/api/swing/health", { credentials: "include", cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { sample?: boolean } | null) => setSampleOk(Boolean(data?.sample)))
      .catch(() => setSampleOk(false));
    return () => {
      mounted.current = false;
      if (sourceUrl) URL.revokeObjectURL(sourceUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function resetToIdle() {
    pollGen.current += 1;
    clearCoachActiveJob();
    if (sourceUrl) URL.revokeObjectURL(sourceUrl);
    setSideFile(null);
    setBackFile(null);
    setSourceUrl("");
    setClipFile(null);
    setFileName("");
    setJobId("");
    setStatus(null);
    setReport(null);
    setError("");
    setNeedLogin(false);
    setPhase("idle");
  }

  function pickSide(file: File) {
    if (sourceUrl) URL.revokeObjectURL(sourceUrl);
    const url = URL.createObjectURL(file);
    setSideFile(file);
    setSourceUrl(url);
    setClipFile(null);
    setFileName(file.name);
    setError("");
    setNeedLogin(false);
    setJobId("");
    setReport(null);
    setStatus(null);
    setPhase("trim");
  }

  function fail(message: string, opts?: { keepJob?: boolean; login?: boolean }) {
    setError(message);
    setNeedLogin(Boolean(opts?.login));
    setPhase("error");
    if (!opts?.keepJob) {
      const active = readCoachActiveJob();
      if (active) patchCoachActiveJob({ phase: "error", error: message, message });
    }
  }

  async function finishWithReport(id: string, next: QidoReport, meta: { strokeId: string; fileName: string }) {
    const result = coachResultFromQido(next, id, meta.strokeId);
    const bundle = buildGuidanceBundle(result, {
      locale,
      pickerId: meta.strokeId,
      fileName: meta.fileName,
    });
    if (mounted.current) {
      setReport(next);
      setPhase("done");
      setJobId(id);
      setStatus({ status: "done", progress: 100, stage: "done", message: zh ? "完成" : "Done" });
    }
    clearCoachActiveJob(id);
    onGuidanceRef.current(bundle, { jobId: id, strokeId: meta.strokeId, fileName: meta.fileName });
  }

  async function pollUntilDone(id: string, gen: number, nameHint: string) {
    for (let i = 0; i < POLL_TRIES; i += 1) {
      if (pollGen.current !== gen) return null;
      const statusRes = await fetch(`/tennis/api/swing/jobs/${encodeURIComponent(id)}`, {
        credentials: "include",
        cache: "no-store",
      });
      const st = (await readJson(statusRes)) as JobStatus;
      if (mounted.current) setStatus(st);
      const step = strokeStepTitle(st, zh);
      patchCoachActiveJob({
        phase: "analyzing",
        progress: st.progress ?? 30,
        step_name: step,
        message: step,
      });

      const ready = Boolean(st.data_ready) || st.status === "done" || st.stage === "render" || st.stage === "ai";
      if (ready) {
        const reportRes = await fetch(`/tennis/api/swing/jobs/${encodeURIComponent(id)}/report`, {
          credentials: "include",
          cache: "no-store",
        });
        if (reportRes.ok) {
          const payload = (await reportRes.json()) as QidoReport;
          if (mounted.current) setReport(payload);
          const aiPending = payload.ai?.status === "pending";
          if (st.status === "done" && !aiPending) {
            await finishWithReport(id, payload, { strokeId: technique, fileName: nameHint });
            return payload;
          }
          if (st.status === "done" && aiPending) {
            // keep polling until AI text lands; measured report already shown
          }
        }
      }
      if (st.status === "error") {
        throw new Error(st.message || (zh ? "分析失败" : "Analysis failed"));
      }
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
    throw new Error(zh ? "分析超时，请稍后在本页查看" : "Timed out — reopen this page later");
  }

  async function submitClip(file: File, sample = false) {
    if (!sample && file.size < MIN_PLAYABLE_BYTES) {
      fail(zh ? "视频太小或已损坏，请换一段再试" : "Clip is too small or damaged");
      return;
    }
    setClipFile(file);
    setFileName(file.name || (zh ? "样例视频" : "Sample"));
    setError("");
    setNeedLogin(false);
    setReport(null);
    const gen = pollGen.current;
    const pendingId = `pending-${Date.now()}`;
    setPhase("uploading");
    const uploadingTitle = zh ? "上传视频" : "Uploading";
    setStatus({ progress: 2, status: "upload", message: uploadingTitle });
    writeCoachActiveJob({
      jobId: pendingId,
      strokeId: technique,
      fileName: file.name || "sample",
      phase: "submitting",
      locale,
      progress: 2,
      step_name: uploadingTitle,
      message: uploadingTitle,
      updatedAt: Date.now(),
    });

    const tech = qidoTechniqueFromPicker(technique);
    const body = new FormData();
    if (!sample) {
      const clipName = file.name.toLowerCase().endsWith(".mp4")
        ? file.name
        : `${file.name.replace(/\.[^.]+$/, "") || "side"}.mp4`;
      body.append("side", file, clipName);
      if (backFile) body.append("back", backFile, backFile.name);
    } else {
      body.append("sample", "1");
    }
    body.append("technique", technique || tech.technique);
    body.append("backhand", technique === "backhand" || technique === "mixed" ? backhand : tech.backhand);
    body.append("handed", handed);
    body.append("age", "adult");
    body.append("level", "");
    body.append("player", "");

    try {
      const res = await fetch("/tennis/api/swing/analyze", {
        method: "POST",
        body,
        credentials: "include",
      });
      if (res.status === 401) {
        fail(zh ? "请先登录后再上传分析" : "Sign in to run stroke analysis", { login: true });
        return;
      }
      const data = await readJson(res);
      const id = String(data.job_id || "");
      if (!id) throw new Error(zh ? "测评没有开始" : "Analysis did not start");
      if (pollGen.current !== gen) return;
      if (mounted.current) {
        setJobId(id);
        setPhase("analyzing");
        setStatus({ id, progress: 12, status: "running", message: zh ? "骨骼识别" : "Pose tracking" } as JobStatus);
      }
      writeCoachActiveJob({
        jobId: id,
        strokeId: technique,
        fileName: file.name || "sample",
        phase: "analyzing",
        locale,
        progress: 12,
        step_name: zh ? "骨骼识别" : "Pose tracking",
        message: zh ? "骨骼识别" : "Pose tracking",
        updatedAt: Date.now(),
      });
      await pollUntilDone(id, gen, file.name || "sample");
    } catch (err) {
      if (pollGen.current !== gen) return;
      const msg =
        err instanceof Error && err.message
          ? err.message
          : zh
            ? "网络中断，请重试"
            : "Network error — retry";
      const active = readCoachActiveJob();
      if (active && !String(active.jobId).startsWith("pending-")) {
        fail(msg, { keepJob: true });
      } else {
        fail(msg);
      }
    }
  }

  useEffect(() => {
    const active = readCoachActiveJob();
    if (!active || String(active.jobId).startsWith("pending-")) return;
    if (active.phase !== "analyzing" && active.phase !== "done" && active.phase !== "error") return;
    const gen = pollGen.current;
    setTechnique(active.strokeId || "forehand");
    setFileName(active.fileName || "");
    setJobId(active.jobId);
    if (active.phase === "error") {
      setError(active.error || active.message || (zh ? "分析失败" : "Analysis failed"));
      setPhase("error");
      return;
    }
    setPhase("analyzing");
    setStatus({
      progress: active.progress ?? 30,
      status: "running",
      message: active.step_name || (zh ? "骨骼识别" : "Pose tracking"),
    });
    void (async () => {
      try {
        await pollUntilDone(active.jobId, gen, active.fileName || "");
      } catch (err) {
        if (pollGen.current !== gen) return;
        fail(err instanceof Error ? err.message : zh ? "恢复分析失败" : "Failed to resume", { keepJob: true });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const busy = phase === "uploading" || phase === "analyzing";
  const stepTitle = strokeStepTitle(status, zh);
  const progress = Math.max(0, Math.min(100, Number(status?.progress || (phase === "uploading" ? 8 : 0))));
  const axes = useMemo(() => mapHexagonToAxes(report?.hexagon, dimComments(report)), [report]);
  const speeds = useMemo(() => mapSpeeds(report), [report]);
  const summary = primaryView(report)?.data?.summary;
  const checks = (report?.views || []).flatMap((view) => view.data?.checks || []);
  const comments = useMemo(() => dimComments(report), [report]);
  const showBackhand = technique === "backhand" || technique === "mixed";

  return (
    <section
      className={cn("space-y-3 rounded-xl border border-border bg-card px-3 py-3", className)}
      data-coach-video-guidance="true"
      data-coach-qido-stroke="true"
      data-zq="189"
      data-phase={phase}
      data-job-id={jobId || undefined}
      data-analyzer="qido"
    >
      <div>
        <h2 className="text-sm font-semibold text-foreground">{zh ? "动作指导" : "Stroke guidance"}</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          {zh
            ? "上传侧面挥拍录像，GPU 分析后给出四维评分与教练点评。"
            : "Upload a side-view swing clip for GPU scoring and coach notes."}
        </p>
      </div>

      {!jobId && phase !== "analyzing" && phase !== "uploading" && phase !== "done" ? (
        <div className="space-y-3">
          {phase === "trim" && sourceUrl && sideFile ? (
            <VideoTrimmer
              file={sideFile}
              src={sourceUrl}
              onCancel={resetToIdle}
              onConfirm={(clip) => void submitClip(clip)}
              onFail={(message) => fail(message)}
            />
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <DropZone
                  label={zh ? "侧面录像" : "Side view"}
                  hint={zh ? "距底线中点约 6.5m，高 1.25m" : "About 6.5m behind baseline, 1.25m high"}
                  file={sideFile}
                  onPick={pickSide}
                  inputRef={sideRef}
                />
                <DropZone
                  label={zh ? "背面录像（可选）" : "Back view (optional)"}
                  hint={zh ? "底线后 4m 正对中线，高 1.25m" : "4m behind baseline, facing center"}
                  file={backFile}
                  onPick={(file) => setBackFile(file)}
                  inputRef={backRef}
                  optional
                />
              </div>

              <ChoiceRow
                label={zh ? "技术动作" : "Stroke"}
                value={technique}
                options={TECHNIQUES}
                zh={zh}
                onChange={setTechnique}
              />
              {showBackhand ? (
                <ChoiceRow
                  label={zh ? "反手类型" : "Backhand grip"}
                  value={backhand}
                  options={BACKHANDS}
                  zh={zh}
                  onChange={setBackhand}
                />
              ) : null}
              <ChoiceRow
                label={zh ? "持拍手" : "Handedness"}
                value={handed}
                options={HANDED}
                zh={zh}
                onChange={setHanded}
              />

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  disabled={disabled || busy || !sideFile}
                  data-action="coach-video-start"
                  onClick={() => {
                    if (!sideFile) return;
                    pickSide(sideFile);
                  }}
                >
                  {zh ? "选段并开始" : "Trim & start"}
                </Button>
                {sampleOk ? (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={disabled || busy}
                    data-action="coach-video-sample"
                    onClick={() => void submitClip(new File([], "sample.mp4"), true)}
                  >
                    {zh ? "用样例试一下" : "Try a sample"}
                  </Button>
                ) : null}
              </div>
              <p className="text-xs text-muted-foreground">
                {zh
                  ? "至少上传侧面一段。选段约 10 秒。离开本页不会取消分析。"
                  : "Side view required. Clip ~10s. Leaving this page does not cancel the job."}
              </p>
            </>
          )}
        </div>
      ) : null}

      {busy ? (
        <div className="space-y-2 rounded-lg border border-border bg-muted/30 px-3 py-3" data-coach-video-progress="true">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-foreground">{stepTitle}</p>
            <p className="text-xs text-muted-foreground">{progress}%</p>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${progress}%` }} />
          </div>
          <LoadingState label={stepTitle} />
          <p className="text-xs text-muted-foreground">
            {zh ? "离开本页不会取消任务，回来可继续看进度。" : "Leaving does not cancel — progress resumes when you return."}
          </p>
        </div>
      ) : null}

      {report ? (
        <div className="space-y-3" data-coach-qido-report="true">
          <div className="rounded-xl border border-border bg-background p-4">
            <div className="flex flex-wrap items-end gap-4">
              <div className="flex h-24 w-24 items-center justify-center rounded-full border-4 border-primary">
                <div className="text-center">
                  <p className="text-3xl font-extrabold leading-none">{fmt(report.score, 1)}</p>
                  <p className="mt-1 text-[10px] text-muted-foreground">{zh ? "综合 / 5" : "Overall / 5"}</p>
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-base font-extrabold text-foreground">
                  {report.ai?.headline || (zh ? "测评完成" : "Report ready")}
                </p>
                {report.ai?.ntrp ? (
                  <p className="mt-1 inline-flex rounded-full bg-primary/15 px-2 py-0.5 text-xs font-semibold text-primary">
                    NTRP {report.ai.ntrp}
                  </p>
                ) : null}
                {report.ai?.ntrp_note ? (
                  <p className="mt-1 text-xs text-muted-foreground">{report.ai.ntrp_note}</p>
                ) : null}
                <div className="mt-2 flex flex-wrap gap-2 text-xs text-muted-foreground">
                  {report.technique_label ? (
                    <span className="rounded-full bg-muted px-2 py-1">{report.technique_label}</span>
                  ) : null}
                  {report.n_swings != null ? (
                    <span className="rounded-full bg-muted px-2 py-1">
                      {report.n_swings} {zh ? "拍" : "swings"}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
          </div>

          {axes.length ? (
            <div className="rounded-xl border border-border bg-background p-4">
              <h3 className="text-sm font-extrabold">{zh ? "四维评分" : "Four dimensions"}</h3>
              <div className="mt-2 grid gap-3 md:grid-cols-2">
                <FourRadar axes={axes} zh={zh} />
                <div className="space-y-3">
                  {axes.map((axis) => (
                    <div key={axis.key}>
                      <div className="flex items-center justify-between text-sm">
                        <span>{zh ? AXIS_LABEL[axis.key]?.zh : AXIS_LABEL[axis.key]?.en}</span>
                        <b>
                          {fmt(axis.score, 1)}/{axis.max}
                        </b>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full bg-primary"
                          style={{ width: `${Math.round((100 * axis.score) / (axis.max || 5))}%` }}
                        />
                      </div>
                      {axis.tip ? <p className="mt-1 text-xs text-muted-foreground">{axis.tip}</p> : null}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : null}

          <div className="rounded-xl border border-border bg-background p-4">
            <h3 className="text-sm font-extrabold">{zh ? "速度估计" : "Speeds"}</h3>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-muted-foreground">{zh ? "预估球速" : "Ball speed"}</dt>
                <dd className="text-lg font-bold">
                  {speeds.ball_kmh != null ? `${fmt(speeds.ball_kmh)} km/h` : "–"}
                </dd>
                {speeds.ball_kmh_max != null ? (
                  <p className="text-xs text-muted-foreground">
                    {zh ? "最快" : "Max"} {fmt(speeds.ball_kmh_max)} km/h
                  </p>
                ) : null}
              </div>
              <div>
                <dt className="text-muted-foreground">{zh ? "手腕速度" : "Wrist speed"}</dt>
                <dd className="text-lg font-bold">
                  {speeds.wrist_kmh != null ? `${fmt(speeds.wrist_kmh)} km/h` : "–"}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-muted-foreground">
                  {zh ? "肘关节角度（引拍 → 击球 → 随挥）" : "Elbow (takeback → contact → follow)"}
                </dt>
                <dd className="font-bold">
                  {fmt(summary?.elbow_takeback?.avg)}° → {fmt(summary?.elbow_contact?.avg)}° →{" "}
                  {fmt(summary?.elbow_follow?.avg)}°
                </dd>
              </div>
            </dl>
          </div>

          {(report.views || []).some((v) => v.video_url) || report.ai?.status === "pending" ? (
            <div className="rounded-xl border border-border bg-background p-4">
              <h3 className="text-sm font-extrabold">{zh ? "骨骼分析视频" : "Skeleton video"}</h3>
              <div className="mt-3 space-y-3">
                {(report.views || []).map((view) => (
                  <div key={view.data?.view_label || view.video_url}>
                    {view.data?.view_label ? (
                      <p className="mb-1 text-xs font-semibold text-muted-foreground">{view.data.view_label}</p>
                    ) : null}
                    {view.video_url ? (
                      <video
                        className="w-full rounded-lg"
                        controls
                        playsInline
                        preload="metadata"
                        poster={view.cover_url || undefined}
                        src={view.video_url}
                      />
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        {zh ? "骨骼视频生成中…" : "Skeleton video is still rendering…"}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {checks.length ? (
            <div className="rounded-xl border border-border bg-background p-4">
              <h3 className="text-sm font-extrabold">{zh ? "技术要点" : "Technique checks"}</h3>
              <div className="mt-3 space-y-3">
                {checks.map((group) => (
                  <div key={group.kind || group.label}>
                    <p className="text-sm font-semibold">
                      {group.label} · {group.n_swings || 0} {zh ? "拍" : "swings"}
                    </p>
                    {(group.items || []).map((item) => (
                      <div key={item.key || item.label} className="mt-2">
                        <div className="flex justify-between text-sm">
                          <span>{item.label}</span>
                          <span>{item.total ? `${item.done}/${item.total}` : zh ? "看不清" : "Unclear"}</span>
                        </div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full bg-primary"
                            style={{
                              width: `${item.total ? Math.round((100 * (item.done || 0)) / item.total) : 0}%`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div className="rounded-xl border border-border bg-background p-4">
            <h3 className="text-sm font-extrabold">{zh ? "教练点评" : "Coach notes"}</h3>
            {report.ai?.status === "pending" ? (
              <p className="mt-2 text-sm text-muted-foreground">{zh ? "教练点评" : "Coach notes"}</p>
            ) : (
              <div className="mt-2 space-y-3 text-sm leading-6">
                {report.ai?.summary ? <p>{report.ai.summary}</p> : null}
                {(report.ai?.strengths || []).length ? (
                  <div>
                    <h4 className="font-semibold">{zh ? "做得好的" : "Strengths"}</h4>
                    <ul className="list-disc pl-5">
                      {(report.ai?.strengths || []).map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {(report.ai?.problems || []).length ? (
                  <div>
                    <h4 className="font-semibold">{zh ? "需要改进" : "To improve"}</h4>
                    <ul className="list-disc pl-5">
                      {(report.ai?.problems || []).map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {(report.ai?.drills || []).length ? (
                  <div>
                    <h4 className="font-semibold">{zh ? "训练建议" : "Drills"}</h4>
                    <ul className="list-disc pl-5">
                      {(report.ai?.drills || []).map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {Object.keys(comments).length ? null : null}
              </div>
            )}
          </div>

          <Button type="button" variant="outline" data-action="coach-video-again" onClick={resetToIdle}>
            {zh ? "再传一段" : "Upload another"}
          </Button>
        </div>
      ) : null}

      {phase === "error" ? (
        <div className="space-y-2">
          <EmptyState title={zh ? "分析失败" : "Analysis failed"} description={error} />
          {needLogin ? (
            <Link
              href="/login?next=/coach"
              className="inline-flex h-8 items-center justify-center rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground"
            >
              {zh ? "去登录" : "Sign in"}
            </Link>
          ) : (
            <div className="flex flex-wrap gap-2">
              {clipFile ? (
                <Button type="button" data-action="coach-video-retry" onClick={() => void submitClip(clipFile)}>
                  {zh ? "重试" : "Retry"}
                </Button>
              ) : null}
              <Button type="button" variant="outline" onClick={resetToIdle}>
                {zh ? "重新选择" : "Choose again"}
              </Button>
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
