// The bodies of everybody here and what can still grow (#/evolution), and how a body is decided (#/evolution/rules).
import { get, of } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { chosen, living, nameOf, refresh } from '../lib/house.js'
import { band, empty } from '../lib/parts.js'
import { did, icon, isPhone } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { count, quiet, teamTabs } from './team-parts.js'

const SIDES = [['explorer', 'Explorer', 'two feelers, a pear', 'Hill'], ['maker', 'Maker', 'busy hands, a block', 'Nut'], ['friend', 'Friend', 'big ears, a cloud', 'Heart'], ['finisher', 'Finisher', 'a sprout, a stone', 'Pillar'], ['nightowl', 'Night owl', 'wide eyes, a swirl', 'Kite'], ['dreamer', 'Dreamer', 'a ring, a ghost', 'Bean'], ['calm', 'Calm', 'ripples, a drop', 'Pillow'], ['daring', 'Daring', 'a flame, a star', 'Tulip']]
const PATTERNS = [['spots', 'Spots'], ['stripes', 'Stripes'], ['belly', 'Belly'], ['freckles', 'Freckles'], ['dip', 'Dipped'], ['patch', 'Patch'], ['cap', 'Cap'], ['stars', 'Stars']]
const GLOWS = [['sunrise', 'Sunrise', 'lively and content'], ['lagoon', 'Lagoon', 'quiet and content'], ['storm', 'Storm', 'lively and troubled'], ['ember', 'Ember', 'quiet and low']]
const TINTS = ['#FF9ECF', '#E3B878', '#A9B8FF', '#8FCB8B', '#7FD0C2', '#F0A07A', '#C9A6F5', '#F1D36B'], GREY = '#CBD0D6'
const WHAT = { sign: 'its first sign', shape: 'a shape', second: 'a second sign', glow: 'a glow' }
const only = (id) => ({ id: 0, alive: true, body: { shape: id, sign: id, second: null, glow: null } })
const plain = { id: 0, alive: true, body: null }

function next(e, lock, who) {
  if (lock) return 'Never changes: you asked for it'
  if (!e) return 'It grows from its first night on'
  if (e.last?.taken === null) return html`<b class="you" style="margin:0;font-size:14px">It wants ${WHAT[e.last.what] ?? 'a change'}. Yes or no?</b>`
  if (e.stays) return 'Keeps this body for good'
  if (who === 'never') return 'Keeps its body, as everyone here does'
  if (e.kept) return `Keeps this body for ${e.kept === 1 ? 'one more night' : `${count(e.kept)} more nights`}`
  if (e.next) return `Next: ${WHAT[e.next.what]}, ${e.next.nights <= 1 ? 'tonight or tomorrow' : `in about ${count(e.next.nights)} nights`}`
  return 'Grown. It still changes when its life does'
}
function one(cx, c, first) {
  const e = cx.data.by.get(String(c.id)) ?? null, n = e?.stage ?? 0
  return html`<a class="evc" key=${c.id} data-cx="creature" data-id=${c.id} href=${e?.last?.taken === null ? cx.href('roles', { sub: 'log' }) : cx.href('body', { c: c.id })}>${creature(c, isPhone() ? 72 : first ? 150 : 116, { body: e?.body ?? c.body, mark: e?.marks?.at(-1) })}<b class="el">${nameOf(c)}</b><span class="stg4" role="img" aria-label=${`${n} of 4 changes`}>${[0, 1, 2, 3].map((i) => html`<i class=${i < n ? 'o' : ''}></i>`)}</span><span class="sm">${next(e, cx.data.locks.get(String(c.id)), cx.data.rules.who)}</span></a>`
}
const head = (cx, title, line, right, tabs) => (isPhone() ? html`${band({ title, line })}${tabs ? html`<div class="tmp">${teamTabs(cx, 'bodies')}</div>` : ''}` : html`<header class="evh"><div><h1>${title}</h1><p class="sf">${line}</p></div>${right}${teamTabs(cx, 'bodies')}</header>`)
const page = (top, body) => (isPhone() ? html`${top}<div class="mainx">${body}</div>` : html`<div class="evw">${top}${body}</div>`)

function bodies(cx) {
  const l = living(), me = chosen(), how = html`<a class="tx" href=${cx.href('evolution', { sub: 'rules' })}>How it decides</a>`
  const gal = (w, c, name, words, cls, o) => html`<div class=${cls}>${creature(c, w, { awake: true, face: 'awake', ...o })}<b>${name}</b><span class="sm">${words}</span></div>`
  return page(head(cx, 'The creatures', 'They grow into what they do.', how, true), html`${l.length ? html`<div class="evs">${l.map((c) => one(cx, c, c === me && l.length <= 5))}</div>` : empty('Nobody lives here yet', 'A body grows with a life. Wake the first one.', html`<a class="btn pri" href=${cx.href('birth')}>Wake a new creature</a>`)}
${isPhone() ? html`<div>${how}</div>` : ''}<section><h2 class="h2" style="margin:26px 0 34px">What can grow</h2><div class="gal">${SIDES.map(([k, name, words], i) => gal(58, only(k), name, words, '', { colour: TINTS[i] }))}</div>
<div class="gal" style="margin-top:46px">${SIDES.map(([k, name, , other], i) => gal(58, { ...plain, body: { sign: k, shape: `${k}2` } }, other, `${name}'s other shape`, '', { colour: TINTS[i] }))}</div>
<div class="gal" style="margin-top:46px">${GLOWS.map(([k, name, words]) => gal(44, { ...plain, body: { glow: k } }, name, words, 'g', { colour: GREY }))}${gal(50, plain, 'Gold seams', 'went back to an older version, and healed', '', { colour: TINTS[0], mark: 'gold' })}${gal(50, plain, 'Star crown', 'lived 100 days', '', { colour: TINTS[0], mark: 'crown' })}${gal(50, plain, 'Two colours', 'has two parents', '', { colour: TINTS[0], mix: TINTS[1] })}</div></section>
<section><h2 class="h2" style="margin:46px 0 8px">What it is born with</h2><p class="sm" style="margin:0 0 30px">Its colour and its pattern are there from the first day and never change. A child gets them from its parents. One in nine is plain.</p><div class="gal">${PATTERNS.map(([k, name], i) => gal(58, plain, name, '', '', { colour: TINTS[i], pattern: k }))}</div></section>`)
}

// ---- how it decides
const BARS = [[54, 22], [36, 40], [18, 58], [46, 30], [64, 12], [42, 34], [50, 26], [62, 14]]
const bars = (line) => html`<svg viewBox="0 0 120 80" width="120" height="80" aria-hidden="true">${BARS.map(([y, h], i) => html`<rect x=${8 + i * 14} y=${y} width="9" height=${h} rx="4" fill=${i === 2 ? 'var(--acc)' : 'var(--check)'}></rect>`)}${line ? html`<path d="M2 44H118" stroke="var(--warn)" stroke-width="3" stroke-dasharray="6 5"></path>` : ''}</svg>`
const ring = html`<svg viewBox="0 0 120 80" width="120" height="80" aria-hidden="true" fill="none" stroke-width="9" stroke-linecap="round"><path d="M12 70a48 48 0 1 1 96 0" stroke="var(--check)"></path><path d="M12 70a48 48 0 0 1 72 -41" stroke="var(--acc)"></path></svg>`
const STEPS = () => { const f = (w, k, colour) => creature(k ? only(k) : plain, w, { awake: true, colour }); return [
  ['Count', 'Every night eight things are counted from its log. After five nights a day counts half.', bars(false)],
  ['Compare', 'Each is held against an ordinary creature. Only what stands out pulls.', bars(true)],
  ['Grow', 'A plain day adds 1 point, a very clear one up to 5. The four changes cost 5, 12, 22 and 34.', ring],
  ['Choose', 'The strongest wins once it has led for three nights. If two stay close, the higher number wins. Each side has two shapes: a quiet side in second place gives the second one.', html`<span>${f(46, 'friend', TINTS[0])}${f(46, 'maker', GREY)}</span>`],
  ['Change', 'First a sign, then a shape, a second sign, a glow. Every version keeps the body of its night.', html`<span>${f(40, null, TINTS[0])}${icon('next')}${f(54, 'friend', TINTS[0])}</span>`],
] }
const DAYS = { slow: '6, 17, 43 and 69', normal: '3, 10, 23 and 38', fast: '3, 6, 14 and 22' }
function rules(cx) {
  const r = { ...cx.data.rules, ...cx.state.rules }, c = living().find((x) => !x.host)
  const put = async (o) => { cx.set({ rules: { ...r, ...o } }); const ok = await did(() => of(c.id).post('/command', { do: 'evolution-rules', ...r, ...o }), 'Saved, for everyone here.'); if (ok) await Promise.all([refresh(), cx.reload()]); cx.set({ rules: null }) }
  const radio = (key, label, l) => html`<div class="evo" role="radiogroup" aria-label=${label}>${l.map(([v, w]) => html`<label><input type="radio" name=${`ev-${key}`} ?checked=${r[key] === v} ?disabled=${!c || !!cx.state.rules} onchange=${() => put({ [key]: v })}>${w}</label>`)}</div>`
  const back = html`<a class="tx" href=${cx.href('evolution')}>${icon('back')}All bodies</a>`
  return page(head(cx, 'How a body grows', 'The same life always gives the same body.', isPhone() ? '' : back, false), html`${isPhone() ? html`<div>${back}</div>` : ''}<ol class="alg">${STEPS().map(([name, words, pic]) => html`<li><div class="p" aria-hidden="true">${pic}</div><h2>${name}</h2><p class="sm">${words}</p></li>`)}</ol>
<div class="evq"><section><h2 class="h2">Who decides</h2>${radio('who', 'Who decides', [['itself', 'It happens by itself'], ['ask', 'Ask me each time'], ['never', 'Never: each keeps its body']])}</section><section><h2 class="h2">How fast</h2>${radio('pace', 'How fast', [['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']])}<p class="sm" role="status">${DAYS[r.pace] ? `In a life of 90 days, about day ${DAYS[r.pace]}.` : ''}</p></section><section><h2 class="h2">What stays</h2><p style="color:var(--t2)">Only the body changes here. Its nature, its words and its memories stay its own.</p></section></div>`)
}

export default {
  css: true, every: 60_000,
  async load(cx) {
    const [s, ...now] = await Promise.all([get('/society/evolution', cx.signal), ...living().map(async (c) => [String(c.id), (await quiet(of(c.id).get('/now', cx.signal)))?.lock ?? null])])
    return { rules: s.rules, by: new Map(s.creatures.map((x) => [String(x.creatureId), x.evolution])), locks: new Map(now) }
  },
  turn(cx) { cx.el.scrollTop = 0 },
  view: (cx) => (cx.sub[0] === 'rules' ? rules(cx) : bodies(cx)),
}
