// How a thing stands, drawn: the small drawings of a card, a tile and a strip (the look in CLAUDE.md). Each takes plain values
// and knows nothing of where they come from, so a chat, Home and a project draw the same thing the same way. No page keeps
// its own copy: lib/parts.js gives them on.
import { html } from './view.js'

const part = (x) => Math.max(0, Math.min(1, Number(x) || 0))
const r1 = (x) => Math.round(x * 10) / 10
const TICK = html`<svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10.500l4 4 8-9"></path></svg>`
/** What a state is called when only a colour would say it. */
const WORDS = { ok: 'passed', no: 'failed', go: 'running', '': 'waiting' }

/** Whose it is, the first line of a card: the sign of a service or the face of an agent, its name, where it is from, and
 *  at the right what is live. `sign` is drawn by whoever knows it (sign() of a connection, creature() of an agent). */
export const whose = ({ sign = '', name, from = '', right = '', head = 0 }) => html`<div class="k-who">${sign}${head === 2 ? html`<h2>${name}</h2>` : head === 3 ? html`<h3>${name}</h3>` : html`<b>${name}</b>`}<span>${from}</span>${right}</div>`
/** Something goes on right now: the one dot that pulses, with a word. */
export const live = (word) => html`<span class="k-live"><i aria-hidden="true"></i>${word}</span>`
/** Checks as segments: each 'ok', 'no', 'go' (runs now, pulses) or '' (not yet). `label` says it in words. */
export const segs = (states, label = null) => html`<span class="k-segs" role=${label ? 'img' : null} aria-label=${label ?? null} aria-hidden=${label ? null : 'true'}>${states.map((s) => html`<i class=${s === 'go' ? 'go k-run' : s}></i>`)}</span>`
/** The way of a thing in one line: [{ name, state }] with 'ok' (done), 'go' (now) or '' (to come). */
export const steps = (list) => html`<ol class="k-steps">${list.map((s) => html`<li class=${s.state ?? ''} aria-current=${s.state === 'go' ? 'step' : null}><i class=${s.state === 'go' ? 'k-run' : null} aria-hidden="true">${s.state === 'ok' ? TICK : ''}</i><span>${s.name}</span></li>`)}</ol>`
/** Things of several services that belong together, in their order: [{ sign, name, state }]. */
export const chain = (list) => html`<ol class="k-chain">${list.map((s) => html`<li class=${s.state ?? ''}>${s.sign ?? html`<i aria-hidden="true"></i>`}<span>${s.name}</span>${s.state === 'go' ? html`<i class="k-dot k-run" aria-hidden="true"></i>` : ''}</li>`)}</ol>`
/** Bars: numbers, or { value, state } with 'ok', 'no', 'go' or 'calm'. `mark`: before which bar a dashed line stands. */
export function bars(values, { height = 40, mark = null, label = null } = {}) {
  const list = values.map((v) => (typeof v === 'object' && v !== null ? v : { value: v })), n = list.length || 1, w = 400, gap = 3, bw = (w - gap * (n - 1)) / n, top = Math.max(...list.map((v) => Number(v.value) || 0), 0) || 1
  return html`<svg class="k-bars" role=${label ? 'img' : null} aria-label=${label ?? null} aria-hidden=${label ? null : 'true'} width="100%" height=${height} viewBox=${`0 0 ${w} ${height}`} preserveAspectRatio="none">${list.map((v, i) => { const h = Math.max(3, Math.round((Number(v.value) || 0) / top * (height - 4))); return html`<rect class=${v.state ?? ''} x=${r1(i * (bw + gap))} y=${height - h} width=${r1(bw)} height=${h} rx="2"></rect>` })}${mark === null ? '' : html`<line x1=${r1(mark * (bw + gap) - gap / 2)} x2=${r1(mark * (bw + gap) - gap / 2)} y1="0" y2=${height}></line>`}</svg>`
}
/** A curve of numbers from 0 to `top`, a dashed second one to compare it with, and a stretch [from, to] as parts of its width. */
export function curve2(points, { than = null, band = null, height = 60, top = null, label = null } = {}) {
  const w = 400, most = top ?? (Math.max(...points, ...(than ?? []), 0) || 1)
  const way = (l) => l.map((p, i) => `${i ? 'L' : 'M'}${r1(l.length < 2 ? w : i * w / (l.length - 1))} ${r1(height - part(p / most) * (height - 8) - 4)}`).join(' ')
  return html`<svg class="k-curve" role=${label ? 'img' : null} aria-label=${label ?? null} aria-hidden=${label ? null : 'true'} width="100%" height=${height} viewBox=${`0 0 ${w} ${height}`} preserveAspectRatio="none" fill="none">${band ? html`<rect class="band" x=${r1(part(band[0]) * w)} y="0" width=${r1((part(band[1]) - part(band[0])) * w)} height=${height}></rect>` : ''}${points.length > 1 ? html`<path class="under" d=${`${way(points)} L${w} ${height} L0 ${height} Z`}></path>` : ''}${than && than.length > 1 ? html`<path class="than" d=${way(than)}></path>` : ''}${points.length > 1 ? html`<path class="line" d=${way(points)}></path>` : ''}</svg>`
}
/** A ring that fills: how much of a time or a limit is gone, with a large word and a small one inside. */
export function ring(done, { size = 60, big = '', small = '', label = null } = {}) {
  const r = size / 2 - 4, round = 2 * Math.PI * r
  return html`<span class="k-ring" role=${label ? 'img' : null} aria-label=${label ?? null} style=${`width:${size}px;height:${size}px`}><svg aria-hidden="true" width=${size} height=${size}><circle cx=${size / 2} cy=${size / 2} r=${r}></circle><circle class="on" cx=${size / 2} cy=${size / 2} r=${r} stroke-dasharray=${`${r1(round * part(done))} ${r1(round)}`}></circle></svg>${big || small ? html`<span aria-hidden=${label ? 'true' : null}><b style=${`font-size:${Math.round(size * 0.3)}px`}>${big}</b><small>${small}</small></span>` : ''}</span>`
}
/** A leaf of a calendar: the day of the week and the day. `colour`: of whose calendar it is. */
export const leaf = (day, number, colour = null) => html`<span class="k-leaf" aria-hidden="true"><i style=${colour ? `background:${colour}` : null}>${day}</i><b>${number}</b></span>`
/** A day as a line from hour `from` to hour `to`: [{ start, end, name, colour }] in hours, and where now is. */
export function daybar(events, { from = 8, to = 18, now = null } = {}) {
  const at = (h) => r1(part((h - from) / (to - from)) * 100)
  return html`<div class="k-day"><div>${events.map((e) => html`<i style=${`left:${at(e.start)}%;width:${r1(at(e.end) - at(e.start))}%${e.colour ? `;background:${e.colour}` : ''}`}></i><span style=${to - e.end < (to - from) * 0.2 ? `right:calc(${100 - at(e.start)}% + 7px)` : `left:calc(${at(e.end)}% + 7px)`}>${e.name}</span>`)}${now === null || now < from || now > to ? '' : html`<u aria-hidden="true" style=${`left:${at(now)}%`}></u>`}</div><p aria-hidden="true">${Array.from({ length: Math.max(1, Math.round(to - from)) }, (_, i) => html`<span>${from + i}:00</span>`)}</p></div>`
}
/** A number that matters, large, with what it is and how it compares: `tone` 'ok', 'need' or '' for the comparison. */
export const num = (name, value, than = '', tone = '') => html`<div class="k-fig"><span>${name}</span><b class="k-num">${value}</b>${than ? html`<small class=${tone}>${than}</small>` : ''}</div>`
/** What an agent says about it, in its own voice: `who` is its face, drawn by the caller. */
export const says = (who, name, words) => html`<p class="k-says">${who}<span><b>${name}:</b> <span class="k-vo">${words}</span></span></p>`
/** One thing of a list of things to do. */
export const tick = (words, done) => html`<li class=${done ? 'k-tick done' : 'k-tick'}><i aria-hidden="true">${done ? TICK : ''}</i><span>${words}</span><span class="k-sr">${done ? ', done' : ', open'}</span></li>`
/** A face without a picture: the first letter on a colour. */
export const av = (name, colour, size = 24) => html`<span class="k-av" aria-hidden="true" style=${`width:${size}px;height:${size}px;font-size:${Math.round(size * 0.42)}px;background:${colour}`}>${String(name).trim().slice(0, 1).toUpperCase()}</span>`
/** What segments say, in words: "4 of 6 passed, 1 running". */
export function segWords(states) {
  const n = (s) => states.filter((x) => x === s).length, more = ['no', 'go'].filter((s) => n(s)).map((s) => `${n(s)} ${WORDS[s]}`)
  return [`${n('ok')} of ${states.length} passed`, ...more].join(', ')
}
