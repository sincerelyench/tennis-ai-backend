"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { apiGet } from "@/lib/client-api";

export default function Home() {
  const router = useRouter();
  useEffect(() => {
    void (async () => {
      const sess = await apiGet<{
        ok?: boolean;
        account?: { role?: string; certStatus?: string };
      }>("/api/auth/session");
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
      router.replace("/status");
    })();
  }, [router]);
  return (
    <main className="shell">
      <p className="sub">加载中…</p>
    </main>
  );
}
