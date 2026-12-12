# ZQ-204 · 陈燕青同名号战绩错位 — 诊断审计 kit

> **现网修复已由部署工人落地**，kit 在 `deploy/zq204-yanqing-ladder-miss/`，PR [#197](https://github.com/sincerelyench/tennis-ai-backend/pull/197)。  
> 本目录只放**只读审计 / 验收脚本**，避免重复整份 `match-scores.ts`。默认 dry-run；**禁止**无备份改库。

## 根因（对齐）

| 层 | 事实 |
|----|------|
| Blob | 5 场确认 `playerAId=18662147197`；Ivy `playerBId=u_ivy` |
| 积分 | 真号 `points=129`（v2×2）；**无需**再 `CONFIRM_BACKFILL` |
| 展示 | 旧 `listScoresForUser` 按显示名 → 上海 twin `13900000003` 看见赛果；榜按 id → twin 0 分 |

## 脚本

```bash
# 在已备份的 JSON 快照上审计（推荐用 /var/backups/.../auth_blob.json + match_scores_blob.json）
node deploy/zq-yanqing-ladder-miss/scripts/audit-score-attribution.mjs \
  --auth /path/auth_blob.json \
  --scores /path/match_scores_blob.json

# 找「auth 有 points 但不在 directory 榜面」的孤儿（如 u_ivy）
node deploy/zq-yanqing-ladder-miss/scripts/audit-directory-orphans.mjs \
  --auth /path/auth_blob.json \
  --directory-ids /path/directory-ids.txt   # 一行一个 phone/id；或省略则只打印 auth 侧同名簇
```

## 验收命令（HTTP）

```bash
# 真号 confirmed=5；twin confirmed=0
curl -sS -H "Authorization: Bearer $TOKEN_REAL" \
  https://yqchen.blog/tennis/api/friends/scores | jq '{self, n:(.confirmed|length)}'
curl -sS -H "Authorization: Bearer $TOKEN_TWIN" \
  https://yqchen.blog/tennis/api/friends/scores | jq '{self, n:(.confirmed|length)}'
```

## 相关

- 部署报告：store `internal/zq204-yanqing-ladder-miss.md`
- 本侧诊断：store `internal/zq204-yanqing-ladder-miss-diag.md`
- 截图：store `media/zq-yanqing-ladder-miss/`
