# ZQ-183 · 生产机禁止本机构建（离机构建 + 同步 `.next`）

生产主机 `8.216.53.29`（约 7.3 GiB RAM、无 swap、多服务）**禁止**默认在本机执行 `next build` / `npm run build`。冷 Turbopack 构建曾多次 OOM 拖死整机。

## Hard rules

1. **异机构建**，把编完的 `.next`（含 `BUILD_ID`）同步到 `/opt/tennis-ai`，再 `systemctl restart tennis-ai`。
2. **禁止** `rm -rf .next/*`（或等价清空）。
3. **禁止**在已有 `next build` / `npm run build` 进程时再开第二个。
4. **禁止**每次 apply 前 `cp -a .next .next.bak-*` 堆备份；回滚只保留 **一个** 已知好的完整快照。
5. `tennis-ai` 的 `MemoryMax` 必须有限（不要 `infinity`）。见 `systemd/tennis-ai-memorymax.conf`。

## Kit layout

| Path | Role |
|------|------|
| `scripts/apply-build-hygiene-on-server.sh` | 只打安全补丁（heap / next.config / trim-file / refuse rebuild / guards），**不构建** |
| `scripts/install-onbox-guards.sh` | **ZQ-194**：wrap `.bin/next`（`build`→exit 76）、禁用 `/tmp/zq_clean_build*`、装 MemoryMax drop-in |
| `scripts/sync-next-artifact.sh` | rsync/tar 同步编完的 `.next` + 重启 |
| `scripts/cleanup-next-leftovers.sh` | 一次性清理 `.next.bak*` / `.corrupt*` / `.half-failed*`（不删 live `.next`） |
| `scripts/patch-package-build.py` | `package.json` → `NODE_OPTIONS='--max-old-space-size=1536' next build` |
| `scripts/patch-next-config-mediabunny.py` | 去掉 `transpilePackages: ["mediabunny"]` |
| `opt-patch/lib/trim-file.ts` | `import("mediabunny")` 动态加载 |
| `opt-patch/next.config.ts` | 无 mediabunny transpile 的推荐配置 |
| `systemd/tennis-ai-memorymax.conf` | 推荐 MemoryMax drop-in（3G / SwapMax=0） |
| `../../scripts/atomic-next-rebuild.sh` | **默认拒绝**本机构建；仅 `ALLOW_ONBOX_BUILD=1` 紧急路径 |
| `../scripts/forbid-onbox-build.sh` | 供其它 `apply-on-server.sh` source，取代本机 rebuild 段 |

## 正常发布

```bash
# A) 一次性卫生 + 运行时防护（生产 SSH 可用时；不碰 live .next）
bash deploy/prod-offbox-build/scripts/apply-build-hygiene-on-server.sh /opt/tennis-ai
# 或只装防护：
# bash deploy/prod-offbox-build/scripts/install-onbox-guards.sh /opt/tennis-ai

# B) 构建机（本机 / CI / 大内存 VM）
cd /path/to/app   # 与 /opt/tennis-ai 同源树
npm ci            # 如需
npm run build     # 已带 --max-old-space-size=1536
test -f .next/BUILD_ID

# C) 同步到生产并重启
bash deploy/prod-offbox-build/scripts/sync-next-artifact.sh \
  --from /path/to/app/.next --root /opt/tennis-ai
# 或打包：tar -C /path/to/app -czf next.tgz .next
# bash …/sync-next-artifact.sh --from next.tgz --root /opt/tennis-ai
```

探活：`curl -sS -o /dev/null -w '%{http_code}\n' -L http://127.0.0.1:43127/tennis/` → `200`。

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
pgrep -af 'next build|npm run build' && exit 1

# 2) package.json 已是 heap-capped build（apply-build-hygiene）

# 3) cgroup 限制；超限只杀构建，不拖死整机
ALLOW_ONBOX_BUILD=1 bash /opt/tennis-ai/scripts/atomic-next-rebuild.sh /opt/tennis-ai
# 等价于：
# systemd-run --uid=tennis --working-directory=/opt/tennis-ai \
#   -p MemoryMax=2G -p MemorySwapMax=0 -- npm run build
```

默认直接跑 `atomic-next-rebuild.sh` / `npm run build` / `rm -rf .next/*` → **拒绝**。

## systemd MemoryMax

仓库内 `deploy/tennis-ai.service` 是旧 Python/uvicorn 单元；生产 Next 单元在机器上的 `/etc/systemd/system/tennis-ai.service`。请安装本 kit 的 drop-in：

```bash
mkdir -p /etc/systemd/system/tennis-ai.service.d
cp deploy/prod-offbox-build/systemd/tennis-ai-memorymax.conf \
  /etc/systemd/system/tennis-ai.service.d/memorymax.conf
systemctl daemon-reload
systemctl restart tennis-ai
```

建议：`MemoryMax=3G`、`MemorySwapMax=0`（构建另用 `systemd-run … MemoryMax=2G`）。

## 其它 apply kit 怎么改

把原来的：

```bash
echo "==> Rebuild Next"
bash "$ROOT/scripts/atomic-next-rebuild.sh"   # 或 npm run build / rm -rf .next/*
```

换成：

```bash
# shellcheck disable=SC1091
source "$(cd "$(dirname "$0")/../.." && pwd)/scripts/forbid-onbox-build.sh"
finish_apply_next_or_refuse "$ROOT"
# 调用方预先 export OFFBOX_NEXT_ARTIFACT=/path/to/.next
```

并删掉 apply 开头的整树 `cp -a .next .next.bak-*`。

历史分支上大量 `deploy/*/scripts/apply-on-server.sh` 仍写着本机构建；**在复用那些 kit 前**必须改成上述模式，或先安装本 kit 的 refuse 版 `atomic-next-rebuild.sh`（无 `ALLOW_ONBOX_BUILD` 时直接失败，避免再 OOM）。
