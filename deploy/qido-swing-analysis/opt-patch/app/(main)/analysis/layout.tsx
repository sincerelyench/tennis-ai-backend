"use client";

import type { ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { PLAYER_DEFAULT_TAB, SHOW_ANALYSIS_TAB } from "@/lib/feature-flags";

/**
 * When the Analysis bottom tab is hidden, soft-redirect most /analysis*
 * routes to 约球 — except 全场/比赛录制 and 挥拍测评.
 */
export default function AnalysisLayout({ children }: { children: ReactNode }) {
  const pathname = usePathname() || "";
  const router = useRouter();
  const allowMatch =
    pathname === "/analysis/match" || pathname.startsWith("/analysis/match/");
  const allowSwing =
    pathname === "/analysis/swing" || pathname.startsWith("/analysis/swing/");

  useEffect(() => {
    if (SHOW_ANALYSIS_TAB) return;
    if (allowMatch || allowSwing) return;
    router.replace(PLAYER_DEFAULT_TAB);
  }, [SHOW_ANALYSIS_TAB, allowMatch, allowSwing, router]);

  if (SHOW_ANALYSIS_TAB || allowMatch || allowSwing) {
    return children;
  }
  return null;
}
