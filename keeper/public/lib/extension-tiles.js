// The widgets of connected extensions as tiles of Home (docs/extensions.md, `widget`). The home asks the services; this file
// says each tile's answer in one sentence, a line under it and one small drawing, as CLAUDE.md asks of a tile.
import { html } from './view.js'
import { get } from './api.js'
import { bars, curve2 } from './drawn.js'
import { ms } from './blocks.js'
import { pictureOf } from './link-cards.js'

const low = (s) => String(s ?? '').replace(/^Your /, '').replace(/^./, (c) => c.toLowerCase())
const count = (n) => new Intl.NumberFormat('en').format(n)
const words = (v) => (typeof v === 'number' ? count(v) : typeof v === 'string' ? v.trim().slice(0, 80) : '')
const two = (n) => String(n).padStart(2, '0'), hour = (t) => { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}` }
const day = (t, now) => { const d = new Date(t), n = new Date(now); return d.toDateString() === n.toDateString() ? 'today' : d.toDateString() === new Date(now + 86_400_000).toDateString() ? 'tomorrow' : d.toLocaleDateString('en', { weekday: 'long' }) }

/** The answer, the line under it and the small drawing of one widget; null when its kind is not drawn on Home yet. */
export function says(t, now) {
  const w = t.widget, l = t.items, n = l.length, some = `${count(n)}${t.more ? ' or more' : ''}`
  const none = { answer: w.empty || `Nothing in ${low(w.name)}`, line: '' }
  // one thing: "1 waits for you", "1 site", never "1 wait for you" or "1 sites"
  const one = (name) => (n !== 1 || t.more ? name : /^wait /.test(name) ? name.replace(/^wait /, 'waits ') : name.replace(/([^s])s$/, '$1'))
  if (w.show === 'list') return n ? { answer: `${some} ${one(low(w.name))}`, line: l.slice(0, 2).map((x) => words(x.title)).filter(Boolean).join(', ') } : none
  if (w.show === 'count') {
    if (!n) return none
    const by = new Map(); for (const x of l) { const k = words(x[w.by]) || 'other'; by.set(k, (by.get(k) ?? 0) + 1) }
    return { answer: `${some} ${low(w.name)}`, line: [...by].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, c]) => `${c} ${k}`).join(', ') }
  }
  if (w.show === 'number' || w.show === 'curve') {
    const x = l[0], names = Object.entries(w.names ?? {}), [first, ...rest] = names
    if (!x || !first || words(x[first[0]]) === '' || x[first[0]] === 0) return none
    const points = Array.isArray(x.days) ? x.days.map(Number).filter(Number.isFinite) : []
    return { answer: `${words(x[first[0]])} ${low(first[1])}`, line: [low(w.name), ...rest.map(([k, name]) => (words(x[k]) ? `${name.toLowerCase()} ${words(x[k])}` : '')).filter(Boolean)].join(', '), drawn: w.show === 'curve' && points.length > 2 ? curve2(points, { height: 44, label: `${w.name}, day by day` }) : '' }
  }
  if (w.show === 'bars') {
    const values = [...l].sort((a, b) => (ms(a.at) || 0) - (ms(b.at) || 0)).map((x) => Number(x.value) || 0), sum = values.reduce((a, b) => a + b, 0)
    return sum ? { answer: `${count(sum)} ${low(w.name)}`, line: `most in one: ${count(Math.max(...values))}`, drawn: bars(values, { height: 36, label: `${w.name}, one bar each` }) } : none
  }
  if (w.show === 'timeline') {
    const next = l.map((x) => ({ x, start: ms(x.start), end: ms(x.end) })).filter((e) => Number.isFinite(e.start) && (Number.isFinite(e.end) ? e.end : e.start) > now).sort((a, b) => a.start - b.start)[0]
    if (!next) return none
    const on = next.start <= now, when = `${day(next.start, now)}, ${hour(next.start)}${Number.isFinite(next.end) ? ` to ${hour(next.end)}` : ''}`
    return { answer: on ? `Now: ${words(next.x.title) || 'something'}` : day(next.start, now) === 'today' ? `Free until ${hour(next.start)}` : `Nothing more today`, line: on ? `until ${hour(next.end)}` : `${words(next.x.title) || 'Next'}, ${when}` }
  }
  if (w.show === 'gallery') {
    const shots = l.map((x) => pictureOf(t.extension, x.picture)).filter(Boolean).slice(0, 4)
    return n ? { answer: `${some} ${low(w.name)}`, line: words(l[0].title), drawn: shots.length ? html`<span class="k-shots" aria-hidden="true">${shots.map((at) => html`<img alt="" src=${at} loading="lazy">`)}</span>` : '' } : none
  }
  return null
}
/** What to say when a service gave nothing, by the reason the home names: the fact, what happens next or what to do, and
 *  whether the person is needed (then the tile and the chip are amber). */
export function silent(name, why) {
  return ({
    ended: { answer: `Sign in to ${name} again`, line: 'Its sign-in has ended. Open it to sign in', short: 'Sign in again', needs: true },
    refused: { answer: `${name} says no`, line: 'It refuses this sign-in or key. Open it to look', short: 'It says no', needs: true },
    busy: { answer: `${name} asks to wait`, line: 'It was asked too often. It is asked again later', short: 'It asks to wait' },
    slow: { answer: `${name} is slow to answer`, line: 'What it says shows here as soon as it comes', short: 'Slow to answer' },
  })[why] ?? { answer: `${name} did not answer`, line: 'It is asked again in a while', short: 'Did not answer' }
}
/** What tells one item of a tile from another: its link, else its id, else what it is called. */
const keyOfItem = (i) => String(i.link ?? i.id ?? i.title ?? '').slice(0, 300)
/** How many of a tile's items were not there when its person last looked at Home. `seen`: the keys that stood there then;
 *  null when this tile was never looked at, and then nothing counts as new. */
export function newOn(t, seen) {
  if (!Array.isArray(seen) || t.old) return 0
  const was = new Set(seen)
  return new Set(t.items.map(keyOfItem).filter((k) => k && !was.has(k))).size
}
const SEEN = (t) => `xt-seen:${t.extension}-${t.connection.id}`
const seenOf = (t) => { try { const v = JSON.parse(localStorage.getItem(SEEN(t)) ?? 'null'); return Array.isArray(v) ? v : null } catch { return null } }
/** The person looked at Home and went on: what stands on its tiles now is no longer new. One that is silent keeps what was noted. */
export function tilesSeen(raw = raw_) { for (const t of raw) if (!t.old) try { localStorage.setItem(SEEN(t), JSON.stringify([...new Set(t.items.map(keyOfItem).filter(Boolean))].slice(0, 100))) } catch { /* a private window: then nothing is ever new */ } }
/** One tile for Home: { key, to, label, whose, answer, line, drawn }. `sign(icon, size)` draws the connection's sign. `seen(t)`: see newOn. */
export function tileOf(t, { sign = null, now = Date.now(), seen = seenOf } = {}) {
  // silence is not "nothing": only a service that answered can say that there is nothing
  const why = t.old ? silent(t.name, t.why) : null, known = says(t, now), s = known && t.old && (!t.items.length || why.needs) ? { answer: why.answer, line: why.line } : known
  if (!s) return null
  const from = t.connection.name === t.name ? '' : t.connection.name, fresh = newOn(t, seen(t))
  return { key: `${t.extension}-${t.connection.id}`, to: why?.needs ? (/^[kx]-/.test(t.connection.id) ? /* one from a repository: its key is typed where it was added */ '#/findmore' : `#/connections/${t.connection.id}`) : '#/connections', ...(why?.needs ? { needs: true } : {}), label: `${t.name}: ${s.answer}${fresh ? `, ${fresh} new` : ''}`, whose: { sign: sign?.(t.connection.icon, 22) ?? '', name: t.name, from, right: t.old && t.items.length && !why.needs ? html`<span class="k-chip">As it was</span>` : why?.needs ? html`<span class="k-chip need">Needs you</span>` : fresh ? html`<span class="k-chip on">${fresh} new</span>` : '' }, answer: s.answer, line: s.line, drawn: s.drawn ?? '' }
}

let held = [], raw_ = [], at = 0, asking = false, shown = false, sign_ = null
// the tiles were on the screen and the person goes elsewhere: they were seen. The chips go the next time Home is drawn
if (typeof addEventListener === 'function') addEventListener('hashchange', () => { if (!shown) return; shown = false; tilesSeen(); held = raw_.map((t) => tileOf(t, { sign: sign_ })).filter(Boolean) })
const out = new Map()
/** Connections whose sign-in has ended, by name, as far as this window saw: on Home's tiles and in the list of extensions. */
export const signedOut = () => [...out.values()]
/** Notes of each {id, name, ended} whether its sign-in has ended. `all`: these are all there are, so others are forgotten. */
export const noteSignIns = (list, all = false) => { if (all) out.clear(); for (const x of list) { if (x.ended) out.set(x.id, x.name); else out.delete(x.id) } }
/** The tiles as they are known now. Asks the home again when they are older than a minute and calls `again` when they changed. */
export function tilesNow(again, { sign = null, ask = () => get('/extension-tiles') } = {}) {
  if (!asking && Date.now() - at > 60_000) {
    asking = true
    Promise.resolve().then(ask).then((r) => r?.tiles ?? [], () => raw_).then((raw) => { const changed = JSON.stringify(raw) !== JSON.stringify(raw_); held = raw.map((t) => tileOf(t, { sign })).filter(Boolean); noteSignIns(raw.map((t) => ({ id: t.connection.id, name: t.connection.name, ended: t.old && t.why === 'ended' }))); raw_ = raw; at = Date.now(); asking = false; /* a tile seen for the first time has nothing new */ tilesSeen(raw.filter((t) => seenOf(t) === null)); if (changed) again?.() })
  }
  shown = held.length > 0; sign_ = sign
  return held
}
/** For a test: nothing is known any more. */
export const forgetTiles = () => { held = []; raw_ = []; at = 0; asking = false; out.clear() }

/** What leaves the app with it: what its extension showed. */
export const goesToo = (x) => { const a = x.adds, l = a ? [a.cards && 'its links in chats are plain links again', a.tile && `the tile “${a.tile}” leaves Home`].filter(Boolean) : []; return l.length ? `${l.join(', and ').replace(/^./, (c) => c.toUpperCase())}. What it showed is deleted here. ` : '' }
