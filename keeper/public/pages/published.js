// The tab Published of the page Agents: what this person has on evoflock.com, with its numbers. The site is asked when the tab is
// opened, and at no other time.
import { get } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { chip, empty } from '../lib/parts.js'
import { date } from '../lib/time.js'
import { icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { colourFor } from './draft-parts.js'
import { go, learnedSince, livingAs, seenBy, setOff, there, things } from './publish-parts.js'

const DETAILS = 12
const sum = (l) => l.reduce((n, x) => n + x, 0)
export const faceOf = (a, w) => { const c = livingAs(a.name); return c ? creature(c, w) : creature(null, w, { colour: colourFor(a.name), awake: true }) }

export async function loadPublished(cx) {
  let t
  try { t = await there(cx.signal) } catch (err) { if (err.status === 401 || err.name === 'AbortError') throw err; return { wrong: err.message, agents: [] } }
  // their versions, results and what was learned since: each is asked for alone, so the list does not wait for it
  for (const a of t.agents.slice(0, DETAILS)) void details(cx, a)
  return t
}
async function details(cx, a) {
  const c = livingAs(a.name)
  try {
    a.whole = (await get(`/evoflock/one?of=${encodeURIComponent(a.slug)}`, cx.signal)).agent
    const made = a.whole.versions[0]?.made
    if (c && made) a.since = (await learnedSince(c, made, cx.signal)).length
  } catch { a.whole ??= null }
  if (!cx.signal.aborted) cx.draw()
}
export const publishedRight = (cx) => { const d = cx.data?.site; return html`${d?.account?.page ? html`<a class="tx" href=${d.account.page} target="_blank" rel="noopener">Your page there${icon('open', 16)}</a>` : ''}<a class="btn pri" href=${cx.href('agents', { sub: 'drafts' })}>${icon('plus', 18)}Publish ${d?.agents?.length ? 'another' : 'one'}</a>` }

/** Taken on each of the last 30 days, as a line. */
function line(l) {
  const w = 120, h = 30, most = Math.max(1, ...l), at = l.map((x, i) => `${((i * w) / (l.length - 1)).toFixed(1)},${(h - 3 - (x / most) * (h - 7)).toFixed(1)}`).join(' ')
  return html`<svg class="pb-line" width=${w} height=${h} viewBox=${`0 0 ${w} ${h}`} role="img" aria-label=${`Taken ${sum(l)} times in the last 30 days`}><polyline points=${at}></polyline></svg>`
}
function row(cx, a, username) {
  const c = livingAs(a.name), [word, kind] = seenBy(a), more = a.state !== 'off' && a.since > 0, s = cx.state
  const act = a.state === 'off' ? html`<button type="button" class="btn" ?disabled=${!!s.busy} onclick=${async () => { cx.set({ busy: true }); const r = await setOff(a, false, username); if (r) Object.assign(a, { state: r.state }); cx.set({ busy: false }) }}>Put it back<span class="vh"> ${a.name}</span></button>`
    : more ? html`<button type="button" class="btn" onclick=${() => go(cx, 'agent', c.id, a.slug)}>New version<span class="vh"> of ${a.name}</span></button>` : html`<a class="btn" href=${cx.href('manage', { sub: a.slug })}>Manage<span class="vh"> ${a.name}</span></a>`
  return html`<li key=${a.slug} class="pb-row"><span class="dr-f">${faceOf(a, 48)}</span><a class="pb-nm" href=${cx.href('manage', { sub: a.slug })}><b class="el">${a.name}</b><span class="sm">${`Version ${a.latest}${a.whole?.versions[0]?.made ? `, ${date(a.whole.versions[0].made)}` : ''}`}</span></a><span class="pb-sp">${a.month?.length > 1 ? line(a.month) : ''}</span><span class="pb-n"><b>${a.downloads}</b><span class="sm">taken</span></span><span class="pb-n"><b>${a.stars ? a.stars.stars.toFixed(1) : 'None'}</b><span class="sm">${a.stars ? `from ${things(a.stars.from, 'person', 'people')}` : 'no stars yet'}</span></span><span class="pb-ch">${more ? chip(`${a.since} new ${a.since === 1 ? 'thing' : 'things'} learned since`, 'on') : chip(word, kind)}</span><span class="pb-act">${act}</span></li>`
}
export function publishedView(cx) {
  const d = cx.data.site, again = html`<button type="button" class="btn pri" onclick=${async () => { cx.data.site = await loadPublished(cx); cx.draw() }}>Try again</button>`
  if (d.wrong) return empty('evoflock.com can’t be asked now', d.wrong, again)
  if (d.account.state !== 'in') return empty('You are not signed in there', 'With an account on evoflock.com you publish your agents and see here how they do.', html`<a class="btn pri" href=${cx.href('account', { sub: ['then', location.hash] })}>Sign in</a>`)
  if (!d.agents.length) return empty('Nothing is published yet', 'Open a draft and press “Publish it”. You read all of it before anybody else can see it.', html`<a class="btn" href=${cx.href('agents', { sub: 'drafts' })}>To the drafts</a>`)
  const l = d.agents, counted = l.filter((a) => a.month), rated = l.filter((a) => a.stars), from = sum(rated.map((a) => a.stars.from)), known = l.filter((a) => a.whole), grades = known.flatMap((a) => a.whole.grades), good = grades.filter((g) => g.confirmed > g.differed).length
  const tile = (label, n, text) => html`<section class="k-card"><h2 class="k-lb">${label}</h2><p class="k-num">${n}</p><p class="sm">${text}</p></section>`
  return html`<div class="pb-tiles">${tile('Taken in 30 days', counted.length ? sum(counted.map((a) => sum(a.month))) : 'Not counted', counted.length ? `${sum(l.map((a) => a.week ?? 0))} of them in the last 7 days` : 'The site counts by day from now on')}${tile('Stars', from ? (sum(rated.map((a) => a.stars.stars * a.stars.from)) / from).toFixed(1) : 'None', from ? `from ${things(from, 'person', 'people')}` : 'Nobody rated one yet')}${tile('Results others confirmed', good, grades.length ? `of ${grades.length} that you measured` : 'You have not measured any of them')}</div>
<ul class="pb-list" aria-label="Published">${l.map((a) => row(cx, a, d.account.username))}</ul><p class="sm">The numbers are asked for when you open this page. evoflock.com is not told anything about your agents that live here.</p>`
}
