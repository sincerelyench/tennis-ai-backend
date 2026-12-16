# ZQ-210 · 排行榜「积分 / 评分」列头升降序

## 现象

**v1（修前）：** 列头只切换 metric，永远 ↓。  
**v2（#204 / BUILD `tuOG1M5…`）：** 升降序已有，但乐观重排在 `useEffect` → 列头先变、行序晚一拍。  
**v3（BUILD `333Q4OmF…` / tip `7463277` 燕青再报）：** 访客硬刷新默认↓/再点↑ **严格按积分** ✓；登录自我注入展示列表 `aS` 仍 **强制按评分重排**，盖掉积分序。`!ladderFromApi` 回退本地评分榜同理。

## 本 kit

| 文件 | 作用 |
|------|------|
| `scripts/inject-fix-sort-direction-ui.py` | `ladderSortDir`；sync onClick；useLayoutEffect；`order=`；**display `applyLadderDir`** |
| `scripts/inject-fix-sort-direction-api.py` | `parseOrder`；积分/评分均按 `order` 排；缓存 key + 响应体含 `order` |
| `scripts/apply-on-server.sh` | 备份 + 双 inject + 共存 sanity（含 display-sort mark） |

**不改：** 积分公式（ZQ-208）、评分暂定、动态 Tab、半秒 TTL 时长、ZQ-209 one-shot defer。

## Apply + 现网（禁产机 next build）

```bash
# 树须已是现网同树：动态 + 评分暂定 + 半秒缓存 + ZQ-209 立刻排序 + ZQ-208 赢球权重

bash deploy/zq-points-sort-direction/scripts/apply-on-server.sh /opt/tennis-ai

# 异机构建（非 8.216.53.29）→ sync-next-artifact.sh → systemctl restart tennis-ai
# 见 workflows/prod-offbox-next-build.md / deploy/prod-offbox-build/
```

## 验收

1. 默认：积分 ↓，陈燕青 88 第一。
2. 再点「积分」→ 积分 ↑，低分在前（0 / 11 先于 88）；列头显示 `↑`。
3. 再点「积分」→ 回到 ↓。
4. 点「评分」→ 评分 ↓（陈发财 7.630 第一）；再点 → 评分 ↑。
5. 切换列时重置为该列降序。
6. 底栏仍有 **动态**；评分暂定仍在；积分无暂定；`order` 进缓存 key（asc/desc 不串）。
7. 产机无 `next build` / 无 `rm -rf .next/*`。

## 测试

```bash
node --test deploy/zq-points-sort-direction/tests/*.mjs
# 期望 10/10（含 display self-inject 重写）
```
