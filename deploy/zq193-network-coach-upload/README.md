# ZQ-193 · 真人教练留言：上传进度 + 多选教练 + 分池免费额度

## Product (燕青)

1. 给真实网络教练留言/上传视频：显示**时间感上传进度**；完成后明确「**上传完成**」+「**留言成功**」。
2. 可一次多选 N 位真实教练发同一条（含视频）；每位教练各自收件、可各自回复；学员端按教练查看回复（有回复才显示）。
3. 免费额度（展示 stub，**不接支付**）：
   - AI **对话**免费 **10** 次
   - AI **视频分析**免费 **5** 次
   - 真人侧免费池默认 **1**；**按教练计**——发 N 个教练扣 N 条（超出显示草案价）
4. 真人侧去掉「我想学正手」等快捷气泡；AI 侧可保留。
5. Coach 后台（`/coach` inbox）按 `coachId` 看发给自己的留言与视频（沿用 `/api/coach/messages`）。

## Kit

| Path | Role |
|------|------|
| `opt-patch/lib/coach-free-quota.ts` | 分池额度 + `networkCount` |
| `opt-patch/lib/coach-pricing-draft.ts` | 导出对齐 |
| `opt-patch/components/coach-view.tsx` | 进度/成功态/多选/弹窗/无真人 chips |
| `opt-patch/components/coach-chat-personas.tsx` | 对话/视频免费文案 |
| `opt-patch/lib/network-coach-board.ts` | 留言板（含视频字段） |
| `opt-patch/lib/network-coach-messages.ts` | 服务端板 |
| `opt-patch/app/api/coach/messages/**` | GET/POST + upload |
| `scripts/apply-on-server.sh` | 拷源码；**禁止**本机 next build |
| `mp-patch/ZQ193-NOTE.txt` | 四端/小程序同步说明 |
| `tests/coach-free-quota.test.mjs` | 额度计数自检 |

## Apply (prod)

生产机禁止本机 `next build`。见 `workflows/prod-offbox-next-build.md`。

```bash
bash deploy/zq193-network-coach-upload/scripts/apply-on-server.sh /opt/tennis-ai
# 异机构建 .next → sync-next-artifact → systemctl restart tennis-ai
```

Coach 后台无需改证书审核；确认 `COACH_UPSTREAM_BASE` 指向学员站留言 API 后，各教练 inbox 可见本 coachId 线程。

## Verify

1. 学员（陈燕青/Ivy）打开教练 Tab → 留言弹窗多选许曙东+南哥 → 附视频：见进度条百分比 → 成功文案。
2. 只勾真人时无「我想学正手」气泡；勾 AI 对话时气泡仍在。
3. 免费文案：对话剩 x/10 · 视频剩 y/5 · 真人按教练计。
4. 切换到对应真人线程可见各自留言；教练有回复时显示「教练回复 · 姓名」。
5. Coach 后台登录对应教练看 inbox 留言+视频；管理员 CYQ 审核逻辑不动。

## Four-surface

网页同源；APK/IPA WebView 随发布；小程序以燕青本机 `mp-weixin` 同步为准（见 mp-patch 说明）。
