// The tab Published of the page Agents: what this person has on evoflock.com, with its numbers. The site is asked when the tab is
// opened, and at no other time.
import { get } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { nameOf } from '../lib/house.js'
import { bars, chip, empty, num, whose } from '../lib/parts.js'
import { date } from '../lib/time.js'
import { icon, whole } from '../lib/ui.js'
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

/** One published agent as a card: whose it is, how often it was taken against the week before, a bar for each day, and what to do. */
function card(cx, a, username) {
  const c = livingAs(a.name), [word, kind] = seenBy(a), off = a.state === 'off', more = !off && a.since > 0, s = cx.state, m = a.month ?? [], made = a.whole?.versions[0]?.made
  const week = sum(m.slice(-7)), before = sum(m.slice(-14, -7)), than = m.length < 14 ? `${a.downloads} in all` : week === before ? `${week} in the last 7 days, as in the 7 before` : `${week} in the last 7 days, ${Math.abs(week - before)} ${week > before ? 'more' : 'fewer'} than in the 7 before`
  const taken = m.length > 1 ? num('Taken in 30 days', sum(m), than, m.length >= 14 && week > before ? 'ok' : '') : num('Taken', a.downloads, 'in all')
  const stars = num('Stars', a.stars ? a.stars.stars.toFixed(1) : 'None', a.stars ? `from ${things(a.stars.from, 'person', 'people')}` : 'nobody rated it yet')
  const back = html`<button type="button" class="btn" ?disabled=${!!s.busy} onclick=${async () => { cx.set({ busy: true }); const r = await setOff(a, false, username); if (r) Object.assign(a, { state: r.state }); cx.set({ busy: false }) }}>Put it back<span class="vh"> ${a.name}</span></button>`
  const manage = html`<a class="btn" href=${cx.href('manage', { sub: a.slug })}>Manage<span class="vh"> ${a.name}</span></a>`, page = a.page ?? a.whole?.page
  const out = page ? html`<span></span><a class="k-out" href=${page} target="_blank" rel="noopener">Its page<span class="vh"> of ${a.name}</span> ${icon('open', 16)}</a>` : ''
  const head = whose({ sign: faceOf(a, 22), name: html`<a class="pb-to" href=${cx.href('manage', { sub: a.slug })}>${a.name}</a>`, from: `version ${a.latest}${made ? `, ${date(made)}` : ''}`, right: chip(word, kind) })
  if (off) return html`<li key=${a.slug} class="k-up old"><div class="k-in">${head}<p class="k-tx">${`Not on evoflock.com now. ${a.downloads === 1 ? 'One copy that was taken stays' : `The ${a.downloads} copies that were taken stay`} with those who took ${a.downloads === 1 ? 'it' : 'them'}.`}</p><div class="k-acts">${back}${manage}</div></div></li>`
  return html`<li key=${a.slug} class="k-up"><div class="k-in">${head}<div class="k-nums">${taken}${stars}</div>${m.length > 1 ? bars(m, { height: 36, label: `Taken on each of the last ${m.length} days, ${sum(m)} times in all` }) : ''}${more ? html`<p class="pb-since"><b>Not published yet</b><span>${`${a.since} new ${a.since === 1 ? 'thing' : 'things'} ${c ? nameOf(c) : a.name} learned since this version.`}</span></p>` : ''}<div class="k-acts">${more ? html`<button type="button" class="btn" onclick=${() => go(cx, 'agent', c.id, a.slug)}>New version<span class="vh"> of ${a.name}</span></button>` : ''}${manage}${out}</div></div></li>`
}
export function publishedView(cx) {
  const d = cx.data.site, again = html`<button type="button" class="btn pri" onclick=${async () => { cx.data.site = await loadPublished(cx); cx.draw() }}>Try again</button>`
  if (d.wrong) return empty('evoflock.com can’t be asked now', whole(d.wrong), again)
  if (d.account.state !== 'in') return empty('You are not signed in there', 'With an account on evoflock.com you publish your agents and see here how they do.', html`<a class="btn pri" href=${cx.href('account', { sub: ['then', location.hash] })}>Sign in</a>`)
  if (!d.agents.length) return empty('Nothing is published yet', 'Open a draft and press “Publish it”. You read all of it before anybody else can see it.', html`<a class="btn" href=${cx.href('agents', { sub: 'drafts' })}>To the drafts</a>`)
  const l = d.agents, counted = l.filter((a) => a.month), rated = l.filter((a) => a.stars), from = sum(rated.map((a) => a.stars.from)), known = l.filter((a) => a.whole), grades = known.flatMap((a) => a.whole.grades), good = grades.filter((g) => g.confirmed > g.differed).length
  const tile = (label, n, text) => html`<section class="k-card"><h2 class="k-lb">${label}</h2><p class="k-num">${n}</p><p class="sm">${text}</p></section>`
  return html`<div class="pb-tiles">${tile('Taken in 30 days', counted.length ? sum(counted.map((a) => sum(a.month))) : 'Not counted', counted.length ? `${sum(l.map((a) => a.week ?? 0))} of them in the last 7 days` : 'The site counts by day from now on')}${tile('Stars', from ? (sum(rated.map((a) => a.stars.stars * a.stars.from)) / from).toFixed(1) : 'None', from ? `from ${things(from, 'person', 'people')}` : 'Nobody rated one yet')}${tile('Results others confirmed', good, grades.length ? `of ${grades.length} that you measured` : 'You have not measured any of them')}</div>
<ul class="pb-cards" aria-label="Published">${l.map((a) => card(cx, a, d.account.username))}</ul><p class="sm">The numbers are asked for when you open this page. evoflock.com is not told anything about your agents that live here.</p>`
}
