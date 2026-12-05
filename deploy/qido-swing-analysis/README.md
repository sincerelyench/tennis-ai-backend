# ZQ-184 · 涨球乐挥拍测评（QIDO 前后端）

涨球乐页面收集侧面 / 背面录像和选项，东京的 Next.js 接口校验登录后转发到 QIDO 3.0。报告、骨骼视频和教练点评留在 `https://yqchen.blog/tennis/analysis/swing`。全场分析 `/analysis/match` 不动。

## 接口

登录后：

- `POST /tennis/api/swing/analyze` 转发到 `QIDO_API_BASE/api/analyze`，`brand=zhangqiu`
- `GET /tennis/api/swing/jobs` 只列出当前用户的任务
- `GET /tennis/api/swing/jobs/{id}` 和 `/report`
- `POST /tennis/api/swing/jobs/{id}/ai` 重新生成点评
- `GET /tennis/api/swing/media?job=&name=` 把骨骼视频和击球图留在涨球乐域名下

任务归属写在 `data/swing-jobs.json`（或 `TENNIS_DATA_DIR`）。

## 发布

生产机不跑 `next build`。在大内存机器上编完，再同步 `.next`：

```bash
# 源码补丁先落到 /opt/tennis-ai（不构建）
bash deploy/qido-swing-analysis/scripts/apply-on-server.sh /opt/tennis-ai

# 构建机，树与生产机一致且已打上上面的补丁
cd /path/to/app
npm run build
test -f .next/BUILD_ID

OFFBOX_NEXT_ARTIFACT=/path/to/app/.next \
  bash deploy/qido-swing-analysis/scripts/apply-on-server.sh /opt/tennis-ai
```

入口在教练页「视频指导」顶部。直开：https://yqchen.blog/tennis/analysis/swing
