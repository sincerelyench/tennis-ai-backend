# ZQ-208 · 排行榜积分 v2 赢球权重（叠 ZQ-200h）

产品：涨球乐。积分与 UTR「评分」分开；**当年累计只增**，未参赛积分为 **0**（废除 ELO 起分 1400）。
量级：活跃最高分约 **百**（100+）；**赢高积分对手**一次大幅追赶，输分明显少于赢分。

规则（燕青 2026-12-13 / 2026-12-15）：

- **积分列**：无「暂定」；按 **Asia/Shanghai 自然年**每年 1 月 1 日 00:00 清零重算  
- **评分列**：确认公开赛 **&lt; 3** →「评分暂定 · 需比赛验证」；≥3 去掉  
- **赢球权重**：`P_win = WIN_BASE + WIN_UPSET·u + WIN_CATCHUP·max(0, S_opp−S_self)`  
  常数：`18 / 40 / 0.65`；输：`LOSS_BASE=6` `LOSS_GAP=4`

说明：`internal/zq-points-win-weight.md`、`internal/zq-points-v2-formula.md`、`internal/zq-rating-provisional.md`。

## 要点

| 项 | 行为 |
|----|------|
| 未赛积分 | **0**（积分列不标暂定） |
| 评分暂定 | `ratingMatchCount < 3` →「评分暂定 · 需比赛验证」 |
| 单场积分 | 增益 ≥ 0；赢高分球友追赶对方量级；对强手输小涨；胜弱手仍有底分；狂输阻尼 |
| 赛季 | **Asia/Shanghai** 自然年；`12/31 23:59:59.999` CST 属当年；`1/1 00:00:00` CST 起新赛季 |
| 展示 | 积分整数；评分三位小数 |
| 写入 | `confirm` 且双方 id 已解析；**仅当前赛季年**场次写分（`out_of_season` 跳过） |
| 回填 | 清零后只重放**当年**已确认公开赛；**先备份**；`CONFIRM_BACKFILL=燕青` |

## Kit

| Path | Role |
|------|------|
| `opt-patch/lib/ladder-points.ts` | v2 `matchGain` + `pointsSeasonYear` / `matchInPointsSeason` |
| `opt-patch/lib/apply-ladder-points.ts` | 确认挂钩 + 赛季过滤 `recomputeAllUserPointsV2` |
| `opt-patch/app/api/friends/ladder/route.ts` | `?metric=`；`pointsProvisional:false`；`pointsSeasonYear` |
| `scripts/inject-auth-points.py` | `points` + `setUserPoints`（起分 0） |
| `scripts/inject-confirm-points.py` | `confirmScore` 挂钩 |
| `scripts/inject-friends-points-ui.py` | 四列；积分整数；评分 3dp；**积分无暂定 / 评分有暂定** |
| `scripts/inject-messages-points.py` | 积分帮助 + `seedOnly`→评分暂定文案 |
| `scripts/inject-local-ladder-rating3.py` | 评分发布 `round3` |
| `scripts/run-backfill-v2-on-server.sh` | 备份 + 当年赛季重算 |
| `scripts/annual-points-reset.sh` | 元旦清零入口（备份 + 回填） |
| `tests/*.mjs` | 公式边界 + 赛季边界 + 注入烟测 |

## Apply

```bash
bash deploy/zq-points-ranking/scripts/apply-on-server.sh /opt/tennis-ai
# 异机构建 .next → sync-next-artifact → systemctl restart tennis-ai
# 然后：
bash /opt/tennis-ai/scripts/backup-db.sh /opt/tennis-ai
CONFIRM_BACKFILL=燕青 WRITE=1 bash deploy/zq-points-ranking/scripts/run-backfill-v2-on-server.sh /opt/tennis-ai
# 或每年 1/1：
CONFIRM_BACKFILL=燕青 WRITE=1 bash deploy/zq-points-ranking/scripts/annual-points-reset.sh /opt/tennis-ai
```

**禁止**生产机 `next build` / `rm -rf .next/*`。四端 offbox 同步同一 `.next`。

```bash
node --test deploy/zq-points-ranking/tests/*.mjs
node deploy/zq-points-ranking/scripts/backfill-points-v2.mjs --fixture
node deploy/zq-points-ranking/scripts/replay-wuxi-2026-dry.mjs
```

## 叠现网树（禁产机 next build）

必须叠在已含以下能力的同一棵 `/opt/tennis-ai` 树上再 **异机构建** → `sync-next-artifact.sh`：

- 动态 Tab（#196 / `zq-moments-tab`）
- 评分暂定 + 积分无暂定（#193 tip）
- 半秒缓存（#200 / `zq-ladder-half-second`）
- 评分列头排序（#201 / `zq-rating-column-sort`）

写库前回填：先跑 dry-run，贴 陈燕青 / 陈发财 / Ivy 明细，再 `CONFIRM_BACKFILL=燕青 WRITE=1`。

## 验收

1. 积分列无「暂定」；未赛积分为 0  
2. 评分：场次 &lt; 3 显示「评分暂定 · 需比赛验证」；≥3 无  
3. 对强手输 > 0；对强手赢 ≫ 对强手输；**赢高积分对手 ≫ 输给同人**；狂输涨得慢  
4. 陈发财胜陈燕青后积分接近燕青量级，明显高于仅输给燕青的人  
5. 积分整数；评分三位小数  
6. API `pointsSeasonYear` = 当前上海年；`ratingProvisionalThreshold=3`  
7. 确认后即时加分（当年场）；历史已按当年重算  
8. 底栏仍有动态；半秒缓存 / 列头排序不回归  

