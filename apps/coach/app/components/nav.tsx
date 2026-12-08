"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { apiPost } from "@/lib/client-api";

const links = [
  { href: "/dashboard", label: "看板" },
  { href: "/inbox", label: "收件箱" },
  { href: "/profile", label: "我的介绍" },
];

export function CoachNav({ name }: { name?: string }) {
  const pathname = usePathname();
  const router = useRouter();

  async function logout() {
    await apiPost("/api/auth/logout");
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="nav">
      {links.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          aria-current={pathname === l.href ? "page" : undefined}
        >
          {l.label}
        </Link>
      ))}
      {name ? (
        <span style={{ color: "var(--muted)", alignSelf: "center" }}>{name}</span>
      ) : null}
      <button type="button" onClick={() => void logout()}>
        退出
      </button>
    </div>
  );
}
