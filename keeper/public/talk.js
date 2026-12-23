// Talk: messages both ways, whether it has read yours, and when it will.
import { $, el, getJson, postJson, getScope, clock, midnight, dateLong, sig, DAY } from './util.js'
import { refreshUnread, hasMarks } from './unread.js'
import { S, liveWake, kick } from './app.js'
import { nameOf } from './life.js'

let msgs = []
let seen = null
let sending = false
let pending = []
let lastSent = { text: '', at: 0 }
const SAME_TEXT_MS = 30_000

export function initTalk() {
  const ta = $('talk-text')
  $('talk-form').addEventListener('submit', (e) => { e.preventDefault(); send() })
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send() } })
  ta.addEventListener('input', () => { ta.rows = Math.min(6, Math.max(1, ta.value.split('\n').length)) })
}

export async function showTalk() { const id = getScope(); await load(true); markRead(id) }
/** Opening the conversation marks its messages read: `id`'s, whoever is watched by the time they are here. */
async function markRead(id) {
  if (!hasMarks()) return
  await postJson('/api/reads', { talk: id }).catch(() => {})
  refreshUnread()
}
export function talkTick() {
  if ($('p-talk').hidden) return
  const k = sig(S.now?.message)
  const id = getScope()
  if (k !== seen) load(false).then(() => markRead(id))
  else renderState()
}

async function load(scroll) {
  try {
    const d = await getJson('/api/messages')
    msgs = d.messages ?? []
    seen = sig(S.now?.message)
  } catch { /* keep the list */ }
  render()
  if (scroll) $('talk-form').scrollIntoView({ block: 'end' })
}

/** When a message sent now would be read. */
function willSee() {
  const n = S.now
  if (!n) return { short: '', long: '' }
  if (n.paused) return { short: 'When you resume', long: 'It’s paused. It reads messages when you resume it.', by: null }
  if (liveWake(n)) return { short: 'With its next step', long: 'It’s awake now and reads a message with its next step. Asleep, a message wakes it early if its limits allow.', by: 'soon' }
  if (n.nextWakeAt && n.nextWakeAt > n.at) return { short: `By ${clock(n.nextWakeAt)} at the latest`, long: 'It’s asleep. A message wakes it early if its limits allow; otherwise it reads it at its next wake.', by: n.nextWakeAt }
  return { short: 'At its next wake', long: 'It’s asleep. A message wakes it early if its limits allow.', by: null }
}

function renderState() {
  const n = S.now
  const w = willSee()
  $('talk-when').textContent = w.short
  $('talk-when-sub').textContent = w.long
  const awake = n && liveWake(n)
  const st = $('talk-state')
  st.textContent = !n ? '' : n.paused ? 'paused' : awake ? 'awake · replies in a few minutes' : n.nextWakeAt > n.at ? `asleep · wakes ${clock(n.nextWakeAt)}` : 'asleep'
  st.classList.toggle('is-asleep', !awake)
  $('talk-h').textContent = matchMedia('(min-width: 800px)').matches ? 'Talk' : nameOf()
  // on its own, or its life over: Talk can be read, not written
  const c = n?.creature
  const closed = !!c && (c.mode === 'alone' || c.state === 'dead')
  $('talk-form').hidden = closed
  $('talk-note').hidden = closed
  $('talk-closed').hidden = !closed || c.state === 'dead'
  $('talk-over').hidden = !closed || c.state !== 'dead'
  $('talk-text').placeholder = `Say something to ${nameOf()}…`
}

function render() {
  renderState()
  const t = S.now?.at ?? Date.now()
  const today = midnight(t)
  const w = willSee()
  const out = []
  let lastDay = null
  // a sent message shows once: as waiting until the brain has it
  const stored = msgs.filter((m) => m.direction === 'in').map((m) => m.text)
  pending = pending.filter((p) => { const i = stored.lastIndexOf(p.text); if (i < 0) return true; stored.splice(i, 1); return false })
  for (const m of [...msgs, ...pending.map((p) => ({ direction: 'in', text: p.text, at: p.at, readAt: null }))]) {
    const d = midnight(m.at)
    if (d !== lastDay) {
      lastDay = d
      out.push(el('li', 'msg-day', d === today ? 'Today' : d === today - DAY || Math.round((today - d) / DAY) === 1 ? 'Yesterday' : dateLong(m.at)))
    }
    const me = m.direction === 'in'
    const li = el('li', `msg ${me ? 'is-me' : 'is-it'}`)
    li.dataset.dir = m.direction
    if (!me) {
      const c = $('rail-crt').cloneNode(true)
      c.removeAttribute('id')
      li.append(c)
    }
    li.append(el('p', 'bub', m.text))
    let meta
    if (me) {
      if (m.readAt) meta = el('span', 'msg-meta', `✓ Read ${clock(m.readAt)}`)
      else {
        meta = el('span', 'msg-meta is-wait', w.by === 'soon' ? `${nameOf()} is awake; it will see this with its next step` : w.by ? `It’ll see this by ${clock(w.by)}` : S.now?.paused ? 'It’ll see this when you resume' : 'It’ll see this at its next wake')
      }
    } else meta = el('span', 'msg-meta', clock(m.at))
    li.append(meta)
    out.push(li)
  }
  $('msgs').replaceChildren(...out)
  $('msgs-empty').hidden = msgs.length > 0
}

async function send() {
  const ta = $('talk-text')
  const text = ta.value.trim()
  const err = $('talk-error')
  err.hidden = true
  if (!text || sending || $('talk-form').hidden) return
  if (text === lastSent.text && Date.now() - lastSent.at < SAME_TEXT_MS) {
    err.textContent = 'You just sent that. It will see it.'
    err.hidden = false
    return
  }
  sending = true
  ta.disabled = true
  $('talk-send').disabled = true
  const r = await postJson('/api/command', { do: 'message', text }).finally(() => { sending = false; ta.disabled = false; $('talk-send').disabled = false; ta.focus() })
  if (!r.ok) {
    err.textContent = `Not sent: ${r.error ?? 'the observatory did not answer'}. Your message is still here.`
    err.hidden = false
    return
  }
  lastSent = { text, at: Date.now() }
  pending.push({ text, at: S.now?.at ?? Date.now() })
  ta.value = ''
  ta.rows = 1
  await load(true)
  kick()
}
