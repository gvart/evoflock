// What Story's pages share: the four views, the column on the left with its three numbers, and plain words for sizes and days.
import { nameOf, house } from '../lib/house.js'
import { band, views } from '../lib/parts.js'
import { date, DAY, midnight } from '../lib/time.js'
import { isPhone } from '../lib/ui.js'
import { html } from '../lib/view.js'

export const some = (n, one, many = `${one}s`) => `${typeof n === 'number' ? n.toLocaleString('en') : n} ${n === 1 ? one : many}`
/** The three views of Story. at: 'story', 'wake' or 'said'. Its own whiteboard is with all the others, on Whiteboards. */
export const tabs = (cx, at) => html`<div class="stt">${views([['story', 'Projects'], ['wake', 'Days'], ['said', 'Said vs did']].map(([name, text]) => ({ name: text, to: cx.href(name), on: name === at })), 'Story', true)}</div>`

/** The last thing it wrote or said, for under the title. */
const lately = () => house.now?.voice?.text ?? house.now?.wake?.note ?? ''
/** One of the three numbers. With `press` it is a filter. */
export const number = ({ n, text, on = false, press, colour }) => {
  const inside = html`<b style=${colour ? `color:${colour}` : null}>${n}</b><span class="sm">${text}</span>`
  return press ? html`<button type="button" class="vt" aria-pressed=${String(on)} onclick=${press}>${inside}</button>` : html`<div class="vt">${inside}</div>`
}
/** A page of Story: on a wide window three columns, where the first never moves; on a phone one under the other.
 *  low: on a phone the numbers stand under the rest. */
export function frame(cx, { at, numbers = '', help = '', main, side = '', low = false, wide = 360 }) {
  const name = nameOf(cx.creature), line = lately(), three = html`<div class="stn">${numbers}</div>`
  if (isPhone()) return html`${band({ title: `${name}’s story`, line: line && html`<span class="sf cl">${line}</span>`, who: cx.creature, right: tabs(cx, at) })}<div class="mainx stm">${numbers && !low ? three : ''}${main}${side}${numbers && low ? three : ''}</div>`
  return html`<div class="stg" style=${`--w:${wide}px`}><section class="stl"><h1 data-still>${name}’s story</h1><p class="stw sf cl" data-still>${line}</p>${tabs(cx, at)}${numbers ? three : ''}<p class="sm sth">${help}</p></section>${main}${side}</div>`
}
/** What stands around a page of Story that is on its way (`around` of a page, see app.js). */
export const around = (at) => (cx, body) => (isPhone() ? body : frame(cx, { at, main: html`<section>${body}</section>` }))

/** "today", "yesterday", "4 days ago", "3 Dec" */
export function daysAgo(ms, now = Date.now()) {
  const d = Math.round((midnight(now) - midnight(ms)) / DAY)
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 30 ? `${d} days ago` : date(ms)
}
export function size(b) {
  if (!Number.isFinite(b)) return ''
  return b < 1024 ? `${b} B` : b < 1024 * 1024 ? `${(b / 1024).toFixed(b < 10_240 ? 1 : 0)} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`
}
const IMAGE = /\.(png|jpe?g|gif|webp)$/i, SOUND = /\.(mp3|wav|ogg|oga|flac|m4a|opus)$/i
/** What can be shown of a file, by its name: these are the kinds that the server gives out as what they are. */
export const kindOf = (path) => (IMAGE.test(path) ? 'picture' : SOUND.test(path) ? 'sound' : /\.(md|markdown)$/i.test(path) || /(^|\/)readme$/i.test(path) ? 'note' : /\.html?$/i.test(path) ? 'web' : 'text')
export const fileAt = (c, project, path) => c.url(`/projects/file?project=${encodeURIComponent(project)}&path=${encodeURIComponent(path)}`)
/** The files of a project: the one that explains it first, then the newest. */
export const byUse = (files) => { const own = (f) => (/^readme/i.test(f.path) ? 0 : 1); return [...files].sort((a, b) => own(a) - own(b) || b.mtimeMs - a.mtimeMs) }
export const isUp = (e) => e.name === 'AbortError' || e.status === 401
