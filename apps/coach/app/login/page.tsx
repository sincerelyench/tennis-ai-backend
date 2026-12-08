"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { apiPost } from "@/lib/client-api";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const fd = new FormData(e.currentTarget);
    const data = await apiPost<{
      ok?: boolean;
      error?: string;
      next?: string;
    }>("/api/auth/login", {
      username: String(fd.get("username") || ""),
      password: String(fd.get("password") || ""),
    });
    setBusy(false);
    if (!data.ok) {
      setError(data.error || "登录失败");
      return;
    }
    router.push(data.next || "/status");
    router.refresh();
  }

  return (
    <main className="shell">
      <p className="sub" style={{ marginBottom: 4 }}>
        涨球乐
      </p>
      <h1 className="brand">
        Coach<span>.</span>
      </h1>
      <p className="sub">教练后台：认证审核通过后可回复学员留言与约练。</p>

      <form className="panel" style={{ marginTop: 28, maxWidth: 420 }} onSubmit={onSubmit}>
        <label>
          用户名
          <input name="username" autoComplete="username" required />
        </label>
        <label>
          密码
          <input name="password" type="password" autoComplete="current-password" required />
        </label>
        {error ? <p className="err">{error}</p> : null}
        <div className="row">
          <button className="btn" type="submit" disabled={busy}>
            {busy ? "登录中…" : "登录"}
          </button>
          <Link href="/register">注册教练账号</Link>
        </div>
      </form>
    </main>
  );
}
