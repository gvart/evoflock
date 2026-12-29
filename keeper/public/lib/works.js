// Training by work: the lab has two works made for the same brief, one with the draft and one by the model alone, and the person
// says which is better (keeper/src/training-works.ts). What the lab, the page of a draft and Talk show of that.
import { post } from './api.js'
import { roomWith } from './chat.js'
import { media } from './media.js'
import { chip } from './parts.js'
import { chooseLink, newest } from './trainings.js'
import { did, icon } from './ui.js'
import { html } from './view.js'

/** What can be made: [its name, several of them, the kinds of drafts that make it]. */
export const KINDS = { film: ['Film', 'films', 'video'], picture: ['Picture', 'pictures', ''], sound: ['Sound', 'sounds', 'music'] }
export const PAIRS = [1, 3, 5], MINUTES = [5, 15, 30], MOST = 15
/** How long so many pairs take at most, as they are made one after the other. */
export const upTo = (pairs, minutes) => { const m = pairs * 2 * minutes; return m <= 90 ? `${m} minutes` : `${(m / 60).toLocaleString('en', { maximumFractionDigits: 1 })} hours` }
/** What both sides had alike, on the card and on the page. */
export const programs = (l) => l.join(', ').replace(/, ([^,]*)$/, ' and $1')

/** Under a work that is not in the form that was asked for: what it is instead. */
export const offLine = (off, i) => (off?.[i] ? html`<p class="wof">${icon('warn', 14)}<span>${off[i]}</span></p>` : '')

const won = (t) => `${t.own} of ${t.own + t.alone}`
/** Who delivered nothing in a pair, and how often in a version: such a pair counts for nobody, and still has to be seen. */
const nobody = { own: (l) => `${l.name} delivered nothing`, alone: () => 'The model alone delivered nothing', both: () => 'Neither delivered anything' }
const misses = (v, side) => (v.works ?? []).filter((w) => w.late === side || w.late === 'both').length
const missed = (v) => misses(v, 'own') + misses(v, 'alone') > 0
/** The same as a sentence; '' when both delivered each time. */
export function missSays(v, l) {
  const own = misses(v, 'own'), alone = misses(v, 'alone'), all = v.works.filter((w) => w.state !== 'making').length, of = (n) => (all === 1 ? 'in the only pair' : `in ${n} of ${all} pairs`)
  return [own ? `${l.name} delivered nothing that can be used ${of(own)}.` : '', alone ? `The model alone delivered nothing that can be used ${of(alone)}.` : ''].filter(Boolean).join(' ')
}
/** One mark for each pair of a version. */
export function cells(v, of) {
  const l = v.works ?? [], says = { own: 'the draft', alone: 'the model alone', late: 'the draft delivered nothing', lone: 'the model alone delivered nothing', none: 'neither delivered anything', wait: 'waits for you', same: 'neither', '': 'still to come' }
  const kind = (w) => (!w || w.state === 'making' ? '' : w.late ? { own: 'late', alone: 'lone', both: 'none' }[w.late] : !w.chosen ? 'wait' : ['own', 'alone'].includes(w.chosen) ? w.chosen : 'same'), all = Array.from({ length: Math.max(of ?? 0, l.length) }, (_, i) => kind(l[i]))
  return html`<span class="wcs" role="img" aria-label=${`Pairs: ${all.map((k) => says[k]).join(', ')}`}>${all.map((k) => html`<i class=${{ own: 'y', alone: 'n', late: 'l', lone: 'l', none: 'l', wait: 'w', same: 's', '': '' }[k]}></i>`)}</span>`
}
/** The last version of which something was chosen. */
export const judged = (l) => l.versions.findLast((v) => v.tally && v.tally.own + v.tally.alone + v.tally.same > 0) ?? null
export const verdictOf = (v) => (v.tally.word === 'better' ? chip('Better', 'ok') : v.tally.word === 'worse' ? chip('Not better yet', 'need') : chip('Too early to say'))
/** How one version did, in a few words. */
export function scoreOf(v, l) {
  const t = v.tally
  if (!t || !v.works?.length) return v.state === 'runs' ? 'at work' : v.state === 'waits' ? 'waits' : 'not made'
  const more = [t.same ? `${t.same} without a winner` : '', misses(v, 'own') ? `${misses(v, 'own')} not delivered` : '', misses(v, 'alone') ? `${misses(v, 'alone')} not delivered by the model alone` : '', t.open ? `${t.open} for you to judge` : ''].filter(Boolean)
  return [t.own + t.alone ? `${won(t)}` : '', ...more].filter(Boolean).join(', ') || (v === newest(l) && v.state === 'runs' ? 'at work' : 'nothing chosen yet')
}
/** How one stands in the list of all drafts: [what was measured, what it says]. */
export function inRow(l) {
  const v = judged(l), last = newest(l)
  // nothing was chosen, as somebody delivered nothing
  if (!v && missed(last) && !last.tally?.open) return { v: last, marks: html`${cells(last)}<b>Nothing to choose</b>`, says: misses(last, 'own') ? chip('Delivered nothing', 'need') : chip('Too early to say') }
  return v ? { v, marks: html`${cells(v)}<b>${v.tally.own + v.tally.alone ? won(v.tally) : 'No winner'}</b>`, says: verdictOf(v) } : null
}
/** What the lab makes right now: the two works by their turn, as nobody may know whose turn it is. */
export function liveWorks(l) {
  const w = l.now?.works
  if (!w) return ''
  const min = Math.max(0, Math.floor((Date.now() - w.since) / 60_000)), at = { part: Math.min(100, Math.max(3, ((Date.now() - w.since) / 60_000 / w.minutes) * 100)), on: true, says: `${Math.min(min, w.minutes)} of ${w.minutes} min` }
  const lane = (name, x) => html`<span class=${x.on ? 'on' : ''}>${name}</span><span class="wbar"><i style=${`width:${x.part}%`} class=${x.on ? 'on' : ''}></i></span><b>${x.says}</b>`
  return html`<div class="tln wkl">${lane('First work', w.first === null ? at : { part: 100, says: 'Done' })}${lane('Second work', w.first === null ? { part: 0, says: 'Next' } : at)}</div>`
}
const fact = (n) => (n < 2 ? 1 : n * fact(n - 1)), byLuck = (n, of) => { let p = 0; for (let k = n; k <= of; k++) p += fact(of) / fact(k) / fact(of - k) / 2 ** of; return p }
/** What more pairs could show, before somebody waits for them. */
function moreSays(l, v) {
  const t = v.tally, n = l.work.pairs, own = t.own + n, of = t.own + t.alone + n, p = byLuck(own, of)
  return `Up to ${upTo(n, l.work.minutes)}.${t.own + t.alone && t.own >= t.alone && !t.open && p < 0.4 ? ` If it wins ${n === 1 ? 'that one too' : `all ${n}`}, that is ${own} of ${of}, which luck alone does 1 time in ${Math.round(1 / p)}.` : ''}`
}
/** Version by version, one mark for each pair, and the way to more of them. */
export function board(cx, l) {
  const list = l.versions.filter((v) => v.works?.length).toReversed(), now = list[0], v = newest(l), room = roomWith(l.by), n = l.work.pairs
  if (!now) return ''
  const more = v.state === 'done' && !l.stopped && now === v && v.works.length + n <= MOST, has = (f) => list.some((x) => x.works.some(f))
  return html`<section class="k-card"><div class="dr-ch"><h2>What you chose, version by version</h2>${room ? chooseLink(cx.href, l, room) : ''}</div><p class="sm">${judged(l) ? `${now === judged(l) ? '' : `Version ${judged(l).n}: `}${judged(l).tally.says}` : now.tally?.open ? 'Nothing is chosen yet. The pairs wait for you in Talk.' : 'There was nothing to choose so far.'}</p>${missed(now) ? html`<p class="wms">${misses(now, 'own') ? icon('close', 16) : ''}<span>${missSays(now, l)} Such a pair counts for nobody.</span></p>` : ''}
<div class="wvs">${list.map((x) => html`<div key=${x.n} class=${x === now ? 'on' : ''}><b>Version ${x.n}</b>${cells(x, x === v ? x.want ?? n : 0)}<span>${scoreOf(x, l)}</span></div>`)}</div>
<p class="wky"><span><i class="y"></i>${l.name}</span><span><i class="n"></i>The model alone</span>${has((w) => w.late) ? html`<span><i class="l"></i>Nothing delivered</span>` : ''}${has((w) => w.chosen && !['own', 'alone'].includes(w.chosen)) ? html`<span><i class="s"></i>No winner</span>` : ''}${has((w) => !w.chosen && !w.late && w.state !== 'making') ? html`<span><i class="w"></i>Waits for you</span>` : ''}</p>
${more ? html`<div class="wmo"><button type="button" class="btn" onclick=${() => void did(() => post(`/training/${l.id}/again`, {}), 'They are made when their turn comes.').then(() => cx.reload())}>Make ${n === 1 ? 'one more pair' : `${n} more pairs`}</button><span class="sm">${moreSays(l, now)}</span></div>` : ''}</section>`
}
function side(l, w, k) {
  const own = (k === 0) === (w.a === 'own'), is = w.chosen === (own ? 'own' : 'alone')
  return html`<div class=${`wsd${is ? ' on' : ''}`}>${w.files ? media([w.files[k]]) : ''}<span>${is ? icon('check', 14, 2.4) : ''}${own ? l.name : 'The model alone'}</span>${offLine(w.off, k)}</div>`
}
const SAID = { same: 'Both were the same to you.', none: 'Neither was good.', words: 'You answered in words, and named none of the two.' }
/** Each pair of the newest version that was shown, with whose is whose once that is chosen. */
export function pairs(l) {
  const v = l.versions.findLast((x) => x.works?.some((w) => w.state !== 'making'))
  if (!v) return ''
  const late = (w) => nobody[w.late](l)
  return html`<section class="k-card"><div class="dr-ch"><h2>The pairs of version ${v.n}</h2></div><ul class="wpl">${v.works.filter((w) => w.state !== 'making').map((w) => html`<li key=${w.id} class=${w.files ? '' : 'one'}>${w.files ? html`<div class="wtw">${side(l, w, 0)}${side(l, w, 1)}</div>` : ''}<div class="wtx"><p class="sf">“${w.brief}”</p>${w.late ? html`<p class="wms">${w.late === 'alone' ? '' : icon('close', 16)}<b>${late(w)}</b></p><p class="sm">Nothing that can be used was there after ${l.work.minutes} minutes, so there was nothing to choose. This pair counts for nobody.</p>` : w.chosen ? html`${SAID[w.chosen] ? html`<p class="sm">${SAID[w.chosen]}</p>` : ''}${w.why ? html`<p class="sm">You said: “${w.why}”</p>` : ''}` : html`<p class="sm">Waits for you in Talk. Whose is whose is said once you have chosen.</p>`}</div></li>`)}</ul>
<p class="wsm"><span class="sm">The same for both</span>${['Same model', programs(['ffmpeg', ...l.work.programs.map((p) => p.split('/').at(-1))]), `${l.work.minutes} min each`].map((x) => html`<span class="k-chip">${x}</span>`)}</p></section>`
}
