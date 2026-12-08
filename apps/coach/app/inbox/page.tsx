"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CoachNav } from "../components/nav";
import { apiGet, apiPost, apiUrl } from "@/lib/client-api";

type Account = {
  displayName: string;
  coachId: string;
};

type Msg = {
  id: string;
  text: string;
  at: string;
  from: "student" | "coach";
  fromName?: string;
  studentKey?: string;
  studentLabel?: string;
  kind?: string;
  status?: string;
  videoUrl?: string;
  videoName?: string;
};

export default function InboxPage() {
  const router = useRouter();
  const [account, setAccount] = useState<Account | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [source, setSource] = useState("");
  const [warning, setWarning] = useState("");
  const [selectedKey, setSelectedKey] = useState("");
  const [selectedLabel, setSelectedLabel] = useState("");
  const [text, setText] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const sess = await apiGet<{ ok?: boolean; account?: Account }>("/api/auth/session");
    if (!sess.ok || !sess.account) {
      router.replace("/login");
      return;
    }
    setAccount(sess.account);
    const inbox = await apiGet<{
      messages?: Msg[];
      source?: string;
      warning?: string;
    }>("/api/inbox");
    setMessages(inbox.messages || []);
    setSource(inbox.source || "");
    setWarning(inbox.warning || "");
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onReply(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const data = await apiPost<{ ok?: boolean; error?: string }>("/api/inbox/reply", {
      text,
      videoUrl: videoUrl || undefined,
      studentKey: selectedKey || undefined,
      studentLabel: selectedLabel || undefined,
    });
    setBusy(false);
    if (!data.ok) {
      setError(data.error || "发送失败");
      return;
    }
    setText("");
    setVideoUrl("");
    await load();
  }

  async function onUpload(file: File | null) {
    if (!file) return;
    setBusy(true);
    setError("");
    const fd = new FormData();
    fd.append("video", file);
    const res = await fetch(apiUrl("/api/inbox/upload"), {
      method: "POST",
      credentials: "include",
      body: fd,
    });
    const data = (await res.json()) as { ok?: boolean; videoUrl?: string; error?: string };
    setBusy(false);
    if (!data.ok || !data.videoUrl) {
      setError(data.error || "上传失败");
      return;
    }
    setVideoUrl(data.videoUrl);
  }

  async function invitePractice() {
    if (!selectedKey) {
      setError("请先点选一条学员留言，再发起约练");
      return;
    }
    setBusy(true);
    setError("");
    const data = await apiPost<{ ok?: boolean; error?: string }>("/api/practice-invite", {
      studentKey: selectedKey,
      studentLabel: selectedLabel || undefined,
      note: "邀请线下约练",
    });
    setBusy(false);
    if (!data.ok) {
      setError(data.error || "约练失败");
      return;
    }
    await load();
  }

  if (!account) {
    return (
      <main className="shell">
        <p className="sub">加载中…</p>
      </main>
    );
  }

  const threadKeys = Array.from(
    new Set(
      messages
        .map((m) => m.studentKey || (m.from === "student" ? m.id : ""))
        .filter(Boolean),
    ),
  );

  return (
    <main className="shell">
      <p className="sub" style={{ marginBottom: 4 }}>
        涨球乐 · {account.coachId}
      </p>
      <h1 className="brand">收件箱</h1>
      <p className="sub">
        来源 {source || "—"}
        {warning ? ` · ${warning}` : ""}
      </p>
      <CoachNav name={account.displayName} />

      <div className="panel">
        <div className="row" style={{ marginBottom: 12 }}>
          <span className="sub" style={{ margin: 0 }}>
            学员线程
          </span>
          {threadKeys.map((k) => {
            const sample = messages.find((m) => m.studentKey === k);
            const label = sample?.studentLabel || sample?.fromName || k;
            return (
              <button
                key={k}
                type="button"
                className="btn secondary"
                onClick={() => {
                  setSelectedKey(k);
                  setSelectedLabel(label);
                }}
                style={
                  selectedKey === k
                    ? { background: "var(--accent)", color: "var(--accent-ink)" }
                    : undefined
                }
              >
                {label}
              </button>
            );
          })}
        </div>

        <div>
          {messages
            .filter((m) => !selectedKey || m.studentKey === selectedKey || (!m.studentKey && m.from === "coach"))
            .slice()
            .reverse()
            .map((m) => (
              <article key={m.id} className="msg">
                <div className="meta">
                  {m.from === "student" ? "学员" : "教练"} · {m.fromName || "—"} ·{" "}
                  {new Date(m.at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}
                  {m.status === "pending" ? <span className="badge pending">待回复</span> : null}
                  {m.kind ? <span className="badge">{m.kind}</span> : null}
                </div>
                <div>{m.text}</div>
                {m.videoUrl ? (
                  <video controls src={m.videoUrl} preload="metadata">
                    <a href={m.videoUrl}>{m.videoName || "视频"}</a>
                  </video>
                ) : null}
              </article>
            ))}
          {!messages.length ? <p className="sub">暂无留言</p> : null}
        </div>
      </div>

      <form className="panel" onSubmit={onReply}>
        <h2 style={{ marginTop: 0, fontFamily: "var(--font-display)" }}>回复</h2>
        <label>
          文字
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="指导要点…"
          />
        </label>
        <label>
          视频 URL（可选）
          <input
            value={videoUrl}
            onChange={(e) => setVideoUrl(e.target.value)}
            placeholder="https://… 或上传后自动填入"
          />
        </label>
        <label>
          上传自己的视频
          <input
            type="file"
            accept="video/*"
            onChange={(e) => void onUpload(e.target.files?.[0] || null)}
          />
        </label>
        {error ? <p className="err">{error}</p> : null}
        <div className="row">
          <button className="btn" type="submit" disabled={busy}>
            发送回复
          </button>
          <button
            className="btn secondary"
            type="button"
            disabled={busy}
            onClick={() => void invitePractice()}
          >
            约练（费用由学员定）
          </button>
        </div>
        <p className="sub">约练不设教练报价；场地/课时费由学员决定后回填。</p>
      </form>
    </main>
  );
}
