# Coach · 涨球乐教练后台

独立 Next 应用（`basePath=/coach`），不并入主站 `/opt/tennis-ai` 的 `next build`。

计划文档（store）：`docs/coach-admin-tokyo.md`  
部署：`deploy/coach-admin/`（**提案 B** · `8.216.53.29:43128` · offbox standalone）

## 本地

```bash
cd apps/coach
cp .env.example .env.local
# 设置 COACH_SEED_PASSWORD=…（勿提交 / 勿贴聊天）
npm install
COACH_SEED_PASSWORD='…' npm run seed
npm run dev
# http://127.0.0.1:43128/coach/login
```

默认种子：用户名 `nange` · `coachId=nan_ge`（南哥目录）。

登录后 **我的介绍**：编辑特长/认证、成绩履历、回复时间；写入本地 JSON，并在同机时镜像到 `/opt/tennis-ai/.data/coach-publish.json`（学员侧卡片）。

## Offbox 打包（禁止在主站构建）

```bash
bash deploy/coach-admin/scripts/pack-offbox.sh outputs/coach-admin-standalone.tgz
# Mac apply:
bash deploy/coach-admin/scripts/mac-apply-offbox.sh outputs/coach-admin-standalone.tgz
```

## Schema

`schema/001_coach_accounts.sql` — **生产 migrate 须燕青再同意**。本地 / 现网默认 JSON：`.data/coach-admin.json`。

## Upstream

设置 `COACH_UPSTREAM_BASE=https://yqchen.blog/tennis` 与 `COACH_UPSTREAM_TOKEN`（主站 coach session）后，收件箱走现有 `/api/coach/messages`；否则本地回环。
