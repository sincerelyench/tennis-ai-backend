# ZQ-187 · 底栏放出「教练」Tab

## Product

- 底栏顺序（`SHOW_ANALYSIS_TAB=false`）：**约球 · 排行榜 · 教练 · 我的**
- `SHOW_COACH_TAB=true`（曾被临时设为 `false`，导致现网缺教练）
- 游客可浏览「排行榜」「教练」；点「约球」「我的」未登录 → 登录
- 独立「分析」底栏仍可按 `SHOW_ANALYSIS_TAB` 隐藏

## Kit

| Path | Role |
|------|------|
| `opt-patch/lib/feature-flags.ts` | `SHOW_COACH_TAB = true` |
| `scripts/apply-patch-only.sh` | 只打源码补丁，不构建 |
| `scripts/apply-on-server.sh` | 打补丁后走 off-box 同步（有 `OFFBOX_NEXT_ARTIFACT`）或拒绝本机构建 |
| `mp-patch/COACH-TAB-RESTORE-NOTE.txt` | 四端说明（小程序无独立 tabBar） |

## Apply（off-box only）

```bash
# 1) 生产：只打源码
bash deploy/coach-tab-restore/scripts/apply-patch-only.sh /opt/tennis-ai

# 2) 构建机：从生产拉源码树 → npm run build（heap cap）
# 3) 同步产物
bash deploy/scripts/sync-next-artifact.sh --from /path/to/.next --root /opt/tennis-ai
# 或 OFFBOX_NEXT_ARTIFACT=… bash deploy/coach-tab-restore/scripts/apply-on-server.sh /opt/tennis-ai
```

Hard rules：生产禁止 `next build`；不堆 `.next.bak*`；保持 `MemoryMax`。

## Verify

- Public HTML 含 `data-nav-key="coach"`，位于 ladder 与 profile 之间
- `https://yqchen.blog/tennis/coach` → 200
