# ZQ-200 · 排行榜「积分」维度（MVP）

产品：涨球乐。在现有「评分 / UTR 风格等级分」旁增加「积分」切换。

## 公式

\[
E_A=\frac{1}{1+10^{(R_B-R_A)/0.8}},\quad P_A=32(E_{\text{实际}}-E_A)
\]

- \(E_{\text{实际}}\)：胜 1 / 平 0.5 / 负 0  
- \(R\)：确认时双方**当前**等级分（`rateLadder` 不含本场）；若无则自评种子  
- 初始积分按自评表（2.0→1000 … 5.0→2700；缺省 3.0→1400）  
- 积分与等级分开：确认后写 `AuthUser.points`；不改 UTR  

## 行为

| 项 | 行为 |
|----|------|
| 写入 | 对方 `confirm` 且双方 id 已解析（与 UTR 同一路径）；动态 `import` 应用积分 |
| 不计 | pending / rejected / 缺 playerId（与 `listConfirmedLadderMatches` 一致）；隐藏公开列表仍计（UTR 也计） |
| UI | 四列：排名、名字、积分、评分；**积分整数**（`Math.round`）；**评分三位小数**（如 7.5xx）；战绩在名字下；点列头排序；**默认积分降序**；不要 Tab；城市过滤不变；场次不足标「暂定」 |
| 暂定 | 2.0–3.0：&lt;5 场；3.5：&lt;10；4.0+：&lt;15（仅展示） |
| 本版不做 | 定级加权、重复对手衰减、新手保护、弃权、90 天衰减、赛制系数、表现加分 |

## Kit

| Path | Role |
|------|------|
| `opt-patch/lib/ladder-points.ts` | 公式 / 初始分 / 暂定门槛 |
| `opt-patch/lib/apply-ladder-points.ts` | 确认后写分 + 榜面字段 |
| `opt-patch/app/api/friends/ladder/route.ts` | `?metric=rating\|points`；游客可读 |
| `scripts/inject-auth-points.py` | `AuthUser.points` + `applyUserPointsDelta` |
| `scripts/inject-confirm-points.py` | `confirmScore` 挂钩 |
| `scripts/inject-friends-points-ui.py` | 四列 + 积分 `Math.round` + 评分 `toFixed(3)` + 列头排序（默认积分↓） |
| `scripts/inject-local-ladder-rating3.py` | 榜面发布评分 `round3`（避免三位全是 `.x00`） |
| `scripts/inject-messages-points.py` | 中英分语文案 |
| `scripts/backfill-points-dry-run.mjs` | **只 dry-run**；禁止擅自写生产 |
| `tests/*.mjs` | 公式 + 注入烟测 |

## Apply

```bash
bash deploy/zq-points-ranking/scripts/apply-on-server.sh /opt/tennis-ai
# 异机构建 .next → sync-next-artifact → systemctl restart tennis-ai
```

**禁止**生产机 `next build` / `rm -rf .next/*`。  
**禁止**对 yqchen.blog 生产库回填历史积分；先问燕青。种子联调仅陈燕青 / Ivy。

```bash
node --test deploy/zq-points-ranking/tests/*.mjs
node deploy/zq-points-ranking/scripts/backfill-points-dry-run.mjs --fixture
```

## 四端

网页同源；APK / IPA / 小程序 WebView 跟 H5。`mp-patch` 仅说明条，无原生改动。

## 验收

1. 确认一场比分后双方 `points` 按公式变化；榜默认按积分降序，点「评分」列头可改按评分排  
2. 四列：排名、名字、积分、评分；积分整数、评分三位小数；战绩在名字下；无「评分|积分」Tab；无独立战绩/挑战列  
3. 新用户展示初始积分；场次不足有「暂定」  
4. 游客行为与现网排行榜一致（现网 `/ladder` 仍会登录拦截则同左）  
