# ZQ-188 · 小程序「不支持打开」yqchen.blog

## 结论

| 检查 | 结果 |
|------|------|
| H5 `https://yqchen.blog/tennis/guest/leaderboard?from=mp&guest=1…` | **HTTP 200**，TLS 正常（Let's Encrypt） |
| 匿名 `/tennis/ladder` | 307 → `/tennis/login`（勿再当游客入口） |
| 根因 | 微信 **web-view 业务域名**未生效（控制台未配 / 校验文件不可达），不是 H5 宕机 |

本仓库 **改不了**公众平台白名单。代码侧只把游客入口对齐现网 `/guest/leaderboard`。

---

## 燕青必须在微信公众平台做的事

### 0. 账号前置（否则永远「不支持打开」）

- 小程序须为 **非个人主体**（企业 / 个体工商户等已认证），**个人主体不支持 `<web-view>`**。
- AppID 与开发者工具一致：`wx09896b686bc2f565`。

### 1. 配置业务域名

1. 打开 [微信公众平台](https://mp.weixin.qq.com/) → 登录涨球乐小程序。
2. **开发** → **开发管理** → **开发设置** → **业务域名**（web-view 用的是「业务域名」，不是「服务器域名」里的 request 合法域名）。
3. 点 **开始配置** / **修改** → 下载校验文件（形如 `MP_verify_xxxxxxxx.txt` 或 `WW_verify_xxxxxxxx.txt`）。
4. 把该文件放到服务器，使浏览器能打开：

   ```text
   https://yqchen.blog/<校验文件名>.txt
   ```

   返回 **纯文本**文件内容（与公众平台下载的一致），**不要** HTML / JSON。

5. 业务域名填：**`yqchen.blog`**（不要带 `https://`、不要带 `/tennis`）。
6. 保存。验证通过后再试真机预览 / 体验版。

### 2. 校验文件怎么放到 yqchen.blog（重要）

现网根路径由 **iPitch** 接管：随机 `https://yqchen.blog/某个.txt` 目前是 **JSON 404**，微信校验会失败。

在 `8.216.53.29` 上（示例，文件名以公众平台下载为准）：

```bash
# 1) 上传校验文件
scp MP_verify_xxxxxxxx.txt root@8.216.53.29:/var/www/apk/

# 2) 在 nginx（现网常见 /etc/nginx/conf.d/ipitch.conf）增加精确 location，
#    必须写在 location / 之前或优先匹配：
# location = /MP_verify_xxxxxxxx.txt {
#     alias /var/www/apk/MP_verify_xxxxxxxx.txt;
#     default_type text/plain;
# }

nginx -t && systemctl reload nginx

# 3) 本机验证（应 200 + 纯文本）
curl -sI https://yqchen.blog/MP_verify_xxxxxxxx.txt
curl -s  https://yqchen.blog/MP_verify_xxxxxxxx.txt
```

不要放到 `/opt/tennis-ai/public/` 指望 `/tennis/...` 路径通过校验——微信要求文件在 **域名根路径**。

### 3. 开发者工具 vs 真机

| 环境 | 业务域名 |
|------|----------|
| 微信开发者工具 | 可勾选「不校验合法域名、web-view（业务域名）、TLS…」→ 可绕过 |
| 真机预览 / 体验版 / 正式版 | **强制校验**，未配置即「不支持打开」 |

开发者工具能开、手机不能开 → 几乎可断定是业务域名。

配置生效后：杀进程重开小程序；体验版重新生成；正式版需发版后用户更新。

---

## 本 kit（可选，对齐游客 URL）

```bash
# 覆盖燕青本机工程中的两个文件（AppID / 其它页勿动）
cp deploy/zq188-mp-business-domain/mp-patch/pages/web/web.js \
   /Users/yanqing/Downloads/mp-weixin/pages/web/web.js
cp deploy/zq188-mp-business-domain/mp-patch/pages/home/home.js \
   /Users/yanqing/Downloads/mp-weixin/pages/home/home.js
```

游客 web-view → `https://yqchen.blog/tennis/guest/leaderboard?from=mp&guest=1&next=…`

**仅换这两个文件不能消除「不支持打开」**；必须先完成上面业务域名步骤。

### 已知 H5 后续

- `/tennis/guest/coach` 现网仍 307→登录；排行榜游客页已 200。教练游客可读属另一项（偏好），与本次「不支持打开」无关。

---

## 无需异机构建

未改 Next 产物；**不要**在 `8.216.53.29` 上 `next build`。
