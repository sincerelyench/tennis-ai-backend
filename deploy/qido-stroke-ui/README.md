# ZQ-189 · 动作指导对齐 QIDO UI + GPU

教练 Tab → 视频指导 → **动作指导** 采用 QIDO v3 信息架构（上传区 / 分步进度 / 报告卡片），分析流量走东京 Next 代理到 GPU：

`QIDO_API_BASE`（默认 `https://qido.47.93.203.28.sslip.io`）

- **不** iframe / 跳转外站 QIDO 网页
- **不**再调用 `https://yqchen.blog/tai`（旧 Zhangqiu FastAPI）
- 全场视频指导 `/analysis/match` 不动
- 报告保留产品四维：重心 / 击球点 / 动力链 / 击球效果（由 QIDO 六维映射）+ 球速/手腕速度 + 雷达/条形

## 关键

登录后：

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| POST | `/tennis/api/swing/analyze` | multipart → QIDO `/api/analyze`，`brand=zhangqiu` |
| GET | `/tennis/api/swing/jobs/{id}` | 进度 |
| GET | `/tennis/api/swing/jobs/{id}/report` | 报告（媒体改写到涨球乐域名） |
| GET | `/tennis/api/swing/health` | 公共探活（含 `analyzer:"qido"`） |

任务归属：`data/swing-jobs.json`。

## 发布（异机构建）

生产机禁止 `next build`。

```bash
# 1) 源码补丁（不构建）
bash deploy/qido-stroke-ui/scripts/apply-on-server.sh /opt/tennis-ai

# 2) 构建机：树与生产一致且已打补丁
cd /path/to/app
NODE_OPTIONS='--max-old-space-size=1536' npm run build
test -f .next/BUILD_ID

# 3) 同步产物
OFFBOX_NEXT_ARTIFACT=/path/to/app/.next \
  bash deploy/qido-stroke-ui/scripts/apply-on-server.sh /opt/tennis-ai
```

点开：涨球乐 → 教练 → 视频指导 → 动作指导。
