"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { apiGet, apiPost } from "@/lib/client-api";

type Account = {
  displayName: string;
  role: string;
  certStatus: "pending" | "certified" | "rejected";
  city: string;
  area: string;
  nearestCourt: string;
  bio: string;
  reviewNote?: string;
  certificates?: { url: string; name: string }[];
};

export default function StatusPage() {
  const router = useRouter();
  const [account, setAccount] = useState<Account | null>(null);

  useEffect(() => {
    void (async () => {
      const sess = await apiGet<{ ok?: boolean; account?: Account }>("/api/auth/session");
      if (!sess.ok || !sess.account) {
        router.replace("/login");
        return;
      }
      if (sess.account.role === "admin") {
        router.replace("/admin");
        return;
      }
      if (sess.account.certStatus === "certified") {
        router.replace("/inbox");
        return;
      }
      setAccount(sess.account);
    })();
  }, [router]);

  async function logout() {
    await apiPost("/api/auth/logout");
    router.push("/login");
  }

  if (!account) {
    return (
      <main className="shell">
        <p className="sub">加载中…</p>
      </main>
    );
  }

  const statusLabel =
    account.certStatus === "pending"
      ? "认证审核中"
      : account.certStatus === "rejected"
        ? "未通过认证"
        : "已认证";

  return (
    <main className="shell">
      <p className="sub" style={{ marginBottom: 4 }}>
        涨球乐 · Coach
      </p>
      <h1 className="brand">认证状态</h1>
      <p className="sub">
        {account.displayName}，当前：<strong style={{ color: "var(--accent)" }}>{statusLabel}</strong>
        。通过审核后才能进入学员留言主页。
      </p>

      <div className="panel" style={{ marginTop: 24 }}>
        <p className="sub" style={{ marginTop: 0 }}>
          城市 / 区域：{account.city || "—"} · {account.area || "—"}
        </p>
        <p className="sub">最近球场：{account.nearestCourt || "—"}</p>
        <p>{account.bio}</p>
        {account.reviewNote ? (
          <p className="err">审核备注：{account.reviewNote}</p>
        ) : null}
        {account.certificates?.length ? (
          <div style={{ marginTop: 12 }}>
            <p className="sub">已提交证书</p>
            <ul>
              {account.certificates.map((c) => (
                <li key={c.url}>
                  <a href={c.url} target="_blank" rel="noreferrer">
                    {c.name || c.url}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <div className="row" style={{ marginTop: 16 }}>
          <Link className="btn secondary" href="/profile">
            完善资料
          </Link>
          <button type="button" className="btn secondary" onClick={() => void logout()}>
            退出
          </button>
        </div>
      </div>
    </main>
  );
}
