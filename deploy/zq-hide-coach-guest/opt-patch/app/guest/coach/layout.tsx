import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { COACH_HIDDEN_REDIRECT, SHOW_COACH_TAB } from "@/lib/feature-flags";

/**
 * ZQ-211: leftover guest AI-coach surface. Redirect to 排行榜 while the
 * Coach tab is hidden so guests never see coach UI.
 */
export default function GuestCoachLayout({ children }: { children: ReactNode }) {
  if (!SHOW_COACH_TAB) {
    redirect(COACH_HIDDEN_REDIRECT);
  }
  return children;
}
