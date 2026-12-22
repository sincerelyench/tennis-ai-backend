import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { COACH_HIDDEN_REDIRECT, SHOW_COACH_TAB } from "@/lib/feature-flags";

/**
 * ZQ-211: leftover guest leaderboard still advertises 教练介绍.
 * Send guests to the current 排行榜 while Coach is hidden.
 */
export default function GuestLeaderboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  if (!SHOW_COACH_TAB) {
    redirect(COACH_HIDDEN_REDIRECT);
  }
  return children;
}
