"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { apiPost } from "@/lib/client-api";

export default function RegisterPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setOk("");
    const fd = new FormData(e.currentTarget);
    const data = await apiPost<{ ok?: boolean; error?: string }>("/api/auth/register", {
      username: String(fd.get("username") || ""),
      password: String(fd.get("password") || ""),
      displayName: String(fd.get("displayName") || ""),
      coachId: String(fd.get("coachId") || ""),
    });
    setBusy(false);
    if (!data.ok) {
      setError(data.error || "注册失败");
      return;
    }
    setOk("注册成功，请登录");
    setTimeout(() => router.push("/login"), 600);
  }

  return (
    <main className="shell">
      <p className="sub" style={{ marginBottom: 4 }}>
        涨球乐 · Coach
      </p>
      <h1 className="brand">注册教练</h1>
      <p className="sub">
        写入独立 <code>coach_accounts</code>（本地 JSON / 待批 Postgres）。不会创建学员账号。
      </p>

      <form className="panel" style={{ marginTop: 28, maxWidth: 480 }} onSubmit={onSubmit}>
        <label>
          用户名
          <input name="username" required placeholder="nange" />
        </label>
        <label>
          显示名
          <input name="displayName" required placeholder="南哥" />
        </label>
        <label>
          目录 coachId
          <input name="coachId" required placeholder="nan_ge" defaultValue="nan_ge" />
        </label>
        <label>
          密码
          <input name="password" type="password" required minLength={4} />
        </label>
        {error ? <p className="err">{error}</p> : null}
        {ok ? <p className="ok">{ok}</p> : null}
        <div className="row">
          <button className="btn" type="submit" disabled={busy}>
            {busy ? "提交中…" : "注册"}
          </button>
          <Link href="/login">已有账号</Link>
        </div>
      </form>
    </main>
  );
}
