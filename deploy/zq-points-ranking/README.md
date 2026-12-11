# ZQ-200f · 排行榜「积分」v2（累计型）

产品：涨球乐。积分与 UTR「评分」分开；**累计只增**，未参赛为 **0**（废除 ELO 起分 1400）。
量级：单场常数约 ×2，活跃最高分约 **百**（100+）。

公式全文：store `internal/zq-points-v2-formula.md`（对照 `zq-points-v2-product-rules.md`）。

## 要点

| 项 | 行为 |
|----|------|
| 未赛 | 积分 **0** |
| 单场 | 增益 ≥ 0；对强手输小涨、对强手赢大涨；胜弱手仍有底分；狂输阻尼 |
| 展示 | 积分整数；评分三位小数（不变） |
| 写入 | `confirm` 且双方 id 已解析；动态 `import` |
| 回填 | 清零后按确认时间全量重放；**先备份**；`CONFIRM_BACKFILL=燕青` |

## Kit

| Path | Role |
|------|------|
| `opt-patch/lib/ladder-points.ts` | v2 `matchGain` 公式 |
| `opt-patch/lib/apply-ladder-points.ts` | 确认挂钩 + `recomputeAllUserPointsV2` |
| `opt-patch/app/api/friends/ladder/route.ts` | `?metric=`；缺省积分降序 |
| `scripts/inject-auth-points.py` | `points` + `setUserPoints`（起分 0） |
| `scripts/inject-confirm-points.py` | `confirmScore` 挂钩 |
| `scripts/inject-friends-points-ui.py` | 四列；积分整数；评分 3dp |
| `scripts/inject-local-ladder-rating3.py` | 评分发布 `round3` |
| `scripts/run-backfill-v2-on-server.sh` | 备份 + 全量重算 |
| `tests/*.mjs` | 公式边界 + 注入烟测 |

## Apply

```bash
bash deploy/zq-points-ranking/scripts/apply-on-server.sh /opt/tennis-ai
# 异机构建 .next → sync-next-artifact → systemctl restart tennis-ai
# 然后：
bash /opt/tennis-ai/scripts/backup-db.sh /opt/tennis-ai
CONFIRM_BACKFILL=燕青 WRITE=1 bash deploy/zq-points-ranking/scripts/run-backfill-v2-on-server.sh /opt/tennis-ai
```

**禁止**生产机 `next build` / `rm -rf .next/*`。

```bash
node --test deploy/zq-points-ranking/tests/*.mjs
node deploy/zq-points-ranking/scripts/backfill-points-v2.mjs --fixture
```

## 验收

1. 未参赛积分 0；有赛累计上升  
2. 对强手输 > 0；对强手赢 ≫ 对强手输；狂输涨得慢  
3. 积分整数；评分三位小数  
4. 确认后即时加分；历史已全量回填  
