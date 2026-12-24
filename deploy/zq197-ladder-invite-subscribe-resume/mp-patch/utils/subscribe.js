const api = require("./api")
const config = require("../config")
const session = require("./session")

const EVENTS = [
  "ladder",
  "invite",
  "invite_accepted",
  "score_confirm",
  "message",
]

function localTmplMap() {
  const raw = (config && config.subscribeTemplates) || {}
  const out = {}
  for (const ev of EVENTS) {
    const id = String(raw[ev] || "").trim()
    if (id && id.indexOf("REPLACE_") !== 0) out[ev] = id
  }
  // ZQ-197: 「发出的邀请被接受」可复用约球邀请模板 ID
  if (!out.invite_accepted && out.invite) {
    out.invite_accepted = out.invite
  }
  return out
}

function fetchServerTemplates(token) {
  return api
    .wechatSubscribeConfig(token)
    .then((body) => {
      const templates = (body && body.templates) || {}
      const out = {}
      for (const ev of EVENTS) {
        const id = String(templates[ev] || "").trim()
        if (id) out[ev] = id
      }
      return out
    })
    .catch(() => ({}))
}

function mergeTemplates(serverMap) {
  return Object.assign({}, localTmplMap(), serverMap || {})
}

function reportAccepts(token, byTemplateId, eventResults) {
  if (!token) return Promise.resolve()
  return api
    .reportWechatSubscribe(token, {
      byTemplateId: byTemplateId || {},
      results: eventResults || {},
    })
    .catch(() => null)
}

/**
 * Request subscribe for the given events (or all configured).
 * Must run in a user-gesture callback (tap).
 * Returns Promise<{ ok, results, skipped? }>
 */
function requestSubscribe(events) {
  const auth = session.auth()
  const token = auth && auth.token
  const wanted = Array.isArray(events) && events.length ? events : EVENTS.slice()

  return fetchServerTemplates(token).then((serverMap) => {
    const templates = mergeTemplates(serverMap)
    // ZQ-197 fallback if server omitted invite_accepted but invite is set
    if (!templates.invite_accepted && templates.invite) {
      templates.invite_accepted = templates.invite
    }
    const tmplIds = []
    const idToEvents = {}
    for (const ev of wanted) {
      const id = templates[ev]
      if (!id) continue
      if (tmplIds.indexOf(id) === -1) tmplIds.push(id)
      if (!idToEvents[id]) idToEvents[id] = []
      if (idToEvents[id].indexOf(ev) === -1) idToEvents[id].push(ev)
    }
    if (!tmplIds.length) {
      return {
        ok: false,
        skipped: true,
        reason: "no_template_ids",
        results: {},
      }
    }
    return new Promise((resolve) => {
      wx.requestSubscribeMessage({
        tmplIds: tmplIds.slice(0, 5),
        success(res) {
          const byTemplateId = {}
          const eventResults = {}
          for (const id of tmplIds) {
            const status = res && res[id]
            if (status) {
              byTemplateId[id] = status
              const evs = idToEvents[id] || []
              for (let i = 0; i < evs.length; i++) {
                eventResults[evs[i]] = status
              }
            }
          }
          reportAccepts(token, byTemplateId, eventResults).then(() => {
            resolve({ ok: true, results: eventResults, byTemplateId })
          })
        },
        fail(err) {
          resolve({
            ok: false,
            error: (err && (err.errMsg || err.message)) || "requestSubscribeMessage failed",
            results: {},
          })
        },
      })
    })
  })
}

module.exports = {
  EVENTS,
  requestSubscribe,
  localTmplMap,
}
