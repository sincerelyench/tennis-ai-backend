"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CoachNav } from "../components/nav";
import { apiGet, apiPut } from "@/lib/client-api";

type Account = {
  displayName: string;
  coachId: string;
  username: string;
  specialty: string;
  achievements: string;
  styleTagline: string;
  typicalReplyWindow: string;
};

export default function ProfilePage() {
  const router = useRouter();
  const [account, setAccount] = useState<Account | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [specialty, setSpecialty] = useState("");
  const [achievements, setAchievements] = useState("");
  const [styleTagline, setStyleTagline] = useState("");
  const [typicalReplyWindow, setTypicalReplyWindow] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [okMsg, setOkMsg] = useState("");

  useEffect(() => {
    void (async () => {
      const sess = await apiGet<{ ok?: boolean; account?: Account }>("/api/auth/session");
      if (!sess.ok || !sess.account) {
        router.replace("/login");
        return;
      }
      setAccount(sess.account);
      setDisplayName(sess.account.displayName || "");
      setSpecialty(sess.account.specialty || "");
      setAchievements(sess.account.achievements || "");
      setStyleTagline(sess.account.styleTagline || "");
      setTypicalReplyWindow(sess.account.typicalReplyWindow || "");
    })();
  }, [router]);

  async function onSave(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setOkMsg("");
    const data = await apiPut<{
      ok?: boolean;
      error?: string;
      account?: Account;
      studentSync?: { synced?: boolean; warning?: string };
    }>("/api/profile", {
      displayName,
      specialty,
      achievements,
      styleTagline,
      typicalReplyWindow,
    });
    setBusy(false);
    if (!data.ok || !data.account) {
      setError(data.error || "保存失败");
      return;
    }
    setAccount(data.account);
    if (data.studentSync?.synced) {
      setOkMsg("已保存，并同步到学员侧教练介绍");
    } else if (data.studentSync?.warning) {
      setOkMsg(`已保存到 Coach 本地（学员侧：${data.studentSync.warning}）`);
    } else {
      setOkMsg("已保存");
    }
  }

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
      <p className="sub">填写自己的介绍，学员在教练卡片展开后可见特长与成绩。</p>
      <CoachNav name={account.displayName} />

      <form className="panel" onSubmit={(e) => void onSave(e)}>
        <label>
          显示名
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            maxLength={40}
            required
          />
        </label>
        <label>
          目录 coachId
          <input value={account.coachId} disabled />
        </label>
        <label>
          特长 / 认证介绍
          <textarea
            value={specialty}
            onChange={(e) => setSpecialty(e.target.value)}
            maxLength={400}
            placeholder={"每行一条，例如：\nGPTCA B级教练员认证\n国家职业资格认证"}
          />
        </label>
        <label>
          成绩履历
          <textarea
            value={achievements}
            onChange={(e) => setAchievements(e.target.value)}
            maxLength={1200}
            placeholder="可多行填写比赛成绩与履历"
          />
        </label>
        <label>
          一句话定位（可选）
          <input
            value={styleTagline}
            onChange={(e) => setStyleTagline(e.target.value)}
            maxLength={200}
            placeholder="如：擅长底线与步伐纠正"
          />
        </label>
        <label>
          一般回复时间
          <input
            value={typicalReplyWindow}
            onChange={(e) => setTypicalReplyWindow(e.target.value)}
            maxLength={80}
            placeholder="如：一般 24 小时内回复"
          />
        </label>
        {error ? <p className="err">{error}</p> : null}
        {okMsg ? <p className="ok">{okMsg}</p> : null}
        <div className="row">
          <button className="btn" type="submit" disabled={busy}>
            {busy ? "保存中…" : "保存介绍"}
          </button>
        </div>
      </form>
    </main>
  );
}
