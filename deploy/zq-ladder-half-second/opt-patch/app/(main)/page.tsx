import { redirect } from "next/navigation";

/**
 * ZQ-206: 打开默认进排行榜（prefs）。
 * 「我的」迁到 /profile（apply 时把原 root 页挪过去并改底栏 href）。
 */
export default function HomePage() {
  redirect("/ladder");
}
