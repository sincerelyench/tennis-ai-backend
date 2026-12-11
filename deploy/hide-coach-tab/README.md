# ZQ-202 · 全端暂时隐藏底栏「教练」Tab

## Product（涨球乐）

- `SHOW_COACH_TAB=false`（可再改为 `true` 恢复）
- 底栏顺序（分析仍隐藏）：**约球 · 排行榜 · 我的**（无「教练」）
- 游客也不再露出教练；游客仍可看排行榜
- 直接打开 `/tennis/coach` → 安全重定向到 **排行榜** `/ladder`（勿白屏）
- 中英分语；产品名「涨球乐」

## Kit

| Path | Role |
|------|------|
| `opt-patch/lib/feature-flags.ts` | `SHOW_COACH_TAB = false` |
| `opt-patch/app/(main)/coach/layout.tsx` | `/coach*` → `/ladder` |
| `scripts/inject-app-shell-hide-coach.py` | 底栏过滤 + `GUEST_OK` 去掉 coach + 客户端兜底 redirect |
| `scripts/inject-middleware-hide-coach.py` | `/coach` → `/ladder` **在登录墙前**（游客也不卡 `login?next=/coach`） |
| `scripts/apply-patch-only.sh` | 只打源码补丁，不构建 |
| `scripts/apply-on-server.sh` | 打补丁后走 off-box 同步或拒绝本机构建 |
| `mp-patch/HIDE-COACH-TAB-NOTE.txt` | 四端说明 |
| `preview/index.html` | 底栏无教练预览 |

## Apply（off-box only · 可与 ZQ-200/201 同一次 sync）

```bash
# 1) 生产：只打源码（可与积分擂台 kit 先后 apply，再一次构建）
bash deploy/hide-coach-tab/scripts/apply-patch-only.sh /opt/tennis-ai

# 2) 构建机（路径不是 /opt/tennis-ai）：拉源码树 → npm run build（heap 1536）
# 3) 同步产物
bash deploy/scripts/sync-next-artifact.sh --from /path/to/.next --root /opt/tennis-ai
# 或 OFFBOX_NEXT_ARTIFACT=… bash deploy/hide-coach-tab/scripts/apply-on-server.sh /opt/tennis-ai
```

Hard rules：生产禁止 `next build` / `rm -rf .next/*`；不堆 `.next.bak*`；保持 `MemoryMax`。

## 再打开

1. `lib/feature-flags.ts` → `SHOW_COACH_TAB = true`
2. 异机构建 + `sync-next-artifact`
3. 底栏恢复：约球 · 排行榜 · 教练 · 我的；`/coach` 不再 redirect

## Verify

- Public HTML **无** `data-nav-key="coach"`；有 friends / ladder / profile
- `https://yqchen.blog/tennis/coach` → 落到 `/tennis/ladder`（非白屏、非卡死）
- APK / IPA / 小程序：H5 WebView 同源，清缓存即可
