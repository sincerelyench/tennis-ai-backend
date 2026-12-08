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

种子（密码只走环境变量，勿提交/勿贴聊天）：

- `npm run seed:admin` — 需 `COACH_ADMIN_PASSWORD`（用户名默认 `CYQ`，无空格；`C YQ` 也会规范成同一登录名）
- `npm run seed` — 可选南哥，需 `COACH_SEED_PASSWORD`

注册无目录自选；审核通过前只能看 `/status`。管理员登录进 `/admin` 资格审核，不是收件箱。

**CYQ 通过认证**后会强制写入学员侧 `/opt/tennis-ai/.data/coach-publish.json`（`status=published`），web / 小程序 / APK 目录可见。

证书与回复视频存 `.data/`，经 `/api/certs/file`、`/api/media/file` 提供（避免 standalone `public/` 被 apply 清掉导致 404）。

登录后 **我的介绍**：编辑特长/认证、成绩履历、回复时间；认证教练保存时保持学员侧 published。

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
