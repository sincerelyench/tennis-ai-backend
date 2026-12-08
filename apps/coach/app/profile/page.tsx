"use client";

import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CoachNav } from "../components/nav";
import { apiGet, apiPut, apiUrl } from "@/lib/client-api";

type Cert = { url: string; name: string; uploadedAt: string };

type Account = {
  displayName: string;
  coachId: string;
  username: string;
  role: string;
  certStatus: string;
  city: string;
  area: string;
  nearestCourt: string;
  bio: string;
  specialty: string;
  achievements: string;
  styleTagline: string;
  typicalReplyWindow: string;
  certificates: Cert[];
};

export default function ProfilePage() {
  const router = useRouter();
  const [account, setAccount] = useState<Account | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [city, setCity] = useState("");
  const [area, setArea] = useState("");
  const [nearestCourt, setNearestCourt] = useState("");
  const [bio, setBio] = useState("");
  const [specialty, setSpecialty] = useState("");
  const [achievements, setAchievements] = useState("");
  const [styleTagline, setStyleTagline] = useState("");
  const [typicalReplyWindow, setTypicalReplyWindow] = useState("");
  const [certificates, setCertificates] = useState<Cert[]>([]);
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
      if (sess.account.role === "admin") {
        router.replace("/admin");
        return;
      }
      setAccount(sess.account);
      setDisplayName(sess.account.displayName || "");
      setCity(sess.account.city || "");
      setArea(sess.account.area || "");
      setNearestCourt(sess.account.nearestCourt || "");
      setBio(sess.account.bio || "");
      setSpecialty(sess.account.specialty || "");
      setAchievements(sess.account.achievements || "");
      setStyleTagline(sess.account.styleTagline || "");
      setTypicalReplyWindow(sess.account.typicalReplyWindow || "");
      setCertificates(sess.account.certificates || []);
    })();
  }, [router]);

  async function onUploadCert(file: File | null) {
    if (!file) return;
    setBusy(true);
    setError("");
    const fd = new FormData();
    fd.append("certificate", file);
    const res = await fetch(apiUrl("/api/certs/upload"), {
      method: "POST",
      credentials: "include",
      body: fd,
    });
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      certificate?: Cert;
    };
    setBusy(false);
    if (!data.ok || !data.certificate) {
      setError(data.error || "证书上传失败");
      return;
    }
    setCertificates((prev) => [...prev, data.certificate!]);
  }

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
      city,
      area,
      nearestCourt,
      bio,
      specialty,
      achievements,
      styleTagline,
      typicalReplyWindow,
      certificates,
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
      setOkMsg(`已保存（${data.studentSync.warning}）`);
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
      <p className="sub">
        认证状态：{account.certStatus === "certified" ? "已认证" : account.certStatus === "rejected" ? "未通过" : "审核中"}
        。内部 coachId 只读。
      </p>
      {account.certStatus === "certified" ? (
        <CoachNav name={account.displayName} />
      ) : (
        <div className="nav">
          <a href="/status">认证状态</a>
        </div>
      )}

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
          内部 coachId（系统分配）
          <input value={account.coachId} disabled />
        </label>
        <label>
          城市
          <input value={city} onChange={(e) => setCity(e.target.value)} required />
        </label>
        <label>
          所在区域
          <input value={area} onChange={(e) => setArea(e.target.value)} required />
        </label>
        <label>
          最近的球场
          <input value={nearestCourt} onChange={(e) => setNearestCourt(e.target.value)} required />
        </label>
        <label>
          简介
          <textarea value={bio} onChange={(e) => setBio(e.target.value)} required />
        </label>
        <label>
          补传证书
          <input
            type="file"
            accept="image/*,.pdf"
            onChange={(e) => void onUploadCert(e.target.files?.[0] || null)}
          />
        </label>
        {certificates.length ? (
          <ul>
            {certificates.map((c) => (
              <li key={c.url}>
                <a href={c.url} target="_blank" rel="noreferrer">
                  {c.name}
                </a>
              </li>
            ))}
          </ul>
        ) : null}
        <label>
          特长 / 认证介绍（学员卡片）
          <textarea
            value={specialty}
            onChange={(e) => setSpecialty(e.target.value)}
            maxLength={400}
            placeholder={"每行一条认证或特长"}
          />
        </label>
        <label>
          成绩履历
          <textarea
            value={achievements}
            onChange={(e) => setAchievements(e.target.value)}
            maxLength={1200}
          />
        </label>
        <label>
          一句话定位（可选）
          <input
            value={styleTagline}
            onChange={(e) => setStyleTagline(e.target.value)}
            maxLength={200}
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
