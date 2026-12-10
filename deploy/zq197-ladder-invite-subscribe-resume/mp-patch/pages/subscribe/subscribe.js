const session = require("../../utils/session")
const subscribe = require("../../utils/subscribe")

function enterWeb(nextPath) {
  const auth = session.auth()
  if (!auth || !auth.token) {
    wx.redirectTo({ url: "/pages/login/login" })
    return
  }
  const next = nextPath && String(nextPath).startsWith("/") ? String(nextPath) : "/"
  wx.redirectTo({
    url:
      "/pages/web/web?token=" +
      encodeURIComponent(auth.token) +
      "&next=" +
      encodeURIComponent(next),
  })
}

/**
 * ZQ-197: Prefer navigateBack so the H5 web-view (约球弹窗 / 目标人 / 发送步骤)
 * stays alive. Only cold-start / no stack falls back to redirectTo web.
 */
function leaveSubscribe(nextPath) {
  try {
    const pages = typeof getCurrentPages === "function" ? getCurrentPages() : []
    if (pages && pages.length > 1) {
      wx.navigateBack({ delta: 1 })
      return
    }
  } catch (e) {
    /* fall through */
  }
  enterWeb(nextPath)
}

Page({
  data: {
    status: "准备订阅…",
    detail: "",
    done: false,
  },
  onLoad(query) {
    const auth = session.auth()
    if (!auth || !auth.token) {
      wx.redirectTo({ url: "/pages/login/login" })
      return
    }
    const raw = (query && query.events) || ""
    const events = String(raw)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
    const next = (query && query.next) || "/notices"
    this._next = next
    this._resume = Boolean(query && (query.resume === "1" || query.resume === "true"))
    this._events = events.length ? events : subscribe.EVENTS.slice()
    // Login must not block on subscribe template gaps (ZQ-149). If an older
    // build still routes here with from=login, enter the app immediately.
    if (query && query.from === "login") {
      enterWeb(next === "/notices" ? "/" : next)
      return
    }
    this.setData({
      status: "请确认微信订阅弹窗",
      detail: "用于约战、应战、比分确认、留言与排行变动提醒（站内通知仍保留）。拒绝订阅不影响约球发送。",
    })
  },
  onEnable() {
    if (this.data.done) {
      leaveSubscribe(this._next)
      return
    }
    this.setData({ status: "正在请求订阅…" })
    subscribe
      .requestSubscribe(this._events)
      .then((res) => {
        if (res && res.skipped) {
          this.setData({
            status: "模板尚未配置",
            detail:
              "请在微信公众平台创建订阅消息模板，并设置 WECHAT_MP_TMPL_* 或 config.subscribeTemplates。可返回继续约球。",
            done: true,
          })
          setTimeout(() => leaveSubscribe(this._next), 500)
          return
        }
        if (res && res.ok) {
          this.setData({
            status: "订阅完成",
            detail: "正在返回约球流程。若未勾选某类消息，该类将不会推送到微信；站内通知仍保留。",
            done: true,
          })
          setTimeout(() => leaveSubscribe(this._next), 400)
          return
        }
        this.setData({
          status: "订阅未完成",
          detail: (res && res.error) || "可稍后在通知中心再次开启；约球不受影响",
          done: true,
        })
        setTimeout(() => leaveSubscribe(this._next), 500)
      })
      .catch((err) => {
        this.setData({
          status: "订阅失败",
          detail: (err && err.message) || "请重试；约球不受影响",
          done: true,
        })
        setTimeout(() => leaveSubscribe(this._next), 500)
      })
  },
  onSkip() {
    // Deny / skip must still return to 约球
    leaveSubscribe(this._next || "/")
  },
})
