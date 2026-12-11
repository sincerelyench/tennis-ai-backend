import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { COACH_HIDDEN_REDIRECT, SHOW_COACH_TAB } from "@/lib/feature-flags";

/**
 * ZQ-202: when Coach tab is temporarily hidden, any /coach deep link
 * lands on 排行榜 so users are not stuck / white-screened.
 * Flip SHOW_COACH_TAB to true + rebuild to restore the page in place.
 */
export default function CoachLayout({ children }: { children: ReactNode }) {
  if (!SHOW_COACH_TAB) {
    redirect(COACH_HIDDEN_REDIRECT);
  }
  return children;
}
