# ZQ-197 · 排行榜约球被订阅消息打断后回不来 + 发起方应战微信通知

## Bug

1. 排行榜约球/挑战默认跳「微信订阅消息」；点完（同意或拒绝）后**不再回到约球流程**（丢弹窗/目标人/发送步骤）。
2. 对方应战后，发起方应收到微信订阅消息（prefs 五类③），不只站内通知。

## Root cause

| 层 | 问题 |
|----|------|
| H5 | `requestSubscribeBeforeInvite()` 在 `POST intros` **之前** `navigateTo` 订阅页 |
| 小程序 | 订阅结束用 `redirectTo /pages/web` **整页重载** web-view，React 状态全丢 |
| 服务端 | `WECHAT_MP_TMPL_INVITE_ACCEPTED` 未配 → `invite_accepted` send skip；字段布局与约球模板不一致 |

## Fix

1. **先发约球（站内）**，再可选订阅；`requestSubscribeBeforeInvite` 改为 no-op。
2. `sessionStorage` `zq_pending_ladder_invite_v1` 保存对手/步骤；返回后 resume。
3. 订阅页 **`navigateBack` 优先**（保留 web-view）；拒绝/跳过同样返回。
4. `invite_accepted` **回退**到 `WECHAT_MP_TMPL_INVITE`（`y3dQG1ss-…`），用 thing1/2/13 填「已应战」；同模板多事件记额度。

## Kit

| Path | Role |
|------|------|
| `opt-patch/lib/mp-subscribe-client.ts` | pendingInvite + after-invite subscribe |
| `opt-patch/lib/wechat-subscribe.ts` | ACCEPT→INVITE fallback + thing layout |
| `opt-patch/app/api/auth/wechat-subscribe/route.ts` | 同 tmplId 多事件记额度 |
| `scripts/inject-friends-invite-resume.py` | friends-view 手术注入 |
| `scripts/inject-accept-notify.py` | acceptIntro 推送文案 |
| `mp-patch/` | subscribe navigateBack + config/utils |
| `tests/*.mjs` | 静态/注入单测 |

## Apply

```bash
bash deploy/zq197-ladder-invite-subscribe-resume/scripts/apply-on-server.sh /opt/tennis-ai
# 异机构建 .next → sync-next-artifact → systemctl restart tennis-ai
# 小程序：同步 mp-patch → 燕青本机 /Users/yanqing/Downloads/mp-weixin
```

**禁止**生产机本机 `next build`。见 `workflows/prod-offbox-next-build.md`。

## Verify

```bash
node --test deploy/zq197-ladder-invite-subscribe-resume/tests/*.mjs
```

1. 小程序排行榜挑战 → 先看到约球成功/等待应战 → 再进订阅；返回后弹窗/目标仍在。
2. 拒绝订阅仍发出站内邀请。
3. 对方应战 → 发起方微信收到「邀请已接受」（需曾授权该模板 + openid）。

## Four-surface

网页同源；APK/IPA WebView 跟 H5；小程序必须同步 `mp-patch`（navigateBack 在原生页）。
