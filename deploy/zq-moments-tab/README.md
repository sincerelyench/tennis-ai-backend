# ZQ-203 · 底栏「动态」Tab（第3个；综述 + 比赛视频混排）

## Product（涨球乐）

- **不要**放在排行榜子 Tab。
- 底栏在 **排行榜后面** 新增独立 Tab，用户可见中文名：**动态**（路由/key 仍可用 `moments`）。
- 顺序（教练仍隐藏、分析仍隐藏）：**约球 · 排行榜 · 动态 · 我的**  
  （约球=1，排行榜=2，**动态=3**，我的=4）
- 信息流：混排**全部**比赛**综述** + **比赛视频**（精彩片段/赛后视频）；可按**城市**筛选。
- 每条带：**双方用户名字** + **比分/成绩**。
- 游客可看；中文；简洁少文案；教练 Tab 仍隐藏。
- **不改**积分公式；**不做**无故库回填。

## Kit

| Path | Role |
|------|------|
| `opt-patch/lib/moments-feed.ts` | 从已确认公开城市场次生成混排 feed |
| `opt-patch/app/api/guest/moments/route.ts` | 访客只读 API |
| `opt-patch/components/moments-view.tsx` | 动态页 UI |
| `opt-patch/app/(main)/moments/page.tsx` | `/moments` 路由 |
| `scripts/inject-app-shell-moments.py` | 底栏插入 + `GUEST_OK` |
| `scripts/inject-middleware-moments.py` | 放行 `/moments` + guest API；顺带恢复游客 `/ladder` |
| `scripts/inject-messages-moments.py` | `nav.moments` + `moments.*`（中文「动态」） |
| `scripts/rename-zh-dongtai.py` | 现网/已注入树：瞬间→动态 |
| `scripts/apply-patch-only.sh` | 只打源码 |
| `scripts/apply-on-server.sh` | 打补丁后 off-box sync 或拒绝本机构建 |

## Apply（off-box only）

```bash
bash deploy/zq-moments-tab/scripts/apply-patch-only.sh /opt/tennis-ai
# 构建机：npm run build → sync-next-artifact（禁产机 next build）
```

## Verify

- 底栏中文显示 **动态**（第3个），无「教练」、无「瞬间」
- 游客 `/tennis/moments` 200；条目含双方名 + 比分 + 综述或视频
