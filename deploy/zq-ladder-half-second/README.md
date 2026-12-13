# ZQ-206 · 排行榜半秒加载

## 现象（现网 2026-12-13，BUILD `MQoON6zBDnVSvH-zdMBrn`）

| 路径 | 冷 | 热 |
|------|----|----|
| `/tennis/ladder` 文档 TTFB | ~700ms | ~340ms |
| 首屏见到榜行（SSR 已种子） | ~1.4s | ~0.56s |
| `GET /api/friends/ladder?cityId=wuxi` | ~0.7–0.85s（云探针）/ 水合后 ~330ms | 随 SSR 20s 种子缓存变快 |
| 打开 `/tennis` | 落在「我的」，**不进排行榜** | — |

游客页已有 `data-ladder-ssr-seed="true"`（31 行），但 **API 每次仍 `rateLadderWithDeltas` 全量重算**；SSR loopback 冷启动把文档 TTFB 拉到 ~1s。积分已落库；评分仍现场算。无 HTTP 缓存。

## 本 kit（最小改动，对齐 ZQ-178 TTL / coach CACHE_TTL）

1. **`lib/ladder-response-cache.ts`** — 进程内 60s TTL；key=`format|metric|cityId|self`；`invalidateLadderResponseCache`。
2. **`app/api/friends/ladder/route.ts`** — tip #193 语义保留（积分无暂定 / 评分暂定&lt;3），外包缓存。
3. **确认/积分写入后失效** — inject `match-scores` / `apply-ladder-points`。
4. **打开默认进排行榜** — `app/(main)/page.tsx` → `redirect("/ladder")`；原 root 挪到 `/profile`；底栏「我的」href=`/profile`。
5. **SSR 已种子时延后客户端 `refreshLadder` 2.5s** — 避免首屏叠冷 API。

**不改**积分公式、不删「动态」Tab、不改评分暂定规则。

## Apply + 现网（禁产机 next build）

```bash
# 1) 在 /opt/tennis-ai 叠源码（须已有 #196 动态 + #193 评分暂定）
bash deploy/zq-moments-tab/scripts/apply-on-server.sh /opt/tennis-ai   # 若动态缺失
bash deploy/zq-points-ranking/scripts/apply-on-server.sh /opt/tennis-ai # 若评分暂定缺失
bash deploy/zq-ladder-half-second/scripts/apply-on-server.sh /opt/tennis-ai

# 2) 异机构建（非 /opt/tennis-ai）→ sync-next-artifact.sh → systemctl restart tennis-ai
# 见 workflows/prod-offbox-next-build.md
```

## 验收

1. 游客打开 `/tennis` → **308/redirect 到 `/ladder`**，半秒级见到榜行（热≈0.5s；冷应接近热，因 API 缓存）。
2. 底栏：约球 · 排行榜 · **动态** · 我的；「我的」→ `/profile`。
3. `GET /api/friends/ladder` 第二次远快于第一次；`cache` 字段 miss→hit。
4. 积分列无「暂定」；评分低场次仍「评分暂定 · 需比赛验证」。
5. 产机无 `next build` / 无 `rm -rf .next/*`。

## 测试

```bash
node --test deploy/zq-ladder-half-second/tests/*.mjs
```
