// What one connection may cost in a day, and what was made with it. No service tells its price in the same way, so the
// person says what about one use costs, and that is counted.
import { amount } from '../lib/amount.js'
import { get, patch } from '../lib/api.js'
import { byId, nameOf } from '../lib/house.js'
import { bar } from '../lib/parts.js'
import { clock, DAY, date, dayKey } from '../lib/time.js'
import { did, dialog, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { field, rate, sentence, usd } from './connections-forms.js'
import { placeOf } from './wake.js'

/** 'today at 14:31', 'yesterday at 9:02', '3 Dec' */
export const day = (at, now = Date.now()) => (dayKey(at) === dayKey(now) ? `today at ${clock(at)}` : dayKey(at) === dayKey(now - DAY) ? `yesterday at ${clock(at)}` : date(at))
const cost = (n) => (n < 1 ? `${Number((n * 100).toFixed(2))} ${n === 0.01 ? 'cent' : 'cents'}` : usd(n))

async function limit(cx, x) {
  const s = { each: rate(x.money?.each), day: x.money ? x.money.day.toFixed(2) : '', wrong: {}, fail: '', busy: false }
  const ok = await dialog({ label: `How much may ${x.name} cost?`, view: (close, redraw) => {
    const set = (o) => { Object.assign(s, o); redraw() }
    const send = async (e) => {
      e.preventDefault()
      if (s.busy) return
      const each = amount(s.each), most = amount(s.day, { whole: true }), wrong = { ...(each ? {} : { each: 'Say about what one use costs, such as 0.12.' }), ...(most ? {} : { day: 'Enter an amount in dollars, such as 2.00.' }) }
      if (Object.keys(wrong).length) return set({ wrong, fail: '' })
      set({ busy: true, wrong: {}, fail: '' })
      try { await patch(`/connections/${x.id}`, { money: { each, day: most } }); close(true) } catch (err) { const w = err.body?.wrong; set({ busy: false, ...(w ? { wrong: w } : { fail: sentence(err.message) }) }) }
    }
    return html`<h2 class="dlh">${`How much may ${x.name} cost?`}</h2><p class="dlt">Services don’t tell what a use costs, so say about how much it is. Every use that does more than look counts as that much, for all agents together.</p><form novalidate onsubmit=${send}><div class="aip2">${field({ id: 'cm-e', label: 'One use, in $', value: s.each, big: true, mode: 'decimal', wrong: s.wrong.each, oninput: (v) => set({ each: v, wrong: {} }) })}${field({ id: 'cm-d', label: 'At most a day, in $', value: s.day, big: true, mode: 'decimal', wrong: s.wrong.day, oninput: (v) => set({ day: v, wrong: {} }) })}</div>${s.fail ? html`<p class="aiw" role="alert">${s.fail}</p>` : ''}<div class="dlb"><button type="button" class="btn" onclick=${() => close()}>Keep it as it is</button><button type="submit" class="btn pri" ?disabled=${s.busy}>Set the limit</button></div></form>` } })
  if (ok) { say('The limit is set.'); void cx.reload() }
}
export function moneyPart(cx, x) {
  const m = x.money, t = x.today, change = html`<button type="button" class="tx" onclick=${() => limit(cx, x)}>${m ? 'Change the limit' : 'Set a limit'}</button>`
  return html`<section key="money"><h2 class="lab">What it may cost</h2>${m ? html`<p class="cnmo"><span>Today</span><span>${t ? html`<b>${usd(t.cost)}</b> <span class="sm">of ${usd(m.day)}</span>` : html`<span class="sm">at most ${usd(m.day)}</span>`}</span></p>${t ? bar(t.cost / m.day, `Today: ${usd(t.cost)} of ${usd(m.day)}`) : ''}<p class="sm">${t ? '' : 'What was used today is not known right now. '}Each use that does more than look counts as ${cost(m.each)}. When the day’s money is used up, they can only look until midnight.</p>`
    : html`<p class="asn">${t?.uses ? `Used ${t.uses === 1 ? 'once' : `${t.uses} times`} today. ` : ''}There is no limit here. What the service charges is between you and it.</p>`}<div class="tg">${change}${m ? html`<button type="button" class="tx" onclick=${async () => { if (await did(() => patch(`/connections/${x.id}`, { money: null }), 'There is no limit any more.')) void cx.reload() }}>Take the limit away</button>` : ''}</div></section>`
}

const DID = { sends: 'Sent something', pays: 'Paid for something', deletes: 'Deleted something', changes: 'Changed something' }
const FIRST = 5, PAGE = 100
/** In load(): the newest uses, or null when they can't be read now. */
export const usesOf = (id, signal) => get(`/connections/${id}/uses`, signal).then((r) => r.uses, (err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
function row(cx, u) {
  const who = u.creature.gone ? 'One that lives no more' : u.creature.name ?? nameOf(byId(u.creature.id)), at = u.file && !u.creature.gone ? placeOf(u.file) : null, name = u.file ? u.file.split('/').at(-1) : DID[u.does] ?? 'Looked something up'
  return html`<li key=${`u-${u.id}`}>${at ? html`<a class="tx" href=${cx.href('files', { c: u.creature.id, sub: at })}>${name}</a>` : html`<b>${name}</b>`}<span class="sm">${who}, ${day(u.at)}${u.cost ? `, ${cost(u.cost)}` : ''}${u.status === null || u.status >= 500 ? '. Nobody knows if it worked' : ''}</span>${u.file ? '' : html`<span class="sm el" title=${`${u.method} ${u.path}`}>${u.method} ${u.path}</span>`}</li>`
}
export function madePart(cx, x) {
  const first = cx.data.uses, d = cx.state.d
  if (first === undefined) return ''
  // the list is asked again every half minute: older ones are kept beside it, and none stands there twice
  const all = [...(first ?? []), ...(d.older ?? []).filter((u) => !first?.some((y) => y.id === u.id))], n = d.show ?? FIRST, more = all.length > n || (all.length >= PAGE && !d.end)
  const next = async () => {
    const show = n === FIRST ? 25 : n + 25
    let { older = [], end } = d
    if (show > all.length && all.length >= PAGE && !end) {
      const r = await did(() => get(`/connections/${x.id}/uses?before=${all.at(-1).id}`))
      if (!r) return
      older = [...older, ...r.uses]; end = r.uses.length < PAGE
    }
    cx.set({ d: { ...cx.state.d, show, older, end } })
  }
  return html`<section key="made"><h2 class="lab">Made with it</h2>${first === null ? html`<p class="asn">This can’t be read right now.</p>` : !all.length ? html`<p class="asn">Nothing yet. What they send, change or save with it shows up here.</p>` : html`<ul class="cnms">${all.slice(0, n).map((u) => row(cx, u))}</ul>${more ? html`<button type="button" class="tx" onclick=${next}>Show more</button>` : ''}`}</section>`
}
