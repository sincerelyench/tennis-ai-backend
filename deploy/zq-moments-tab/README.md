# ZQ-203 · 底栏「瞬间」Tab（综述 + 精彩片段混排）

## Product（涨球乐）

- **不要**放在排行榜子 Tab。
- 底栏在 **排行榜后面** 新增独立 Tab，名：**瞬间**。
- 顺序（教练仍隐藏、分析仍隐藏）：**约球 · 排行榜 · 瞬间 · 我的**
- 信息流：现有比赛**综述** + **精彩视频片段**混排；可按**城市**筛选。
- 每条带：**比赛双方** + **比赛成绩**。
- 游客可看（与排行榜访客策略一致）；中文；简洁少文案；教练 Tab 仍隐藏。
- **不改**积分公式；**不做**无故库回填。

## Kit

| Path | Role |
|------|------|
| `opt-patch/lib/moments-feed.ts` | 从已确认公开城市场次生成混排 feed |
| `opt-patch/app/api/guest/moments/route.ts` | 访客只读 API |
| `opt-patch/components/moments-view.tsx` | 瞬间页 UI |
| `opt-patch/app/(main)/moments/page.tsx` | `/moments` 路由 |
| `scripts/inject-app-shell-moments.py` | 底栏插入 + `GUEST_OK` |
| `scripts/inject-middleware-moments.py` | 放行 `/moments` + guest API；顺带恢复游客 `/ladder` |
| `scripts/inject-messages-moments.py` | `nav.moments` + `moments.*` 中英文案 |
| `scripts/apply-patch-only.sh` | 只打源码 |
| `scripts/apply-on-server.sh` | 打补丁后 off-box sync 或拒绝本机构建 |

## Apply（off-box only）

```bash
# 1) 生产：只打源码
bash deploy/zq-moments-tab/scripts/apply-patch-only.sh /opt/tennis-ai

# 2) 构建机（路径不是 /opt/tennis-ai）：复制已打补丁源码树 → npm run build（heap 1536）
# 3) 同步产物
bash deploy/scripts/sync-next-artifact.sh --from /path/to/.next --root /opt/tennis-ai
# 或：
OFFBOX_NEXT_ARTIFACT=/path/to/.next bash deploy/zq-moments-tab/scripts/apply-on-server.sh /opt/tennis-ai
```

Hard rules：生产禁止 `next build` / `rm -rf .next/*`；不堆 `.next.bak*`；保持 `MemoryMax`。

## Verify

- 底栏有 `data-nav-key="moments"`，顺序在 ladder 后、profile 前；**无** coach（`SHOW_COACH_TAB=false`）
- 无登录打开 `/tennis/moments` → 200，可看信息流 / 空态
- `GET /tennis/api/guest/moments?cityId=wuxi` → `ok:true`，条目含双方/比分/综述或视频
- APK / IPA / 小程序：H5 WebView 同源，清缓存即可
