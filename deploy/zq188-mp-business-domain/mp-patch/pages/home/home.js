/** ZQ-188: launcher — guests enter H5 /guest/leaderboard; logged-in users enter app. */
const session = require("../../utils/session")

const GUEST_LEADERBOARD = "/guest/leaderboard"

Page({
  data: {
    status: "正在进入…",
  },
  onShow() {
    const auth = session.auth()
    if (auth && auth.token) {
      this.setData({ status: "正在进入…" })
      wx.redirectTo({
        url:
          "/pages/web/web?token=" +
          encodeURIComponent(auth.token) +
          "&next=" +
          encodeURIComponent(GUEST_LEADERBOARD),
      })
      return
    }
    this.setData({ status: "正在进入排行榜…" })
    wx.redirectTo({
      url: "/pages/web/web?guest=1&next=" + encodeURIComponent(GUEST_LEADERBOARD),
    })
  },
})
