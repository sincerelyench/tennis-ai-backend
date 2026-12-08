"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CoachNav } from "../components/nav";
import { apiGet } from "@/lib/client-api";

type Account = {
  displayName: string;
  coachId: string;
  username: string;
};

type Stats = {
  incomeCents: number;
  replyCount: number;
  satisfactoryAnswers: number;
  feedbackTotal: number;
  stub: boolean;
};

export default function DashboardPage() {
  const router = useRouter();
  const [account, setAccount] = useState<Account | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    void (async () => {
      const sess = await apiGet<{ ok?: boolean; account?: Account }>("/api/auth/session");
      if (!sess.ok || !sess.account) {
        router.replace("/login");
        return;
      }
      setAccount(sess.account);
      const s = await apiGet<{ stats?: Stats }>("/api/stats");
      setStats(s.stats || null);
    })();
  }, [router]);

  if (!account) {
    return (
      <main className="shell">
        <p className="sub">加载中…</p>
      </main>
    );
  }

  return (
    <main className="shell">
      <p className="sub" style={{ marginBottom: 4 }}>
        涨球乐
      </p>
      <h1 className="brand">
        Coach<span>.</span>
      </h1>
      <p className="sub">
        {account.displayName} · 目录 {account.coachId}
        {stats?.stub ? " · 看板数据为 stub，接入结算后替换" : ""}
      </p>
      <CoachNav name={account.displayName} />

      <div className="grid">
        <div className="panel stat">
          <span>收入（分）</span>
          <strong>{stats?.incomeCents ?? 0}</strong>
        </div>
        <div className="panel stat">
          <span>回复次数</span>
          <strong>{stats?.replyCount ?? 0}</strong>
        </div>
        <div className="panel stat">
          <span>满意回答</span>
          <strong>{stats?.satisfactoryAnswers ?? 0}</strong>
        </div>
        <div className="panel stat">
          <span>反馈条数</span>
          <strong>{stats?.feedbackTotal ?? 0}</strong>
        </div>
      </div>
    </main>
  );
}
