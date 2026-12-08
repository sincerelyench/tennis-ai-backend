# ZQ-193 · 真人教练留言：上传进度 + 多选教练 + 分池免费额度

## Product (燕青)

1. 给真实网络教练留言/上传视频：显示**时间感上传进度**；完成后明确「**上传完成**」+「**留言成功**」。
2. **无「先选定教练」**：真人路径 = **先写留言/传视频 → 再多选或全选收件教练**（一选多发）。
3. **城市筛选**仍要，但由 sibling **Coach city filter**（ZQ-194 / `bc-3afe9fe4…`）主实现列表与 `?cityId=`；本 kit **不**再推选用/绑定逻辑，避免冲突。
4. 发 N 位真人扣 N 条免费额度；每位各自收件/回复；学员按教练看回复（有回复才显示）。
5. 免费额度 stub（**不接支付**）：AI 对话 **10** · AI 视频 **5** · 真人共享 **1**（按教练计）。
6. 真人侧去掉「我想学正手」快捷气泡；AI 侧可保留。
7. Coach 后台（`/coach` inbox）按 `coachId` 看留言与视频。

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

1. 无需先「选用」某教练：打开留言弹窗 → 先写/附视频 → 多选或全选收件人 → 进度% →「上传完成 · 留言成功」。
2. 只发真人时无「我想学正手」气泡；勾 AI 对话时气泡仍在。
3. 免费文案：对话剩 x/10 · 视频剩 y/5 · 真人按教练计。
4. 有回复时按教练线程查看；Coach inbox 各自可见；证书审核不动。
5. 城市筛选以 ZQ-194 kit 为准叠加上线。

## Four-surface

网页同源；APK/IPA WebView 随发布；小程序以燕青本机 `mp-weixin` 同步为准（见 mp-patch 说明）。
