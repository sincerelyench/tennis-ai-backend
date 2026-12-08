# deploy/coach-admin

涨球乐 **Coach** 独立进程（**勿**并入 `/opt/tennis-ai` 的 `next build`）。

## 已定目标（燕青 · 提案 B）

| Item | Value |
| --- | --- |
| Host | `8.216.53.29`（主站旁路） |
| App root | `/opt/coach-admin` |
| Listen | `127.0.0.1:43128` |
| Public | `https://yqchen.blog/coach`（nginx `location /coach`） |
| Build | **offbox only** — 禁止在 `8.216.53.29` 上 `npm run build` / `next build` |
| DB migrate | `coach_accounts` SQL **须燕青再 OK**；现网仅本地 JSON |

SSH（Mac Keychain）：`voice-diary-prod` / `voice-diary-prod-ssh` + `sshpass`（见 store `docs/server-user-database.md`）。

## Offbox 流程（Mac worker）

在能访问仓库的机器上（本 Cloud 可 pack；**apply 必须在 Mac**）：

```bash
# 1) pack standalone（Linux/Mac 均可；勿在 8.216 上跑）
bash deploy/coach-admin/scripts/pack-offbox.sh outputs/coach-admin-standalone.tgz

# 2) Mac + Keychain → 上传并 apply + nginx /coach
bash deploy/coach-admin/scripts/mac-apply-offbox.sh outputs/coach-admin-standalone.tgz
```

服务器侧入口：`scripts/apply-standalone-on-server.sh`（只解包 standalone，**拒绝**本机构建）。

旧脚本 `apply-on-server.sh` 已改为硬拒绝 on-box build，请改走 standalone。

## 环境

`/opt/coach-admin/.env`（首次 apply 可从 example 生成；密码类变量**勿打印**）：

- `COACH_BASE_PATH=/coach`
- `COACH_COOKIE_SECURE=1`（HTTPS 生产必开）
- `COACH_ADMIN_USERNAME` / `COACH_ADMIN_PASSWORD`（最终审核管理员种子）
- 可选 `COACH_SEED_PASSWORD`（南哥等演示教练）
- 可选 `COACH_UPSTREAM_BASE=https://yqchen.blog/tennis` + `COACH_UPSTREAM_TOKEN`

## 健康检查

```bash
curl -sS http://127.0.0.1:43128/coach/api/health
curl -sS -o /dev/null -w '%{http_code}\n' https://yqchen.blog/coach/api/health
```
