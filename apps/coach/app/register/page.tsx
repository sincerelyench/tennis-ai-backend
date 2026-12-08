"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { apiUrl } from "@/lib/client-api";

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
    const form = e.currentTarget;
    const fd = new FormData(form);
    // Strip any accidental catalog fields — internal assign only
    fd.delete("coachId");
    const res = await fetch(apiUrl("/api/auth/register"), {
      method: "POST",
      credentials: "include",
      body: fd,
    });
    const data = (await res.json()) as {
      ok?: boolean;
      error?: string;
      message?: string;
      next?: string;
    };
    setBusy(false);
    if (!data.ok) {
      setError(data.error || "注册失败");
      return;
    }
    setOk(data.message || "注册成功，请登录后查看认证状态");
    setTimeout(() => router.push("/login"), 700);
  }

  return (
    <main className="shell">
      <p className="sub" style={{ marginBottom: 4 }}>
        涨球乐 · Coach
      </p>
      <h1 className="brand">注册教练</h1>
      <p className="sub">
        提交后进入认证审核。目录教练由内部分配，注册页不选 catalog。通过审核后才能进入留言主页。
      </p>

      <form
        className="panel"
        style={{ marginTop: 28, maxWidth: 520 }}
        onSubmit={(e) => void onSubmit(e)}
        encType="multipart/form-data"
      >
        <label>
          用户名
          <input name="username" required placeholder="登录用户名" autoComplete="username" />
        </label>
        <label>
          显示名
          <input name="displayName" required placeholder="对外展示名" />
        </label>
        <label>
          密码
          <input
            name="password"
            type="password"
            required
            minLength={4}
            autoComplete="new-password"
          />
        </label>
        <label>
          城市
          <input name="city" required placeholder="如：无锡" />
        </label>
        <label>
          所在区域
          <input name="area" required placeholder="如：滨湖区 / 新区" />
        </label>
        <label>
          最近的球场
          <input name="nearestCourt" required placeholder="常活动的球场名称" />
        </label>
        <label>
          简介
          <textarea name="bio" required placeholder="执教经历、特长与教学风格" />
        </label>
        <label>
          证书（认证材料，可多选）
          <input
            name="certificates"
            type="file"
            accept="image/*,.pdf"
            multiple
            required
          />
        </label>
        {error ? <p className="err">{error}</p> : null}
        {ok ? <p className="ok">{ok}</p> : null}
        <div className="row">
          <button className="btn" type="submit" disabled={busy}>
            {busy ? "提交中…" : "提交注册"}
          </button>
          <Link href="/login">已有账号</Link>
        </div>
      </form>
    </main>
  );
}
