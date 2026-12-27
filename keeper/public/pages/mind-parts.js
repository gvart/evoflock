// What Scan, Beliefs and Memories share: what is read of a mind, when a memory goes, where a topic stands, and the frame
// of the page: the left column (on a phone the band), the glass in the middle, the chosen part on the right.
import { Failed, of } from '../lib/api.js'
import { house, nameOf } from '../lib/house.js'
import { band } from '../lib/parts.js'
import { DAY, HOUR } from '../lib/time.js'
import { icon, isPhone } from '../lib/ui.js'
import { html, raw } from '../lib/view.js'

export const LATELY = 7 * DAY
export const quiet = (p) => p.catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
/** An answer that says that the mind can't be read is no answer: what was there before stays on the page. */
export const readable = (d) => { if (d?.brain !== 'ok') throw new Failed('Its mind can’t be read right now.', 503); return d }

const MOST = 20 // parts of 300
/** Everything still on its mind: {nodes, links, total}. Each node says when it was used last and when it goes. */
export async function everything(c, signal) {
  const nodes = new Map(), links = []
  let total = 0
  for (let after = 0, i = 0; after !== null && i < MOST; i++) {
    const d = readable(await c.get(`/brain?live=1&after=${after}&limit=300`, signal))
    for (const n of d.nodes) nodes.set(n.id, n)
    links.push(...d.links); total = d.total; after = d.next ?? null
  }
  return { nodes: [...nodes.values()], links: links.filter((l) => !l.archived), total }
}

const SELF = ['belief', 'preference', 'skill'] // what stays in one that is kept as it is (engine/src/lock.ts)
/** When it is put away if nothing brings it up; null when it stays, as in one that never changes. */
export const goesAt = (n) => { const how = house.now?.lock?.how; return how === 'all' || (how === 'self' && SELF.includes(n.kind)) ? null : n.goesAt }
/** 0 it stays, 1 it fades, 2 it is likely gone after the next night. */
export const fades = (n, now = Date.now()) => { const g = goesAt(n); return g === null || g - now > LATELY ? 0 : g - now > DAY ? 1 : 2 }

/** Its last long sleep, from the list of its wakes: {id, startedAt, endedAt, sleep}. */
export async function lastSleep(c, signal) {
  let before = ''
  for (let i = 0; i < 4; i++) {
    const { wakes = [] } = (await c.get(`/wakes${before}`, signal)) ?? {}, s = wakes.find((w) => w.kind === 'sleep' && w.endedAt)
    if (s || !wakes.length) return s ?? null
    before = `?before=${wakes.at(-1).id}`
  }
  return null
}

const kept = new Map() // comparing reads two whole minds, so what came of it is kept for a while
/** What moved in its mind this week: {since, moved: Map(id -> {up, before, after}), said: Map(id -> before), came: Set}, or null without a version to compare with. */
export async function movedBeliefs(id, signal) {
  const c = of(id), { versions = [] } = (await quiet(c.get('/versions', signal))) ?? {}, now = Date.now()
  const old = versions.filter((v) => v.at <= now - LATELY).sort((a, b) => b.at - a.at)[0] ?? versions.filter((v) => v.at < now - HOUR).sort((a, b) => a.at - b.at)[0]
  if (!old) return null
  const key = `${id}/${house.creatures.find((x) => String(x.id) === String(id))?.lifeId}/${old.id}`, had = kept.get(key)
  if (had && now - had.at < 5 * 60_000) return had.what
  const d = await quiet(c.get(`/versions/compare?from=${encodeURIComponent(old.id)}&to=now`, signal)), b = d?.kinds?.belief
  if (d?.brain !== 'ok') return null
  // a memory is the same one only when both its number and its birth match: after going back, numbers come again
  const of_ = (l) => (l ?? []).map((x) => [`${x.id}/${x.made}`, x])
  const what = { since: old.at, moved: new Map(of_(b?.moved).map(([k, x]) => [k, { up: x.after > x.before, before: x.before, after: x.after }])), said: new Map(of_(b?.changed).map(([k, x]) => [k, x.before])), came: new Set(of_(b?.came).map(([k]) => k)) }
  kept.set(key, { at: now, what })
  return what
}
export const keyOf = (n) => `${n.id}/${n.createdAt}`
/** After a memory was deleted. */
export const forgetMoved = () => kept.clear()

/** Surer or less sure, by a sign and a word. */
export const move = (m) => (m ? html`<span class=${`mvd ${m.up ? 'ok' : 'warn'}`}>${icon(m.up ? 'up' : 'M10 5v10M5.500 10.500L10 15l4.500-4.500', 15, 2.2)}${m.up ? 'surer' : 'less sure'}</span>` : '')
export const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`

// ---- places in the body, in hundredths of it. A topic keeps its place for life.
export const PLACES = [[38, 36], [69, 30], [66, 60], [37, 70], [18, 56], [56, 84], [83, 47]]
/** What fits between a place and the edge of the body, as a radius. */
const ROOM = [24, 19, 24, 21, 15, 12.5, 14.5]
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
/** The largest k up to `most` at which round things at these places don't touch. items: [{at: [x, y], room, r: (k) => radius}] */
export function fit(items, most, least) {
  const ok = (k) => items.every((a, i) => a.r(k) <= a.room && items.slice(i + 1).every((b) => a.r(k) + b.r(k) <= far(a.at, b.at)))
  let k = most
  while (k > least && !ok(k)) k -= (most - least) / 40
  return Math.max(least, k)
}
export const placeOf = (t) => ({ at: PLACES[t.place] ?? [50, 50], room: ROOM[t.place] ?? 12 })
const GOLD = Math.PI * (3 - Math.sqrt(5))
/** The n-th seed of a sunflower. */
export const seed = (i, step) => { const r = step * Math.sqrt(i + 0.5), a = i * GOLD; return [r * Math.cos(a), r * Math.sin(a)] }
export const dots = (list, r) => list.map(([x, y]) => `M${(x - r).toFixed(2)} ${y.toFixed(2)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`).join('')

let pen = null
/** The words that fit into a circle this wide, line by line, whole words only; what is left out is an ellipsis. */
export function wordsIn(text, wide) {
  pen ??= document.createElement('canvas').getContext('2d')
  pen.font = `600 14px ${getComputedStyle(document.getElementById('pg')).fontFamily}`
  const words = text.split(/\s+/), LINE = 17
  let best = { n: 0, lines: [] }
  for (let count = 1; count <= 5; count++) {
    const lines = []
    let n = 0
    for (let i = 0; i < count; i++) {
      const y = Math.abs(i - (count - 1) / 2) * LINE + 6, room = wide / 2 > y ? 2 * Math.sqrt((wide / 2) ** 2 - y * y) - 4 : 0
      let line = ''
      while (n < words.length) {
        const next = line ? `${line} ${words[n]}` : words[n], more = i === count - 1 && n < words.length - 1 ? '…' : ''
        if (pen.measureText(next + more).width > room) break
        line = next; n++
      }
      if (!line) break
      lines.push(line)
    }
    if (lines.length === count && n > best.n) best = { n, lines }
    if (best.n === words.length) return best.lines
  }
  if (best.n) best.lines[best.lines.length - 1] += '…'
  // one long word may come nearer to the edge than the others
  else if (pen.measureText(words[0]).width < wide - 3) return [words[0]]
  return best.lines
}

// ---- the frame
export const SCAN = html`<span aria-hidden="true" class="scn"></span>`
export const BODY = raw('<span aria-hidden="true" class="shl"></span>')
/** `right`: false where something of ours stands in that corner. */
export const glass = (inside, { corner = true, list = false } = {}) => html`<div class=${`stg${list ? ' ls' : ''}`}><div aria-hidden="true" class="grd"></div><span aria-hidden="true" class="crn dk"><i></i><i></i><i></i>${corner ? html`<i style="right:14px;top:14px;border-width:2px 2px 0 0"></i>` : ''}</span>${inside}</div>`
export const pictureOrList = (list, set) => html`<div class="sg" role="group" aria-label="Show as"><button type="button" class="ch" aria-pressed=${String(!list)} onclick=${() => set(false)}>Picture</button><button type="button" class="ch" aria-pressed=${String(list)} onclick=${() => set(true)}>List</button></div>`
/** The chips and the search field under the glass. chips: [{key, name, n}] */
export const filters = ({ chips, on, pick, q, search, label }) => html`<div class="tg mft"><div role="group" aria-label="Show">${chips.map((c) => html`<button type="button" class="ch" key=${c.key} aria-pressed=${String(on === c.key)} onclick=${() => pick(c.key)}>${c.name}${c.n === null ? '' : html` <span>${c.n}</span>`}</button>`)}</div><label class="vh" for="mq">${label}</label><input id="mq" class="fd" type="search" placeholder="Search" autocomplete="off" value=${q} oninput=${(_e, i) => search(i.value)}></div>`

function numbers(cx, at, s, current) {
  const m = isPhone(), one = (n, long, short, to, on, warn) => html`<a class="vt" href=${to} aria-current=${on ? 'true' : null}><b class=${warn && n ? 'w' : ''}>${n}</b><span class="sm">${m ? short : long}</span></a>`
  return html`<nav class="mdv" aria-label="In numbers">${one(s.believes, s.believes === 1 ? 'thing it believes' : 'things it believes', s.believes === 1 ? 'belief' : 'beliefs', cx.href('beliefs'), at === 'beliefs')}${one(s.remembers, s.remembers === 1 ? 'thing it remembers' : 'things it remembers', s.remembers === 1 ? 'memory' : 'memories', cx.href('memories'), at === 'memories' && current !== 'fading')}${one(s.fading, s.fading === 1 ? 'is fading' : 'are fading', 'fading', cx.href('memories', { sub: 'fading' }), current === 'fading', true)}</nav>`
}
/** at: 'mind', 'beliefs' or 'memories'. sum: one sentence. numbers: {believes, remembers, fading}. centre, chosen, under: what
 *  stands in the middle, on the right, and below the middle. */
export function mindPage(cx, { at, sum, counts, current, help, centre, chosen, under = '' }) {
  const title = `${nameOf(cx.creature)}’s mind`
  const tabs = html`<nav aria-label="View" class="sg">${[['mind', 'Scan'], ['beliefs', 'Beliefs'], ['memories', 'Memories']].map(([p, name]) => html`<a class="ch" href=${cx.href(p)} aria-current=${p === at ? 'page' : null}>${name}</a>`)}</nav>`
  if (isPhone()) return html`${band({ title, line: sum, who: cx.creature })}<div class="mdt" data-at=${at}>${tabs}</div><div class="mainx mdc">${centre}<section class="pn" aria-live="polite" aria-label="The chosen part">${chosen}</section>${under}${numbers(cx, at, counts, current)}<p class="sm">${help}</p></div>`
  return html`<div class="mdg" data-at=${at}><section class="mdl"><h1>${title}</h1><p>${sum}</p>${at === 'mind' ? '' : html`<a class="tx mdu" href=${cx.href('mind')}>${icon('back', 16, 2)}The scan</a>`}${numbers(cx, at, counts, current)}<p class="sm mdh">${help}</p></section><section class="mdc">${centre}${under}</section><section class="pn" aria-live="polite" aria-label="The chosen part">${chosen}</section></div>`
}
