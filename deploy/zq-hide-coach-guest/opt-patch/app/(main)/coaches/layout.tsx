import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { COACH_HIDDEN_REDIRECT, SHOW_COACH_TAB } from "@/lib/feature-flags";

/**
 * ZQ-211: /coaches lists certified coaches. Hide with the Coach tab.
 * Deep links land on 排行榜 instead of a blank page.
 */
export default function CoachesLayout({ children }: { children: ReactNode }) {
  if (!SHOW_COACH_TAB) {
    redirect(COACH_HIDDEN_REDIRECT);
  }
  return children;
}
