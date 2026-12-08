"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CoachNav } from "../components/nav";
import { apiGet, apiPost, apiUrl } from "@/lib/client-api";

type Account = {
  displayName: string;
  coachId: string;
  role: string;
  certStatus: string;
};

type Card = {
  studentKey: string;
  studentLabel: string;
  studentLevel: string;
  studentProfile: string;
  latestText: string;
  latestAt: string;
  pendingCount: number;
  videoUrl?: string;
};

type Msg = {
  id: string;
  text: string;
  at: string;
  from: "student" | "coach";
  fromName?: string;
  studentKey?: string;
  studentLabel?: string;
  studentLevel?: string;
  studentProfile?: string;
  kind?: string;
  status?: string;
  videoUrl?: string;
  videoName?: string;
};

export default function InboxPage() {
  const router = useRouter();
  const [account, setAccount] = useState<Account | null>(null);
  const [cards, setCards] = useState<Card[]>([]);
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
    if (sess.account.role === "admin") {
      router.replace("/admin");
      return;
    }
    if (sess.account.certStatus !== "certified") {
      router.replace("/status");
      return;
    }
    setAccount(sess.account);
    const inbox = await apiGet<{
      ok?: boolean;
      error?: string;
      cards?: Card[];
      messages?: Msg[];
      source?: string;
      warning?: string;
      next?: string;
    }>("/api/inbox");
    if (!inbox.ok) {
      if (inbox.next) router.replace(inbox.next);
      setError(inbox.error || "加载失败");
      return;
    }
    setCards(inbox.cards || []);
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
      setError("请先选择一位学员");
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

  const threadMessages = messages
    .filter((m) => !selectedKey || m.studentKey === selectedKey || (!m.studentKey && m.from === "coach"))
    .slice()
    .reverse();

  return (
    <main className="shell">
      <p className="sub" style={{ marginBottom: 4 }}>
        涨球乐 · {account.coachId}
      </p>
      <h1 className="brand">学员留言</h1>
      <p className="sub">
        发给你的全部用户消息
        {source ? ` · 来源 ${source}` : ""}
        {warning ? ` · ${warning}` : ""}
      </p>
      <CoachNav name={account.displayName} />

      <div className="panel">
        <h2 style={{ marginTop: 0, fontFamily: "var(--font-display)", fontSize: "1.2rem" }}>
          消息列表
        </h2>
        {!cards.length ? <p className="sub">暂无学员留言</p> : null}
        {cards.map((c) => (
          <button
            key={c.studentKey}
            type="button"
            className="msg"
            style={{
              display: "block",
              width: "100%",
              textAlign: "left",
              background: selectedKey === c.studentKey ? "rgba(200,245,96,0.08)" : "transparent",
              border: 0,
              color: "inherit",
              cursor: "pointer",
              padding: "14px 0",
            }}
            onClick={() => {
              setSelectedKey(c.studentKey);
              setSelectedLabel(c.studentLabel);
            }}
          >
            <div className="meta">
              {c.studentLabel}
              {c.studentLevel ? <span className="badge">水平 {c.studentLevel}</span> : null}
              {c.pendingCount ? <span className="badge pending">待回复 {c.pendingCount}</span> : null}
            </div>
            {c.studentProfile ? <p className="sub" style={{ margin: "4px 0" }}>{c.studentProfile}</p> : null}
            <div>{c.latestText}</div>
            <div className="meta" style={{ marginTop: 6 }}>
              {new Date(c.latestAt).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}
            </div>
          </button>
        ))}
      </div>

      {selectedKey ? (
        <>
          <div className="panel">
            <h2 style={{ marginTop: 0, fontFamily: "var(--font-display)", fontSize: "1.2rem" }}>
              与 {selectedLabel} 的对话
            </h2>
            {threadMessages.map((m) => (
              <article key={m.id} className="msg">
                <div className="meta">
                  {m.from === "student" ? "学员" : "教练"} · {m.fromName || "—"} ·{" "}
                  {new Date(m.at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}
                  {m.status === "pending" ? <span className="badge pending">待回复</span> : null}
                </div>
                <div>{m.text}</div>
                {m.videoUrl ? (
                  <video controls src={m.videoUrl} preload="metadata">
                    <a href={m.videoUrl}>{m.videoName || "视频"}</a>
                  </video>
                ) : null}
              </article>
            ))}
          </div>

          <form className="panel" onSubmit={(e) => void onReply(e)}>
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
          </form>
        </>
      ) : null}
    </main>
  );
}
