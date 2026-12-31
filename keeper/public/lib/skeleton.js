// What stands in a page's place until its answer is here: grey shapes where its title, faces, rows and cards will be, so that
// nothing jumps when they come. It is only seen while something is really missing: a page that was open before, or was asked for
// ahead (lib/ahead.js), begins with what is known.
//
// A page gets the shape that LIKE names for it, or draws its own with `wait(cx)`. For a part of a page: `rowsWait(4)`, `cardsWait(3)`.
import { living } from './house.js'
import { night } from './parts.js'
import { isPhone } from './ui.js'
import { html } from './view.js'

const line = (w, h = 14) => html`<i class="sk" style=${`width:${w};height:${h}px`}></i>`
const box = (h, w = '100%') => html`<i class="sk skb" style=${`width:${w};height:${h}px`}></i>`
const face = (w) => html`<i class="sk skf" style=${`width:${w}px;height:${Math.round(w * 0.9)}px`}></i>`
const times = (n, fn) => Array.from({ length: n }, (_, i) => fn(i))
// words are never all of one length
const WIDE = [62, 48, 74, 55, 68, 42]
const some = (i, k = 1) => `${Math.round(WIDE[i % WIDE.length] * k)}%`

const row = (i) => html`<div class="skr">${face(44)}<div>${line(some(i, 0.6), 16)}${line(some(i + 2))}</div>${line('64px', 10)}</div>`
const card = (i) => html`<div class="skc">${line(some(i, 0.7), 18)}${line(some(i + 1, 1.2))}${line(some(i + 3))}</div>`
const head = () => html`<div class="skh">${line('min(260px, 60%)', 28)}${line('min(440px, 85%)', 16)}</div>`
/** Rows of a list that is on its way, and cards. They go inside something that says that it is loading. */
export const rowsWait = (n = 4) => html`<div class="skl" aria-hidden="true">${times(n, row)}</div>`
export const cardsWait = (n = 3) => html`<div class="skg" aria-hidden="true">${times(n, card)}</div>`

const SHAPES = {
  rows: () => html`${head()}${rowsWait(5)}`,
  cards: () => html`${head()}${cardsWait(4)}`,
  look: () => html`${head()}${box(isPhone() ? 220 : 320)}<div class="skl">${line('46%', 18)}${line('70%')}${line('58%')}</div>`,
  band: () => html`<div class="sks nsc skt">${night}${isPhone() ? '' : face(56)}<div>${line('min(240px, 60%)', 28)}${line('min(420px, 90%)', 16)}</div></div><div class="skp">${cardsWait(6)}</div>`,
  home: () => html`<div class="sks nsc sko" style=${`height:${isPhone() ? 236 : Math.round(Math.max(290, Math.min(430, innerHeight * 0.48)))}px`}>${night}${face(isPhone() ? 54 : 104)}${face(isPhone() ? 104 : 176)}${face(isPhone() ? 54 : 104)}</div><div class="skp skg">${times(isPhone() ? 2 : 4, (i) => html`<div class="skl">${line(some(i), i ? 14 : 26)}${line(some(i + 1, 1.2))}${line(some(i + 2, 1.2))}${line(some(i + 3))}</div>`)}</div>`,
  crowd: () => html`<div class="sks nsc skw" style="height:clamp(260px, 44vh, 440px)">${night}${line('140px', 28)}<div>${times(isPhone() ? 4 : 8, () => face(isPhone() ? 64 : 92))}</div></div><div class="skp skg two">${times(isPhone() ? 4 : 8, row)}</div>`,
  work: () => html`${head()}${box(56)}<div class="skq">${times(3, () => line('180px', 40))}</div>${cardsWait(3)}`,
  needs: () => html`<div class="skq">${times(isPhone() ? 3 : 7, () => line('96px', 40))}</div><div class="skn">${line('160px', 26)}${box(210)}</div>`,
}
const WHOLE = ['band', 'home', 'crowd'] // from edge to edge, with a sky
const LIKE = {
  home: 'home', agents: 'crowd', work: 'work', needs: 'needs',
  house: 'band', whiteboards: 'band', day: 'band', practice: 'band', lives: 'band', boards: 'band',
  own: 'cards', draft: 'cards', publish: 'cards', manage: 'cards', models: 'cards', shared: 'cards', computers: 'cards', temporary: 'cards', new: 'cards', safety: 'rows', benchmarks: 'cards', 'lab-now': 'cards', untried: 'cards', tests: 'cards',
  mind: 'look', beliefs: 'look', memories: 'look', versions: 'look', compare: 'look', body: 'look', family: 'look', canvas: 'look', lab: 'look', costs: 'look', wake: 'look',
}
/** The shape of the page with this name. `wt` says to everything else that the page is still coming. */
export function skeleton(name) {
  // a few agents are cards, many are a crowd
  const like = name === 'agents' && living().length <= 8 ? 'cards' : LIKE[name] ?? 'rows'
  return html`<div class=${`wt skeleton${WHOLE.includes(like) ? ' whole' : ''}`} role="status"><span class="vh">Loading</span><div class="skx" aria-hidden="true">${SHAPES[like]()}</div></div>`
}
