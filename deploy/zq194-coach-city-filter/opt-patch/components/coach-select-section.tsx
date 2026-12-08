"use client";

/**
 * Embed published-coach list inside the Coach tab (city-filtered browse).
 * ZQ-194: city filter lives in PlayerCoachPicker; compose-first send stays in coach-view.
 */
import { PlayerCoachPicker } from "@/components/player-coach-picker";
import type { PublishedCoachCard } from "@/lib/coach-selection";

type Locale = "zh" | "en";

type Props = {
  locale?: Locale;
  onSelect?: (coachId: string, card?: PublishedCoachCard) => void;
  onCityChange?: (cityId: string, coaches: PublishedCoachCard[]) => void;
  className?: string;
};

export function CoachSelectSection({
  locale = "zh",
  onSelect,
  onCityChange,
  className,
}: Props) {
  return (
    <section
      className={className}
      data-coach-select-published="true"
      data-coach-select-compact="true"
      data-zq="194"
      aria-label={locale === "zh" ? "本城认证教练" : "Certified coaches"}
    >
      <PlayerCoachPicker
        locale={locale}
        onCityChange={onCityChange}
        onSelect={(coachId, card) => {
          onSelect?.(coachId, card);
        }}
      />
    </section>
  );
}

export default CoachSelectSection;
