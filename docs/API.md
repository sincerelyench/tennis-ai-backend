# 挥拍测评后端接口

网站（QIDO）和涨球乐小程序共用一套接口。只有一个区别：小程序上传时传 `brand=zhangqiu`，生成的骨骼视频水印就是「涨球乐」。

统一使用 `https://tennis.47.93.203.28.sslip.io`。旧域名会返回 308，上传客户端请直接请求新地址。

> 微信小程序的 request / uploadFile 只能访问在小程序后台登记过、已备案的 HTTPS 域名，sslip.io 不行。
> 正式接入时，需要在已备案的域名（例如 yqchen.blog）上加一条反向代理指到这台服务，并把这个域名设为 `PUBLIC_BASE_URL`，这样返回的视频、图片链接也走这个域名。

## 1. 上传并开始分析

`POST /api/analyze`，`multipart/form-data`

| 字段 | 必填 | 说明 |
|---|---|---|
| `side` | 二选一 | 侧面录像文件 |
| `back` | 二选一 | 背面录像文件 |
| `technique` | 否 | `forehand`（默认，正手）/ `backhand`（反手）/ `serve`（发球）/ `mixed`（正反手都有，系统自动区分每一拍） |
| `backhand` | 否 | `two`（默认，双手反拍）/ `one`（单手反拍）。技术是反手或正反手都有时生效 |
| `handed` | 否 | `right` / `left` / `auto`（不确定，系统判断）。默认 `auto`，网页默认选 `right` |
| `age` | 否 | `adult`（默认）/ `teen`（13–17 岁）/ `kid`（12 岁及以下）。少儿和青少年的球速评分按同龄标准 |
| `level` | 否 | 自评 NTRP：空（不清楚）/ `2.0` / `2.5` / `3.0` / `3.5` / `4.0` / `4.5` |
| `player` | 否 | 学员姓名，最多 30 字 |
| `brand` | 否 | `qido`（默认）/ `zhangqiu` |

单个文件不超过 500MB。小程序一次 `wx.uploadFile` 只能传一个文件，所以小程序只传 `side` 一个文件即可。

用户选的值优先于系统识别：选了左手就按左手分析，选了单手反拍就按单反的要点评价。
各选项的中文名可以从 `GET /api/health` 返回的 `options` 里取，小程序直接用它渲染选择框。

返回：`{"job_id": "6d8484f5dd5f"}`

## 2. 查进度

`GET /api/jobs/{job_id}`，建议每 1 秒查一次。

```json
{"status": "running", "stage": "render", "progress": 72, "message": "正在生成骨骼视频，AI 同时在写报告…", "queue_position": 0}
```

- `status`：`queued` → `running` → `done` / `error`（失败时 `message` 写原因）
- `stage` 变成 `render` 后，报告接口已经能取到技术数据和六维评分；视频和教练点评稍后补齐。

## 3. 取报告

`GET /api/jobs/{job_id}/report`

主要字段：

| 字段 | 说明 |
|---|---|
| `score` | 综合分（1–5，一位小数），等于六维平均 |
| `hexagon[]` | 六维：`name`、`score`（可能为 null，表示数据不够）、`basis`（测量依据，一句话） |
| `n_swings` | 识别到的击球次数 |
| `views[]` | 每个机位一项 |
| `views[].video_url` | 骨骼分析视频（mp4），生成前为空 |
| `views[].cover_url` | 封面图 |
| `views[].data.summary` | 汇总：`wrist_kmh`、`ball_kmh`（avg/max/min）、肘角、`cog_level`、`takeback_level`、`shot_mix` |
| `profile` | 用户提交的选项和中文名（`technique_label`、`handed_label`、`age_label` 等） |
| `views[].data.checks[]` | 技术要点：每种技术一组（正手 / 单反 / 双反 / 发球），`items[]` 里每条要点的 `label`、达标拍数 `done`、可判断拍数 `total` |
| `views[].data.swings[]` | 逐拍：`contact_t`、`stroke_label`、`wrist_kmh`、`ball_kmh`、肘角、`cog_level`、`takeback_level`、`contact_image_url` 等 |
| `ai.status` | `pending` / `done` / `error` |
| `ai.ntrp`、`ai.headline`、`ai.summary` | NTRP 估计、一句话结论、总评 |
| `ai.dimensions[]` | 六维的文字点评：`name`、`score`、`comment` |
| `ai.strengths` / `ai.problems` / `ai.drills` | 优点 / 问题 / 训练建议 |
| `ai.courses[]` | 课程推荐：`name`、`detail` |

`ai.status` 为 `error` 时，可以调用下面的接口重新生成点评。

## 4. 重新生成教练点评

`POST /api/jobs/{job_id}/ai`，然后继续轮询报告，直到 `ai.status` 不再是 `pending`。

## 5. 单打 3D 小地图

在网页打开 `?map=1`，或通过 `POST /api/minimap` 上传。请求使用 `multipart/form-data`，字段 `video` 为一段单打录像，支持 MP4、MOV、M4V、WebM、AVI 和 MKV。单个文件最大 500 MB，时长 2 至 120 秒。固定机位、球场完整、双方始终可见的连续镜头效果较好。服务会把一帧球场画面和走位摘要交给 Qwen4-Max 分析。健康检查 `GET /api/health` 中的 `minimap` 表示服务端是否配置了百炼密钥。

上传成功后，保留返回的 24 位十六进制 `job_id`。通过 `GET /api/jobs/{job_id}` 轮询进度，或打开 `?map={job_id}` 恢复页面。小地图与技术测评共用任务队列。小地图任务的 `kind` 为 `minimap`，不会出现在 `GET /api/jobs` 最近测评列表中，也不支持重新生成教练点评。知道任务链接的人可查看结果，请妥善保存链接。

`status` 为 `error` 时显示 `message`。只有 `status` 为 `done` 时才请求 `GET /api/jobs/{job_id}/report`。小地图报告字段如下。

| 字段 | 含义 |
|---|---|
| `kind` | 固定为 `minimap` |
| `video_url` | 在线播放地址，MP4 |
| `download_url` | 相同成片，响应头指定附件下载 |
| `cover_url` | JPG 封面，未生成时为 null |
| `duration_s` | 成片时长，单位为秒 |
| `tracking` | `ball` 表示显示识别到的球路，`players` 表示仅显示可识别的球员走位 |
| `shots` | 识别到的轨迹片段数，不等于准确击球次数 |
| `summary` | 回合建议 |
| `ai_source` | 回合建议的来源，`qwen4-max` 或 `local` |
| `note` | 单机位估算或仅识别到走位的说明 |

任务结束后删除上传的源文件。服务器通过 `MINIMAP_JOBS_DIR` 配置任务目录，默认值为 `outputs/minimap`。成片在服务端保存，通过结果链接播放和下载。
