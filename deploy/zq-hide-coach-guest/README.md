# ZQ-211 · 访客与登录用户都去掉教练内容

现网主站底栏已无「教练」，但访客硬刷新仍能看到：

- 深链 `/tennis/guest/coach`（旧访客 AI 教练页，底栏仍有「教练」）
- 深链 `/tennis/guest/leaderboard`（文案仍写「教练介绍」）
- 登录后 `/tennis/coaches`（本城认证教练列表）

登录介绍弹窗 **保留** 四卖点：导语仍是「多打球、约对手、看排名、找教练」，第四点仍是「AI 教练与真实网络教练」。

本 kit **叠在现网同树**（含动态 Tab、评分暂定、积分列头升降序、半秒缓存、积分赢球权重），不要从旧单 kit 重建。

## Apply（禁产机 next build）

```bash
# 生产：只打源码
bash deploy/zq-hide-coach-guest/scripts/apply-patch-only.sh /opt/tennis-ai

# 构建机（路径不是 /opt/tennis-ai）：从生产拉已叠好的源码树 → npm run build
# 然后只同步 .next
bash deploy/prod-offbox-build/scripts/sync-next-artifact.sh \
  --from /path/to/.next --root /opt/tennis-ai
# 或
OFFBOX_NEXT_ARTIFACT=/path/to/.next \
  bash deploy/zq-hide-coach-guest/scripts/apply-on-server.sh /opt/tennis-ai
systemctl restart tennis-ai
```

禁止：产机 `next build` / `npm run build` / `rm -rf .next/*`。

四端：网页发布后 APK/IPA/小程序 WebView 同源；小程序 zip 若仍带 home 介绍页需重打。见 `mp-patch/HIDE-COACH-GUEST-NOTE.txt`。

## Verify

- 访客硬刷新 `/tennis`：底栏 约球 · 排行榜 · 动态 · 我的；默认排行榜
- 登录介绍仍含「找教练」与「AI 教练与真实网络教练」
- `/tennis/coach` `/tennis/coaches` `/tennis/guest/coach` → `/tennis/ladder`，非白屏
- 登录后再核底栏与上述深链
- 动态 Tab、评分暂定、积分升降序仍在
