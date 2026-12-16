# QIDO TENNIS AI 智能测评 v3

上传定点球训练录像（侧面，可加背面），得到骨骼分析视频、技术数据和 AI 教练报告。

## 线上
- https://tennis.47.93.203.28.sslip.io/
- 服务器目录 `/root/workspace/qido-tennis`，systemd 服务 `qido-tennis`，端口 127.0.0.1:27118
- 更新：在开发机执行 `deploy/push.sh`（不覆盖服务器上的 `.env`、模型、样例、报告）

### 统一域名与历史报告

`tennis` 是唯一的网页入口。旧域名 `qido` 通过 HTTP 308 保留请求路径和查询参数并跳转至 `tennis`。当前测评使用 `?r=`，小地图使用 `?map=`。2.0 网页的上传入口已停用，[旧版报告](https://tennis.47.93.203.28.sslip.io/?job=history) 只读，原来的 `?job=` 分享链接继续有效。

现有服务器上的 `tennis-ai` 服务（27116）仍为早期报告和涨球移动端 `/e1` 提供兼容接口。不要用它替换新版 `qido-tennis`（27118）。两代测评共用 12 位 ID，查询时先查新版，未命中再查旧版。小地图使用独立的 24 位 ID。

正常推送代码无需改动网关。重建网关时，先在原服务器的新版目录运行 `python3 deploy/build_archive.py` 从现有 2.0 模板生成只读页。将 `deploy/Caddyfile` 中两个站点配置合并到 `/etc/caddy/Caddyfile`，保留其余站点。执行 `caddy validate --config /etc/caddy/Caddyfile`，通过后执行 `systemctl reload caddy`。

## 单打 3D 小地图

打开「3D 小地图」标签页或 `/?map=1`，上传 2 至 120 秒、最大 500 MB 的单打视频，生成后可播放或下载带小地图的 MP4。请从看得清球网和两侧底线的画面开始，尽量使用固定机位，避免片头、切镜和已有的轨迹特效。

- 在服务端 `.env` 设置北京地域的 `DASHSCOPE_API_KEY`，按需设置 `MINIMAP_JOBS_DIR`。复用原有 YOLO 姿态模型、任务队列和 FFmpeg，需要 libx264、AAC 和中文字体。
- `pipeline/minimap.py` 调度整个流程。Qwen4-Max 只接收一帧经过缩放的球场画面用于定位，另一次请求仅用走位和落点摘要生成短评。点评请求失败会显示本地训练提示。
- `map_court.py` 用场线校验相机参数，`map_tracking.py` 和 `map_ball.py` 跟踪球员及网球，`map_render.py` 在原画面上合成透视球场、俯视落点和球路。单机位结果是估算值，轨迹段数不能当作击球次数。球迹不清时仅展示走位。
- 任务结束后删除上传的原文件。成片在服务器保留，不进入最近测评列表，持有结果链接即可访问。接口见 [API 文档](docs/API.md)。

## 技术测评流程与耗时（84 秒 720p 样例，服务器 L20-2Q）
1. 骨骼识别：YOLOv8n-pose 直接跑网络，GPU 上批量取 top-k，再在 CPU 做 NMS，约 17 秒。>60fps 的录像按 60fps 抽帧。
2. 技术数据和六维评分马上出：
   - 击球次数、手腕速度和预估球速（按机位距离换算 km/h）、肘角（引拍→击球→随挥）、重心稳定性 5 级、引拍幅度 3 级
   - 六维（1–5 分，由测量直接算出，见 `pipeline/hexagon.py`）：动作稳定性、重心控制、球速/旋转、步伐移动、击球时机、节奏连贯性
3. 同时进行：
   - 生成骨骼视频（霓虹骨骼、手腕轨迹、肘角、实时速度、击球闪光），约 12 秒
   - 教练点评：只把数据（文字）发给 Cursor Cloud Agent（`grok-4.7`，low + fast），约 10–20 秒。模型只写文字和 NTRP，不改六维分数
4. 报告页可打印成 PDF，链接 `?r=<id>` 可分享。

## 代码
- `pipeline/pose.py` 骨骼识别、选人、补帧、平滑
- `pipeline/metrics.py` 挥拍检测和各项指标
- `pipeline/hexagon.py` 六维评分
- `pipeline/render.py` 骨骼视频
- `pipeline/report.py` + `cursor_client.py` AI 报告
- `pipeline/job.py` 串起整个任务，每一步写一次 `report.json`
- `web/app.py` 接口，`web/static/index.html` 页面

## 本地运行
```bash
cp .env.example .env   # 填 CURSOR_API_KEY / CURSOR_SANDBOX_REPO_URL
./run_web.sh           # http://127.0.0.1:27118
python -m unittest tests.test_metrics tests.test_pose_report tests.test_hexagon
```
需要 ffmpeg。样例视频放 `samples/demo.mp4`，模型放 `models/yolov8n-pose.pt`（没有会自动下载）。
