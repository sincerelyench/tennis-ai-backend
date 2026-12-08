"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiGet, apiPost } from "@/lib/client-api";

type AppRow = {
  id: string;
  displayName: string;
  username: string;
  city: string;
  area: string;
  nearestCourt: string;
  bio: string;
  certStatus: string;
  createdAt: string;
  certificates?: { url: string; name: string }[];
  reviewNote?: string;
};

export default function AdminPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [pending, setPending] = useState<AppRow[]>([]);
  const [certified, setCertified] = useState<AppRow[]>([]);
  const [rejected, setRejected] = useState<AppRow[]>([]);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");

  const load = useCallback(async () => {
    const sess = await apiGet<{
      ok?: boolean;
      account?: { role?: string; displayName?: string };
    }>("/api/auth/session");
    if (!sess.ok || !sess.account) {
      router.replace("/login");
      return;
    }
    if (sess.account.role !== "admin") {
      router.replace("/status");
      return;
    }
    setName(sess.account.displayName || "Admin");
    const data = await apiGet<{
      ok?: boolean;
      error?: string;
      pending?: AppRow[];
      certified?: AppRow[];
      rejected?: AppRow[];
    }>("/api/admin/applications");
    if (!data.ok) {
      setError(data.error || "加载失败");
      return;
    }
    setPending(data.pending || []);
    setCertified(data.certified || []);
    setRejected(data.rejected || []);
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  async function review(accountId: string, decision: "certified" | "rejected") {
    setBusyId(accountId);
    setError("");
    const note =
      decision === "rejected"
        ? window.prompt("拒绝原因（可选）") || ""
        : "";
    const data = await apiPost<{ ok?: boolean; error?: string }>("/api/admin/review", {
      accountId,
      decision,
      note,
    });
    setBusyId("");
    if (!data.ok) {
      setError(data.error || "操作失败");
      return;
    }
    await load();
  }

  async function logout() {
    await apiPost("/api/auth/logout");
    router.push("/login");
  }

  function Card({ row, actions }: { row: AppRow; actions?: boolean }) {
    return (
      <article className="msg panel" style={{ marginBottom: 12 }}>
        <div className="meta">
          {row.displayName}（{row.username}）· {row.city} / {row.area}
        </div>
        <p className="sub" style={{ margin: "6px 0" }}>
          球场：{row.nearestCourt || "—"}
        </p>
        <p>{row.bio}</p>
        {row.certificates?.length ? (
          <ul>
            {row.certificates.map((c) => (
              <li key={c.url}>
                <a href={c.url} target="_blank" rel="noreferrer">
                  {c.name || "证书"}
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="err">未上传证书</p>
        )}
        {row.reviewNote ? <p className="sub">备注：{row.reviewNote}</p> : null}
        {actions ? (
          <div className="row" style={{ marginTop: 10 }}>
            <button
              type="button"
              className="btn"
              disabled={busyId === row.id}
              onClick={() => void review(row.id, "certified")}
            >
              通过认证
            </button>
            <button
              type="button"
              className="btn secondary"
              disabled={busyId === row.id}
              onClick={() => void review(row.id, "rejected")}
            >
              拒绝
            </button>
          </div>
        ) : null}
      </article>
    );
  }

  return (
    <main className="shell">
      <p className="sub" style={{ marginBottom: 4 }}>
        涨球乐 · 管理员
      </p>
      <h1 className="brand">教练资格审核</h1>
      <p className="sub">
        {name}：在此审核教练注册申请。本页不是学员留言收件箱。
      </p>
      <div className="nav">
        <button type="button" onClick={() => void logout()}>
          退出
        </button>
      </div>
      {error ? <p className="err">{error}</p> : null}

      <h2 style={{ fontFamily: "var(--font-display)" }}>待审核（{pending.length}）</h2>
      {!pending.length ? <p className="sub">暂无待审申请</p> : null}
      {pending.map((row) => (
        <Card key={row.id} row={row} actions />
      ))}

      <h2 style={{ fontFamily: "var(--font-display)" }}>已认证（{certified.length}）</h2>
      {certified.map((row) => (
        <Card key={row.id} row={row} />
      ))}

      <h2 style={{ fontFamily: "var(--font-display)" }}>已拒绝（{rejected.length}）</h2>
      {rejected.map((row) => (
        <Card key={row.id} row={row} />
      ))}
    </main>
  );
}
