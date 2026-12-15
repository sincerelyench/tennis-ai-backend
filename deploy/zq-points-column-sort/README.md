# ZQ-209 · 排行榜「积分」列头排序

## 现象（现网 2026-12-15）

点「积分」列头：列头立刻变 `积分 ↓`，但整表仍停在上一排序（常见：从「评分」切回）约 **2.5–3s** 才换成积分降序。燕青观感 =「积分列头没有反应」。

「评分」列头同样延迟（ZQ-207 one-shot 已从现网回退）。

**根因：** ZQ-206 forever-defer 再次生效——SSR 已种子时 **每次** `ladderSort` 变更都 `setTimeout(2500)` 才 `refreshLadder()`。API `metric=points|rating` 本身正确。现网 chunk 形态为 seeded 分支内立即 `refreshCityMatches`、延后 `refreshLadder`（`337-76c49e6b8c9eeb49.js`）。

此前 ZQ-207（PR #201，LIVE 曾 `qoO2Aq7…`）已修评分列头；叠包后被后续部署回退。

## 本 kit

只改 `components/friends-view.tsx`：

1. **One-shot SSR defer** — 仅首屏延后 2.5s；之后点「积分/评分」、换城市/赛制立刻 `refreshLadder()`（`metric=ladderSort`）。
2. **Optimistic 本地重排** — 列头点击立即按已有 `points`/`rating` 重排整表（`setLadderRows` 优先，兼容 `setLadder`）。
3. **匹配现网 effect 形态** — 含 `refreshCityMatches` 在 seeded 分支内（ZQ-207 inject 曾漏匹配 → 手改）。

**不改**：积分公式、评分暂定、动态 Tab、半秒 API 缓存 key（已含 `metric`）。

同 PR 把 `deploy/zq-ladder-half-second/scripts/inject-defer-ssr-refetch.py` 改为 one-shot，避免以后重叠 #200 再回退。

## Apply + 现网（禁产机 next build）

```bash
# 树须已是 #196 动态 + #193/#199 评分暂定 + #200 半秒缓存 的同源 offbox 树

bash deploy/zq-points-column-sort/scripts/apply-on-server.sh /opt/tennis-ai

# 异机构建（非 8.216.53.29）→ sync-next-artifact.sh → systemctl restart tennis-ai
# 见 workflows/prod-offbox-next-build.md / deploy/prod-offbox-build/
```

## 验收

1. 游客 `/tennis/ladder`（无锡）：默认积分降序。
2. 点「评分」：**≤300ms** 整表评分降序；立刻（或几乎立刻）出现 `metric=rating`。
3. 再点「积分」：**≤300ms** 整表回积分降序；立刻出现 `metric=points`。
4. 底栏仍：约球 · 排行榜 · **动态** · 我的。
5. 评分低场次仍「暂定」；积分无暂定；API 缓存仍 miss→hit。
6. 产机无 `next build` / 无 `rm -rf .next/*`。

## 测试

```bash
node --test deploy/zq-points-column-sort/tests/*.mjs
```
