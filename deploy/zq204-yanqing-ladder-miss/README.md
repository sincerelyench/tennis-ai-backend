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
