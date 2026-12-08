# Coach · 涨球乐教练后台

独立 Next 应用（`basePath=/coach`），不并入主站 `/opt/tennis-ai` 的 `next build`。

计划文档（store）：`docs/coach-admin-tokyo.md`

## 本地

```bash
cd apps/coach
cp .env.example .env.local
# 设置 COACH_SEED_PASSWORD=…（勿提交）
npm install
COACH_SEED_PASSWORD='…' npm run seed
npm run dev
# http://127.0.0.1:43128/coach/login
```

默认种子：用户名 `nange` · `coachId=nan_ge`（南哥目录）。

## Schema

`schema/001_coach_accounts.sql` — **生产 migrate 须燕青同意**。本地默认 JSON：`.data/coach-admin.json`。

## Upstream

设置 `COACH_UPSTREAM_BASE=https://yqchen.blog/tennis` 与 `COACH_UPSTREAM_TOKEN`（主站 coach session）后，收件箱走现有 `/api/coach/messages`；否则本地回环。
