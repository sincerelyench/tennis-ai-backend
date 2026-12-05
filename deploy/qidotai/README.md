# QIDO → https://yqchen.blog/qidotai/

QIDO 3.0 仍在北京 GPU 主机 `https://qido.47.93.203.28.sslip.io/` 上分析视频。东京 Nginx 把 `https://yqchen.blog/qidotai/` 转到它。

- `/qidotai` 会跳到 `/qidotai/`，这样页面里的 `api/analyze` 才会落在这个前缀下。
- 报告里指向 QIDO 域名的图片地址会改写成 `https://yqchen.blog/qidotai/...`。骨骼视频仍在 OSS。
- 不改涨球乐 `/tennis`，也不在东京跑分析。

```bash
# 在能 SSH 到东京的机器上
ssh root@8.216.53.29 'bash -s' < deploy/qidotai/apply-on-server.sh
```

打开：https://yqchen.blog/qidotai/
