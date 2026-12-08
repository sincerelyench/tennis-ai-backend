# ZQ-194 · 真人教练城市筛选

叠在 **ZQ-193 compose-first**（`639abac` / PR #186）之上：**只加城市过滤**，不拆上传进度、成功态、`networkCount` 扣额、先写再多选/全选。

## Product

1. 真实网络教练列表 / 收件多选按 **城市** 过滤（仅已发布认证教练）。
2. 默认城市与排行榜同源：自选（`zq-friends-city-v1`）→ 资料 `cityId` → IP `/tennis/api/geo/city` → 无锡。
3. 用户可改选其他城市；中文界面仅中国城市（`citiesForLocale`）。
4. **AI 教练不参与城市过滤**，所有城市始终可用。
5. 不恢复「先选定教练才能留言」；compose-first 保留。

## Kit

| Path | Role |
|------|------|
| `opt-patch/lib/coach-city.ts` | 解析教练 cityId、默认城、与排行榜同 key |
| `opt-patch/lib/coach-selection.ts` | `fetchPublishedCoaches({ cityId })` |
| `opt-patch/lib/coach-publish.ts` | 卡片可选 `city` / `cityId` 字段 |
| `opt-patch/app/api/coaches/route.ts` | `?published=1&cityId=` + 公开 city/cityId |
| `opt-patch/app/api/player/coach/route.ts` | 卡片带 cityId |
| `opt-patch/components/coach-view.tsx` | 多选/弹窗旁城市下拉；按城拉列表 |
| `opt-patch/components/player-coach-picker.tsx` | 本城认证教练浏览 |
| `opt-patch/components/coach-select-section.tsx` | 透传 onCityChange |
| `opt-patch/components/coach-chat-personas.tsx` | 来自 ZQ-193（不变） |
| `scripts/apply-on-server.sh` | 拷源码；禁止本机 next build |
| `tests/coach-city.test.mjs` | city 解析自检 |
| `mp-patch/ZQ194-NOTE.txt` | 四端说明 |

## Apply

先确保 ZQ-193 已 apply，再：

```bash
bash deploy/zq194-coach-city-filter/scripts/apply-on-server.sh /opt/tennis-ai
# 异机构建 .next → sync-next-artifact → systemctl restart tennis-ai
```

生产机禁止本机 `next build`。Cloud 无 SSH：交 Mac apply。

## Verify

1. 无锡默认：留言多选可见许曙东/南哥/测试教练（city=无锡）；切上海 → 列表空或仅该城。
2. AI 教练对话/视频不受城市切换影响。
3. compose-first：不预选 → 先写/附视频 → 多选或全选 → 进度% → 成功文案；发 N 扣 N。
4. 改城后已勾选不在该城的教练自动从收件多选去掉。

## Four-surface

网页同源；APK/IPA WebView；小程序见 mp-patch（燕青本机 `mp-weixin`）。
