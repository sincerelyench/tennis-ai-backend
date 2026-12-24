module.exports = {
  appTitle: "涨球乐",
  // 开发者工具请勾选「不校验合法域名、web-view（业务域名）、TLS 版本以及 HTTPS 证书」。
  apiBase: "https://yqchen.blog/tennis",
  /**
   * 微信公众平台 → 功能 → 订阅消息 → 我的模板 ID。
   * 占位勿提交真实密钥；Yanqing 在公众平台创建后填入，或只配服务端 WECHAT_MP_TMPL_*。
   * 见 deploy/wechat-subscribe-notify/WECHAT-CONSOLE-TEMPLATES.md
   */
  subscribeTemplates: {
    ladder: "REPLACE_TMPL_LADDER",
    // Yanqing「用户邀约通知」— 详见 deploy/wechat-subscribe-notify/WECHAT-CONSOLE-TEMPLATES.md
    invite: "y3dQG1ss-l3h_Ebe2fhWymaigXuuDYgvL_rvgeT7lg",
    // ZQ-197: 暂无独立 ACCEPT 模板时复用约球邀请模板（服务端同逻辑）
    invite_accepted: "y3dQG1ss-l3h_Ebe2fhWymaigXuuDYgvL_rvgeT7lg",
    score_confirm: "REPLACE_TMPL_SCORE_CONFIRM",
    message: "REPLACE_TMPL_MESSAGE",
  },
}
