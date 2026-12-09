# ZQ-196 · 去掉教练页【草案】价格 + 视频「发给教练」勾选

燕青（2026-12-09）：去掉全部草案价签；对话/视频下长介绍去掉；AI 视频下方仅「是否要发给教练」（默认不勾），勾选后才展开多选/全选。保留免费额度数字。不接支付。

## Product

1. **Remove** all `【草案】¥…` / draft price chips on cards, send buttons, dual-send lines, footers.
2. **Remove** copy like「用尽后显示草案价」「按两侧草案价分别计」及对话/视频下的长路径/价目说明。
3. **AI 视频指导**：下方只加勾选「是否要发给教练」；**默认不勾选**；勾选后才展开城市+多选/全选；未勾选不展示教练列表、不发真人。
4. **Keep** free quota numbers（对话 10 / 视频 5 / 真人 1）与扣减；compose-first、城市筛选、真人无提示词气泡。
5. **No** payment / checkout / money tables.

## Kit

| Path | Role |
|------|------|
| `opt-patch/components/coach-view.tsx` | 去价签；视频 opt-in 多选；砍长文案 |
| `opt-patch/components/coach-chat-personas.tsx` | 卡片去【草案】价签；只留免费数字 |
| `opt-patch/lib/coach-free-quota.ts` | 免费文案去掉「按草案价」 |
| `scripts/apply-on-server.sh` | 拷源码；禁止本机 next build |
| `preview/index.html` | 静态冒烟示意 |
| `tests/no-draft-price.test.mjs` | 禁词扫描 |
| `mp-patch/ZQ196-NOTE.txt` | 四端说明 |

`coach-pricing-draft.ts` **不再被 UI import**；apply **不覆盖/不删除** 服务器上旧文件（可闲置）。

## Apply

先确保 ZQ-193 + ZQ-194 已在源码树，再：

```bash
bash deploy/zq196-remove-draft-prices/scripts/apply-on-server.sh /opt/tennis-ai
# 异机构建 .next → sync-next-artifact → systemctl restart tennis-ai
```

**禁止**生产机本机 `next build`。见 `workflows/prod-offbox-next-build.md`。

## Verify

1. 教练 Tab 全文无「【草案】」/ 草案价签 / ¥ 价目 chip。
2. 对话 & 视频下无长介绍/路径说明；仅保留免费数字。
3. AI 视频：默认无教练多选；勾选「是否要发给教练」后出现多选/全选。
4. `node --test deploy/zq196-remove-draft-prices/tests/*.mjs`

## Four-surface

网页同源；APK/IPA WebView；小程序见 mp-patch（燕青本机 `mp-weixin`）。
