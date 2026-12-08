# ZQ-183/195 · 生产机禁止本机构建（离机构建 + 同步 `.next`）

生产主机 `8.216.53.29`（约 7.3 GiB RAM、无 swap、多服务）**禁止**默认在本机执行 `next build` / `npm run build`。冷 Turbopack 构建曾多次 OOM 拖死整机。

## Hard rules

1. **异机构建**，把编完的 `.next`（含 `BUILD_ID`）同步到 `/opt/tennis-ai`，再 `systemctl restart tennis-ai`。
2. **禁止** `rm -rf .next/*`（或等价清空）。
3. **禁止**在已有 `next build` 进程时再开第二个。
4. **禁止**每次 apply 前 `cp -a .next .next.bak-*` 堆备份；回滚只保留 **一个** 已知好的完整快照。
5. `tennis-ai` 的 `MemoryMax` 必须有限（不要 `infinity`）。见 `systemd/tennis-ai-memorymax.conf`。
6. **`npm run build` under `/opt/tennis-ai` 默认拒绝**（`scripts/guarded-next-build.sh`）；仅 `ALLOW_ONBOX_BUILD=1` 紧急路径，且走 `systemd-run MemoryMax=2G MemorySwapMax=0`。

## Kit layout

| Path | Role |
|------|------|
| `scripts/apply-build-hygiene-on-server.sh` | 只打安全补丁（guard / heap / next.config / trim-file / refuse rebuild / runtime guards），**不构建** |
| `scripts/install-onbox-guards.sh` | wrap `.bin/next`（`build`→76）、禁用 `/tmp/zq_clean_build*`、MemoryMax drop-in |
| `scripts/sync-next-artifact.sh` | rsync/tar 同步编完的 `.next` + 重启 |
| `scripts/cleanup-next-leftovers.sh` | 一次性清理 `.next.bak*` / `.corrupt*` / `.half-failed*`（不删 live `.next`） |
| `scripts/patch-package-build.py` | `package.json` → `bash scripts/guarded-next-build.sh` |
| `scripts/patch-next-config-mediabunny.py` | 去掉 `transpilePackages: ["mediabunny"]` |
| `opt-patch/lib/trim-file.ts` | `import("mediabunny")` 动态加载 |
| `opt-patch/next.config.ts` | 无 mediabunny transpile 的推荐配置 |
| `systemd/tennis-ai-memorymax.conf` | 推荐 MemoryMax drop-in（3G，非 infinity） |
| `../../scripts/guarded-next-build.sh` | `npm run build` 入口：生产树拒绝；异机允许；紧急本机 cgroup |
| `../../scripts/atomic-next-rebuild.sh` | **默认拒绝**本机构建；仅 `ALLOW_ONBOX_BUILD=1` 紧急路径 |
| `../scripts/forbid-onbox-build.sh` | 供其它 `apply-on-server.sh` source，取代本机 rebuild 段 |

## 正常发布

```bash
# A) 一次性卫生 + 运行时防护（生产 SSH 可用时；不碰 live .next）
bash deploy/prod-offbox-build/scripts/apply-build-hygiene-on-server.sh /opt/tennis-ai
# 或只装防护：
# bash deploy/prod-offbox-build/scripts/install-onbox-guards.sh /opt/tennis-ai

# B) 构建机（本机 / CI / 大内存 VM）— 路径不要是 /opt/tennis-ai
cd /tmp/tennis-ai-offbox-build   # 与 /opt/tennis-ai 同源树
npm ci            # 如需
npm run build     # guarded-next-build：heap 1536；非 /opt 路径放行
test -f .next/BUILD_ID

# C) 同步到生产并重启
bash deploy/prod-offbox-build/scripts/sync-next-artifact.sh \
  --from /path/to/app/.next --root /opt/tennis-ai
# 或打包：tar -C /path/to/app -czf next.tgz .next
# bash …/sync-next-artifact.sh --from next.tgz --root /opt/tennis-ai
```

探活：`curl -sS -o /dev/null -w '%{http_code}\n' -L http://127.0.0.1:43127/tennis/` → `200`。

## Apply kits（必须 offbox-only）

```bash
# shellcheck disable=SC1091
source "$(cd "$(dirname "$0")/../.." && pwd)/scripts/forbid-onbox-build.sh"
# 调用方预先：
export OFFBOX_NEXT_ARTIFACT=/path/to/.next   # 或 .tgz
finish_apply_next_or_refuse "$ROOT"
```

并删掉 apply 开头的整树 `cp -a .next .next.bak-*`。`main` 上的 `deploy/xu-shudong-network-coach` 已按此改写。

## 清理历史半成品（SSH 恢复后跑一次）

```bash
bash deploy/prod-offbox-build/scripts/cleanup-next-leftovers.sh --root /opt/tennis-ai --dry-run
bash deploy/prod-offbox-build/scripts/cleanup-next-leftovers.sh --root /opt/tennis-ai
```

- **不会**删除 live `/opt/tennis-ai/.next`。
- 默认保留 **一个** 带 `BUILD_ID` 的最新快照（`.next.bak*` / `.next.known-good*`）。
- 站点仍 down、只剩一个好快照时：先用该快照恢复并确认 200，再清其余垃圾。

## Emergency only（暂时必须本机编）

```bash
# 1) 确认无其它构建
pgrep -af 'next build' && exit 1

# 2) package.json 已指向 guarded-next-build（apply-build-hygiene）

# 3) cgroup 限制；超限只杀构建，不拖死整机
ALLOW_ONBOX_BUILD=1 bash /opt/tennis-ai/scripts/atomic-next-rebuild.sh /opt/tennis-ai
# 或：
# ALLOW_ONBOX_BUILD=1 npm run build
# → systemd-run --uid=tennis -p MemoryMax=2G -p MemorySwapMax=0 -- next build
```

默认直接跑 `atomic-next-rebuild.sh` / `npm run build` / `rm -rf .next/*` → **拒绝**。

## systemd MemoryMax

仓库内 `deploy/tennis-ai.service` 是旧 Python/uvicorn 单元；生产 Next 单元在机器上的 `/etc/systemd/system/tennis-ai.service`。卫生脚本在 root 下会安装 drop-in；也可手动：

```bash
mkdir -p /etc/systemd/system/tennis-ai.service.d
cp deploy/prod-offbox-build/systemd/tennis-ai-memorymax.conf \
  /etc/systemd/system/tennis-ai.service.d/memorymax.conf
systemctl daemon-reload
systemctl restart tennis-ai
```

建议：`MemoryMax=3G`、`MemorySwapMax=0`（构建另用 `systemd-run … MemoryMax=2G`）。

## 现网恢复

不要在生产机自己跑 `next build`。现网恢复 / 异机构建同步交给有生产 SSH 的 Mac worker（见 Project 任务指派）。
