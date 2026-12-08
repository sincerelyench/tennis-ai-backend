# deploy/coach-admin

把 `apps/coach` 独立进程挂到目标机（**勿**并入 `/opt/tennis-ai` Next build）。

## 目标机（待确认）

Store 文档**未**标注「东京」主机。已知：

| Host | 角色 |
| --- | --- |
| `8.216.53.29` | 涨球乐主站 Next + Postgres |
| `47.93.203.28` | GPU / FastAPI |

SSH 模式（Mac Keychain）：见 `docs/server-user-database.md` — `voice-diary-prod` + `sshpass`。

在燕青指定东京机或批准提案 A（GPU）/ B（主站旁路端口）之前，**不要** apply。

## 端口 / 路径草案

- 进程：`127.0.0.1:43128` · systemd `coach-admin.service`
- nginx：`location /coach` → 上端口（snippet：`nginx-coach.conf.snippet`）
- 环境：`/opt/coach-admin/.env`（`COACH_SEED_PASSWORD`、可选 `COACH_UPSTREAM_*`）

## Apply（主机确认后）

```bash
# Mac worker with sshpass — example for 提案 A
export SSHPASS="$(tr -d '\n' < ~/.ssh/voice-diary-prod)"
tar czf - -C deploy coach-admin -C .. apps/coach | \
  sshpass -e ssh root@TARGET 'mkdir -p /tmp/coach-admin-kit && tar xzf - -C /tmp/coach-admin-kit'
sshpass -e ssh root@TARGET 'bash /tmp/coach-admin-kit/coach-admin/scripts/apply-on-server.sh /opt/coach-admin'
```

脚本会：同步 `apps/coach` → 目标目录、`npm ci && npm run build`（**Coach 独立小应用，允许在目标机构建**）、安装 systemd、提示 nginx reload。
