"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useI18n } from "@/components/i18n-provider";

type Choice = { value: string; label: string };

const TECHNIQUES: Choice[] = [
  { value: "forehand", label: "正手" },
  { value: "backhand", label: "反手" },
  { value: "serve", label: "发球" },
  { value: "mixed", label: "正反手都有" },
];
const BACKHANDS: Choice[] = [
  { value: "two", label: "双手反拍" },
  { value: "one", label: "单手反拍" },
];
const HANDED: Choice[] = [
  { value: "right", label: "右手" },
  { value: "left", label: "左手" },
  { value: "auto", label: "不确定" },
];
const AGES: Choice[] = [
  { value: "adult", label: "成人" },
  { value: "teen", label: "13–17 岁" },
  { value: "kid", label: "12 岁及以下" },
];
const LEVELS: Choice[] = [
  { value: "", label: "不清楚" },
  { value: "2.0", label: "2.0" },
  { value: "2.5", label: "2.5" },
  { value: "3.0", label: "3.0" },
  { value: "3.5", label: "3.5" },
  { value: "4.0", label: "4.0" },
  { value: "4.5", label: "4.5+" },
];

type JobRow = {
  id: string;
  player: string;
  technique: string;
  createdAt: string;
  score?: number | null;
  nSwings?: number | null;
};

type Swing = {
  index?: number;
  stroke_label?: string;
  contact_t?: number;
  ball_kmh?: number;
  wrist_kmh?: number;
  elbow_takeback?: number;
  elbow_contact?: number;
  elbow_follow?: number;
  knee_contact?: number;
  cog_level?: string;
  takeback_level?: string;
  contact_image_url?: string;
};

type Report = {
  id?: string;
  score?: number;
  player?: string;
  technique_label?: string;
  created_at?: string;
  n_swings?: number;
  profile?: {
    handed?: string;
    handed_label?: string;
    age?: string;
    age_label?: string;
    level?: string;
  };
  hexagon?: { name?: string; score?: number; basis?: string }[];
  views?: {
    video_url?: string;
    cover_url?: string;
    data?: {
      view_label?: string;
      handed_label?: string;
      swings?: Swing[];
      summary?: {
        shot_mix?: Record<string, number>;
        ball_kmh?: { avg?: number; max?: number };
        wrist_kmh?: { avg?: number; max?: number };
        elbow_takeback?: { avg?: number };
        elbow_contact?: { avg?: number };
        elbow_follow?: { avg?: number };
        cog_level?: string;
        takeback_level?: string;
      };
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

type Status = {
  status?: string;
  message?: string;
  progress?: number;
  queue_position?: number;
  data_ready?: boolean;
  stage?: string;
};

function fmt(value: unknown, digits = 0) {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return "–";
  return n.toFixed(digits);
}

async function readJson(res: Response) {
  const data = (await res.json().catch(() => ({}))) as { error?: string; detail?: string };
  if (!res.ok) throw new Error(data.error || data.detail || "请求失败");
  return data as Record<string, unknown>;
}

function ChoiceRow({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Choice[];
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
              key={item.label}
              type="button"
              onClick={() => onChange(item.value)}
              className={
                on
                  ? "rounded-full bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground"
                  : "rounded-full border border-border bg-card px-3 py-1.5 text-sm text-foreground"
              }
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function SwingAnalysisPage() {
  const { locale } = useI18n();
  const zh = locale !== "en";
  const [side, setSide] = useState<File | null>(null);
  const [back, setBack] = useState<File | null>(null);
  const [player, setPlayer] = useState("");
  const [technique, setTechnique] = useState("forehand");
  const [backhand, setBackhand] = useState("two");
  const [handed, setHanded] = useState("right");
  const [age, setAge] = useState("adult");
  const [level, setLevel] = useState("");
  const [sampleOk, setSampleOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [jobId, setJobId] = useState("");
  const [status, setStatus] = useState<Status | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [recent, setRecent] = useState<JobRow[]>([]);

  async function loadRecent() {
    const res = await fetch("/tennis/api/swing/jobs", { credentials: "include", cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { items?: JobRow[] };
    setRecent(data.items || []);
  }

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("r") || "";
    void fetch("/tennis/api/swing/health", { credentials: "include", cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { sample?: boolean } | null) => setSampleOk(Boolean(data?.sample)))
      .catch(() => setSampleOk(false));
    void loadRecent();
    if (id) setJobId(id);
  }, []);

  useEffect(() => {
    if (!jobId) return;
    let timer = 0;
    let stop = false;
    async function tick() {
      try {
        const statusRes = await fetch(`/tennis/api/swing/jobs/${jobId}`, {
          credentials: "include",
          cache: "no-store",
        });
        const st = (await readJson(statusRes)) as Status;
        if (stop) return;
        setStatus(st);
        const ready = st.data_ready || st.status === "done" || st.stage === "render" || st.stage === "ai";
        if (ready) {
          const reportRes = await fetch(`/tennis/api/swing/jobs/${jobId}/report`, {
            credentials: "include",
            cache: "no-store",
          });
          if (reportRes.ok) setReport((await reportRes.json()) as Report);
        }
        const aiPending = report?.ai?.status === "pending";
        if (st.status === "done" && !aiPending) return;
        if (st.status === "error") return;
        timer = window.setTimeout(tick, 1500);
      } catch (err) {
        if (!stop) setError(err instanceof Error ? err.message : "测评状态读取失败");
      }
    }
    void tick();
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, [jobId, report?.ai?.status]);

  const comments = useMemo(() => {
    const map: Record<string, string> = {};
    for (const dim of report?.ai?.dimensions || []) {
      if (dim.name && dim.comment) map[dim.name] = dim.comment;
    }
    return map;
  }, [report]);

  const primary = useMemo(() => {
    const views = report?.views || [];
    return views.slice().sort((a, b) => (b.data?.swings?.length || 0) - (a.data?.swings?.length || 0))[0];
  }, [report]);

  async function start(sample: boolean) {
    setError("");
    setReport(null);
    setStatus(null);
    if (!sample && !side) {
      setError(zh ? "请上传侧面录像" : "Upload a side-view video");
      return;
    }
    setBusy(true);
    try {
      const body = new FormData();
      if (side) body.append("side", side);
      if (back) body.append("back", back);
      if (sample) body.append("sample", "1");
      body.append("player", player);
      body.append("technique", technique);
      body.append("backhand", backhand);
      body.append("handed", handed);
      body.append("age", age);
      body.append("level", level);
      const res = await fetch("/tennis/api/swing/analyze", {
        method: "POST",
        body,
        credentials: "include",
      });
      const data = await readJson(res);
      const id = String(data.job_id || "");
      if (!id) throw new Error(zh ? "测评没有开始" : "Analysis did not start");
      const next = new URL(window.location.href);
      next.searchParams.set("r", id);
      window.history.replaceState(null, "", next.toString());
      setJobId(id);
      void loadRecent();
    } catch (err) {
      setError(err instanceof Error ? err.message : zh ? "上传失败" : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  async function regenerate() {
    if (!jobId) return;
    await fetch(`/tennis/api/swing/jobs/${jobId}/ai`, { method: "POST", credentials: "include" });
    setReport((prev) => (prev?.ai ? { ...prev, ai: { ...prev.ai, status: "pending" } } : prev));
  }

  const summary = primary?.data?.summary;
  const checks = (report?.views || []).flatMap((view) => view.data?.checks || []);
  const shots = (report?.views || []).flatMap((view) =>
    (view.data?.swings || []).slice(0, 8).map((swing) => ({
      ...swing,
      view: view.data?.view_label || "",
    })),
  ).filter((swing) => swing.contact_image_url);

  const queued =
    status?.status === "queued" && status.queue_position
      ? zh
        ? `排队中，前面还有 ${status.queue_position - 1} 个`
        : `${status.queue_position - 1} ahead in the queue`
      : status?.message || "";

  return (
    <main className="mx-auto max-w-3xl space-y-4 px-4 py-6" data-zq="184" data-swing-analysis="true">
      <div>
        <Link href="/coach" className="text-sm text-muted-foreground">
          {zh ? "← 返回教练" : "← Back to coach"}
        </Link>
        <h1 className="mt-2 text-2xl font-extrabold text-foreground">{zh ? "挥拍测评" : "Swing assessment"}</h1>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">
          {zh
            ? "侧面录像必传，背面录像可选。分数、骨骼视频和教练点评来自 QIDO 测评。"
            : "Side view is required. Back view is optional. Scores, skeleton video, and notes come from QIDO."}
        </p>
      </div>

      {!jobId ? (
        <section className="space-y-4 rounded-xl border border-border bg-card p-4">
          <label className="block rounded-xl border border-dashed border-border px-4 py-4 text-center">
            <span className="block font-semibold">{zh ? "侧面录像" : "Side view"}</span>
            <span className="mt-1 block text-xs text-muted-foreground">
              {side ? side.name : zh ? "距底线中点约 6.5 米，高 1.25 米" : "About 6.5 m from the baseline center, 1.25 m high"}
            </span>
            <input
              className="mt-3 block w-full text-sm"
              type="file"
              accept="video/*"
              onChange={(event) => setSide(event.target.files?.[0] || null)}
            />
          </label>
          <label className="block rounded-xl border border-dashed border-border px-4 py-4 text-center">
            <span className="block font-semibold">{zh ? "背面录像（可选）" : "Back view (optional)"}</span>
            <span className="mt-1 block text-xs text-muted-foreground">
              {back ? back.name : zh ? "底线后 4 米正对中线，高 1.25 米" : "4 m behind the baseline, 1.25 m high"}
            </span>
            <input
              className="mt-3 block w-full text-sm"
              type="file"
              accept="video/*"
              onChange={(event) => setBack(event.target.files?.[0] || null)}
            />
          </label>
          <label className="block">
            <span className="mb-2 block text-sm font-semibold">{zh ? "学员姓名（可选）" : "Player name (optional)"}</span>
            <input
              value={player}
              onChange={(event) => setPlayer(event.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            />
          </label>
          <ChoiceRow label={zh ? "技术动作" : "Stroke"} value={technique} options={TECHNIQUES} onChange={setTechnique} />
          <ChoiceRow label={zh ? "反手类型" : "Backhand"} value={backhand} options={BACKHANDS} onChange={setBackhand} />
          <ChoiceRow label={zh ? "持拍手" : "Racket hand"} value={handed} options={HANDED} onChange={setHanded} />
          <ChoiceRow label={zh ? "年龄段" : "Age"} value={age} options={AGES} onChange={setAge} />
          <ChoiceRow label={zh ? "自评水平" : "Self-rated level"} value={level} options={LEVELS} onChange={setLevel} />
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => start(false)}
              className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              {busy ? (zh ? "上传中…" : "Uploading…") : zh ? "开始测评" : "Start"}
            </button>
            {sampleOk ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => start(true)}
                className="rounded-lg border border-border px-4 py-2 text-sm"
              >
                {zh ? "没有录像？用样例试一下" : "Try the sample"}
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      {jobId && status?.status !== "done" ? (
        <section className="rounded-xl border border-border bg-card p-4">
          <h2 className="text-base font-extrabold">
            {status?.status === "error" ? (zh ? "分析失败" : "Analysis failed") : zh ? "分析中" : "Analyzing"}
          </h2>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-primary" style={{ width: `${Math.max(0, Math.min(100, status?.progress || 0))}%` }} />
          </div>
          <p className="mt-2 text-sm text-muted-foreground">{queued}</p>
          {error ? <p className="mt-2 text-sm text-destructive">{error}</p> : null}
        </section>
      ) : null}

      {report ? (
        <section className="space-y-4">
          <div className="rounded-xl border border-border bg-card p-4">
            <p className="text-4xl font-extrabold text-foreground">{fmt(report.score, 1)}</p>
            <p className="mt-1 text-base font-semibold">{report.ai?.headline || (zh ? "测评完成" : "Report ready")}</p>
            {report.ai?.ntrp ? <p className="mt-1 text-sm">NTRP {report.ai.ntrp}</p> : null}
            {report.ai?.ntrp_note ? <p className="mt-1 text-sm text-muted-foreground">{report.ai.ntrp_note}</p> : null}
            <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
              {report.player ? <span className="rounded-full bg-muted px-2 py-1">{report.player}</span> : null}
              {report.technique_label ? <span className="rounded-full bg-muted px-2 py-1">{report.technique_label}</span> : null}
              {report.profile?.level ? (
                <span className="rounded-full bg-muted px-2 py-1">{zh ? `自评 ${report.profile.level}` : report.profile.level}</span>
              ) : null}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-4">
            <h2 className="text-base font-extrabold">{zh ? "六维能力" : "Six dimensions"}</h2>
            <div className="mt-3 space-y-3">
              {(report.hexagon || []).map((dim) => (
                <div key={dim.name}>
                  <div className="flex items-center justify-between text-sm">
                    <span>{dim.name}</span>
                    <b>{fmt(dim.score, 1)}</b>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full bg-primary" style={{ width: `${((dim.score || 0) / 5) * 100}%` }} />
                  </div>
                  {dim.basis ? <p className="mt-1 text-xs text-muted-foreground">{dim.basis}</p> : null}
                  {dim.name && comments[dim.name] ? <p className="mt-1 text-sm">{comments[dim.name]}</p> : null}
                </div>
              ))}
            </div>
          </div>

          {checks.length ? (
            <div className="rounded-xl border border-border bg-card p-4">
              <h2 className="text-base font-extrabold">{zh ? "技术要点" : "Technique checks"}</h2>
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
                            style={{ width: `${item.total ? Math.round((100 * (item.done || 0)) / item.total) : 0}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div className="rounded-xl border border-border bg-card p-4">
            <h2 className="text-base font-extrabold">{zh ? "骨骼分析视频" : "Skeleton video"}</h2>
            <div className="mt-3 space-y-3">
              {(report.views || []).map((view) => (
                <div key={view.data?.view_label || view.video_url}>
                  <p className="mb-1 text-sm font-semibold">{view.data?.view_label}</p>
                  {view.video_url ? (
                    <video className="w-full rounded-lg" controls playsInline preload="metadata" poster={view.cover_url || undefined} src={view.video_url} />
                  ) : (
                    <p className="text-sm text-muted-foreground">{zh ? "骨骼视频生成中…" : "Skeleton video is still rendering…"}</p>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-4">
            <h2 className="text-base font-extrabold">{zh ? "技术数据" : "Measurements"}</h2>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-muted-foreground">{zh ? "击球次数" : "Contacts"}</dt>
                <dd className="text-lg font-bold">{report.n_swings || 0}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{zh ? "预估球速" : "Ball speed"}</dt>
                <dd className="text-lg font-bold">{fmt(summary?.ball_kmh?.avg)} km/h</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{zh ? "手腕速度" : "Wrist speed"}</dt>
                <dd className="text-lg font-bold">{fmt(summary?.wrist_kmh?.avg)} km/h</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{zh ? "重心稳定性" : "Balance"}</dt>
                <dd className="text-lg font-bold">{summary?.cog_level || "–"}</dd>
              </div>
              <div className="col-span-2">
                <dt className="text-muted-foreground">{zh ? "肘关节角度（引拍 → 击球 → 随挥）" : "Elbow (takeback → contact → follow)"}</dt>
                <dd className="font-bold">
                  {fmt(summary?.elbow_takeback?.avg)}° → {fmt(summary?.elbow_contact?.avg)}° → {fmt(summary?.elbow_follow?.avg)}°
                </dd>
              </div>
            </dl>
          </div>

          {shots.length ? (
            <div className="rounded-xl border border-border bg-card p-4">
              <h2 className="text-base font-extrabold">{zh ? "击球画面" : "Contact frames"}</h2>
              <div className="mt-3 grid grid-cols-2 gap-3">
                {shots.map((swing) => (
                  <figure key={`${swing.view}-${swing.index}`}>
                    <img src={swing.contact_image_url} alt="" className="w-full rounded-lg" />
                    <figcaption className="mt-1 text-xs text-muted-foreground">
                      {zh ? `第 ${swing.index} 拍` : `#${swing.index}`} · {swing.stroke_label} · {fmt(swing.ball_kmh)} km/h
                    </figcaption>
                  </figure>
                ))}
              </div>
            </div>
          ) : null}

          <div className="rounded-xl border border-border bg-card p-4">
            <h2 className="text-base font-extrabold">{zh ? "教练点评" : "Coach notes"}</h2>
            {report.ai?.status === "pending" ? (
              <p className="mt-2 text-sm text-muted-foreground">{zh ? "教练正在写点评…" : "The coach note is being written…"}</p>
            ) : report.ai?.status === "error" ? (
              <div className="mt-2 space-y-2">
                <p className="text-sm text-destructive">{report.ai.message}</p>
                <button type="button" onClick={() => void regenerate()} className="rounded-lg border border-border px-3 py-1.5 text-sm">
                  {zh ? "重新生成点评" : "Regenerate"}
                </button>
              </div>
            ) : (
              <div className="mt-2 space-y-3 text-sm leading-6">
                <p>{report.ai?.summary}</p>
                <div>
                  <h3 className="font-semibold">{zh ? "做得好的" : "Strengths"}</h3>
                  <ul className="list-disc pl-5">{(report.ai?.strengths || []).map((item) => <li key={item}>{item}</li>)}</ul>
                </div>
                <div>
                  <h3 className="font-semibold">{zh ? "需要改进" : "To improve"}</h3>
                  <ul className="list-disc pl-5">{(report.ai?.problems || []).map((item) => <li key={item}>{item}</li>)}</ul>
                </div>
                <div>
                  <h3 className="font-semibold">{zh ? "训练建议" : "Drills"}</h3>
                  <ul className="list-disc pl-5">{(report.ai?.drills || []).map((item) => <li key={item}>{item}</li>)}</ul>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            className="rounded-lg border border-border px-4 py-2 text-sm"
            onClick={() => {
              setJobId("");
              setReport(null);
              setStatus(null);
              window.history.replaceState(null, "", window.location.pathname);
            }}
          >
            {zh ? "再测一次" : "Assess again"}
          </button>
        </section>
      ) : null}

      {!jobId && recent.length ? (
        <section className="rounded-xl border border-border bg-card p-4">
          <h2 className="text-base font-extrabold">{zh ? "最近的报告" : "Recent reports"}</h2>
          <ul className="mt-3 space-y-2">
            {recent.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="w-full rounded-lg px-2 py-2 text-left hover:bg-muted/40"
                  onClick={() => setJobId(item.id)}
                >
                  <span className="block text-sm font-semibold">{item.player || (zh ? "学员" : "Player")}</span>
                  <span className="block text-xs text-muted-foreground">
                    {item.score != null ? `${fmt(item.score, 1)} 分 · ` : ""}
                    {item.nSwings != null ? `${item.nSwings} 拍 · ` : ""}
                    {(item.createdAt || "").slice(5, 16).replace("T", " ")}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </main>
  );
}
