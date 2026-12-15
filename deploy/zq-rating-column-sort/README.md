# ZQ-207 · 排行榜「评分」列头排序

## 现象（现网 BUILD `7YPgRF9QyLlteOBPNXltU`）

点「评分」列 Title：列头立刻变 `评分 ↓`，但整表仍按积分序停约 **2.5–3s** 才换成评分降序。燕青观感 =「不能按评分排整表」。

根因：ZQ-206 `inject-defer-ssr-refetch` 在 **每次** effect 重跑（含 `ladderSort`）且 SSR 已种子时都 `setTimeout(2500)`。API `metric=rating` 本身正确。

## 本 kit

只改 `components/friends-view.tsx`：

1. **One-shot SSR defer** — 仅首屏延后 2.5s；之后点「积分/评分」、换城市/赛制立刻 `refreshLadder()`（`metric=ladderSort`）。
2. **Optimistic 本地重排** — 列头点击立即按已有 `points`/`rating` 重排整表（再跟 API 对齐）。

**不改**：积分公式、评分暂定、动态 Tab、半秒 API 缓存 key（已含 `metric`）。

## Apply + 现网（禁产机 next build）

SSH 本 worker **无密钥** → 请部署 worker 叠包：

```bash
# 树须已是 #196 动态 + #193/#199 评分暂定 + #200 半秒缓存 的同源 offbox 树
# LIVE baseline BUILD_ID=7YPgRF9QyLlteOBPNXltU

bash deploy/zq-rating-column-sort/scripts/apply-on-server.sh /opt/tennis-ai

# 异机构建（非 8.216.53.29）→ sync-next-artifact.sh → systemctl restart tennis-ai
# 见 workflows/prod-offbox-next-build.md / deploy/prod-offbox-build/
```

同 PR 亦把 `deploy/zq-ladder-half-second/scripts/inject-defer-ssr-refetch.py` 改为 one-shot，避免以后重叠 #200 时回退。

## 验收

1. 游客 `/tennis/ladder`（无锡）：默认积分降序（陈燕青 129 第一）。
2. 点「评分」：**≤300ms** 内整表改评分降序（陈发财 7.63 第一）；网络应立刻（或几乎立刻）出现 `metric=rating`。
3. 再点「积分」立刻回积分序。
4. 底栏仍：约球 · 排行榜 · **动态** · 我的。
5. 评分低场次仍「暂定」；积分无暂定；API 缓存仍 miss→hit。
6. 产机无 `next build` / 无 `rm -rf .next/*`。

## 测试

```bash
node --test deploy/zq-rating-column-sort/tests/*.mjs
```
