# ZQ-210 · 排行榜「积分 / 评分」列头升降序

## 现象（现网 2026-12-16，BUILD `qBr3lIQJ…`）

点「积分」或「评分」列头：只会切换当前排序列，**永远降序（↓）**。同一列再点一次无反应——不能从高到低 / 从低到高切换。

复现：游客 `/tennis/ladder`（无锡）→ 积分点两次仍 `88 → 77 → 11`；评分点两次仍 `7.630 → 7.530…`。无 `↑`。

根因：ZQ-200b UI `onClick={() => setLadderSort("points"|"rating")}` 无方向状态；API 仅在 `metric=points` 时固定 `b.points - a.points`；乐观重排（ZQ-209）同样只降序。

## 本 kit

| 文件 | 作用 |
|------|------|
| `scripts/inject-fix-sort-direction-ui.py` | `ladderSortDir`；同列切换升降；异列重置 desc；`order=`；乐观重排跟方向 |
| `scripts/inject-fix-sort-direction-api.py` | `parseOrder`；积分/评分均按 `order` 排；缓存 key 含 `order` |
| `scripts/apply-on-server.sh` | 备份 + 双 inject + 共存 sanity |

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
```
