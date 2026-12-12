# ZQ-204 · 陈燕青同名号战绩/积分错位

## 根因

- 确认赛 `playerAId` 已是无锡真号 `18662147197`（积分 129 / 评分约 6.75 / W4L1 正确）。
- 上海同名号 `13900000003` 榜上 0 分；但 `listScoresForUser` 与城「比赛结果」的 `playerInCity` 按**显示名**把无锡场次算进上海 twin，造成「看得见结果、积分评分不动」。

## 修复

1. `lib/match-scores.ts`：确认列表只认 phone/id；`playerInCity` 有 id 时只按 id 判同城。
2. 数据：pending `ms-1796921617888-081b54` 的 `playerAId` 从微信号 `wx_…247U` 归到真号（确认场无需改）。
3. **无需**积分回填（`pointsApplied` 已在真号；auth.points 仍 129）。

## 部署

异机构建 + `sync-next-artifact.sh`；禁产机 `next build`。


## 游客排行榜（同轮补丁）

现网曾出现：源码 `middleware` 已把 `/ladder` 列入公开路径，但 **LIVE `.next` 未编入**，导致未登录访问 `/tennis/ladder` → 307 登录、`/api/friends/ladder` → 401。

修复：`opt-patch/middleware.ts` 明确放行 `/ladder`、`/tennis/ladder`、`/api/friends/ladder`、`/tennis/api/friends/ladder`（及 guest leaderboard 的 `/tennis` 前缀）。
