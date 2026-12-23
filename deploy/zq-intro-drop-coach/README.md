# ZQ-212 · 介绍去掉「找教练」

登录介绍弹窗仍在登录前 / 登录时出现。产品名仍用「涨球乐」。

新文案：

- 导语：`多打球、约对手、看排名——让我们大家一起涨球。`
- 保留：①一起涨球 ②约到水平相当的球友 ③赛后看排名变化
- 去掉：导语里的「找教练」；第四点「AI 教练与真实网络教练」

PR #205（`cursor/hide-coach-guest-e72a`）曾要求保留「找教练」；该约束已废止，以本次文案为准。

本 kit **只改介绍文案与介绍列表第三项之后的教练卖点**。不改排行榜列、等级分/评分暂定文案、底栏旗标。叠在现网同树（动态 Tab、评分暂定、积分列头升降序、半秒缓存、积分赢球权重），不要从旧 `main` 空树重建。

## Apply（禁产机 next build）

```bash
# 生产：只打源码
bash deploy/zq-intro-drop-coach/scripts/apply-patch-only.sh /opt/tennis-ai

# 构建机（路径不是 /opt/tennis-ai）：从生产拉已叠好的源码树 → npm run build
# 然后只同步 .next
bash deploy/prod-offbox-build/scripts/sync-next-artifact.sh \
  --from /path/to/.next --root /opt/tennis-ai
# 或
OFFBOX_NEXT_ARTIFACT=/path/to/.next \
  bash deploy/zq-intro-drop-coach/scripts/apply-on-server.sh /opt/tennis-ai
systemctl restart tennis-ai
```

禁止：产机 `next build` / `npm run build` / `rm -rf .next/*`。

四端：网页发布后 APK/IPA 为 WebView 同源；小程序登录后 web-view 也走 H5 介绍弹窗。若小程序 home 仍带「教练与 AI 建议」卖点，按 `mp-patch/` 改完再重打 zip。见 `mp-patch/INTRO-DROP-COACH-NOTE.txt`。

## Verify

- 清 `localStorage.tennis-onboarded` 后打开 `/tennis/login`：弹窗仍出现；导语无「找教练」；只有三点，无「AI 教练与真实网络教练」
- 产品名「涨球乐」
- 底栏仍为现网：约球 · 排行榜 · 动态 · 我的（本 kit 不改 Tab）
- 排行榜列与「评分暂定」文案不变
