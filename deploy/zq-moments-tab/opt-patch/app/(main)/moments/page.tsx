import { MomentsView } from "@/components/moments-view";
import { pageTitle } from "@/lib/i18n/page-meta";
import { DEFAULT_CITY_ID } from "@/lib/cities";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return pageTitle({ en: "Moments", zh: "动态" });
}

/** ZQ-203: bottom-nav 「动态」(第3个 Tab) — all match summaries + match videos. */
export default function MomentsPage() {
  return <MomentsView initialCityId={DEFAULT_CITY_ID} />;
}
