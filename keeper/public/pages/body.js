// Its body: how it grew into what it does, night by night, what pulls at it now, and a yes or no to the newest change.
import { of, post } from '../lib/api.js'
import { creature, sideOf } from '../lib/creature.js'
import { nameOf } from '../lib/house.js'
import { empty } from '../lib/parts.js'
import { date } from '../lib/time.js'
import { dialog, icon, isPhone, slider } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { change, timeField, zoneHere } from './jobs-parts.js'
import { bodyWords, command, GLOWS, head, isHere, over, quiet, shapeOf, SIDES } from './versions-parts.js'

const PART = { sign: 'first sign', shape: 'shape', second: 'second sign', glow: 'glow' }, NONE = { sign: null, shape: null, second: null, glow: null }
const what = (c) => (c.what === 'back' ? 'It went back to the body of an older version.' : c.what === 'mixed' ? 'It got this look in a mix.' : c.what === 'glow' ? `It began to glow like a ${GLOWS[c.to][0].toLowerCase()}.` : c.what === 'shape' ? `It grew like ${shapeOf(c.to)}.` : `It grew ${SIDES[c.to].sign}.`)
const why = (c) => { const s = SIDES[sideOf(c.to)]; return c.what === 'back' || c.what === 'mixed' ? '' : c.why === 'mood' ? `It was ${GLOWS[c.to][1]} for many days.` : c.why === 'turn' ? `It lives in another way now: more as a ${s.name.toLowerCase()}.` : c.why === 'close' ? `Two sides were close. ${s.name} won: ${s.does.toLowerCase()}.` : `${s.name} led: ${s.does.toLowerCase()}.` }
/** The body before the first change that is still known. */
const first = (l, now) => (!l.length ? now : l[0].what in NONE ? { ...l[0].body, [l[0].what]: null } : NONE)
const bodyAt = (e, n) => e.changes.filter((c) => c.night <= n).at(-1)?.body ?? first(e.changes, e.body)
/** What it would grow next if this side led; null when this side can't. */
function ifLed(e, k) {
  const w = e.next?.what ?? (e.stage >= 4 ? 'shape' : null)
  if (!w || w === 'glow' || (w === 'second' && (k === e.body.sign || k === sideOf(e.body.shape))) || (w === 'shape' ? sideOf(e.body[w]) : e.body[w]) === k) return null
  return { what: w, to: k, body: { ...e.body, [w]: k } }
}
const nights = (n) => `${n} ${n === 1 ? 'night' : 'nights'}`
function nextWords(e) {
  if (e.stays) return 'It keeps this body for good.'
  if (e.last?.taken === null) return 'It waits for your word.'
  if (e.kept) return `It keeps this body for ${nights(e.kept)} more.`
  if (e.next) return `Its ${PART[e.next.what]} comes in about ${nights(e.next.nights)}.`
  return 'It is fully grown. Its shape and its glow can still change.'
}
const answer = (cx, yes, words) => { const at = cx.data.e.last.at, was = cx.data.e.last.taken; return command(cx, { do: yes ? 'body-take' : 'body-keep', at }, words, was === null ? undefined : () => of(cx.id).post('/command', { do: yes ? 'body-keep' : 'body-take', at })) }
function word(cx, locked) {
  const l = cx.data.e.last, who = nameOf(cx.creature)
  if (!l || !(l.what in NONE)) return ''
  if (l.taken === null) return html`<div class="bx bo-ask"><span class="bo-two" aria-hidden="true">${creature({ ...cx.creature, body: l.before }, 58)}${icon('M3 10h13M11 5l5 5-5 5', 18)}${creature({ ...cx.creature, body: l.body }, 58, { awake: true })}</span><div><b>Its body wants to change. ${what(l).replace('It grew', 'It would grow').replace('It began to glow', 'It would glow')}</b><p class="sm">${why(l)} Only its look changes.</p></div><div class="tg"><button type="button" class="btn pri" ?disabled=${locked} onclick=${() => answer(cx, true, `${who} has a new look.`)}>Let it change</button><button type="button" class="btn" ?disabled=${locked} onclick=${() => answer(cx, false, `${who} keeps its body for now.`)}>Not this one</button></div></div>`
  if (cx.data.e.stays) return ''
  return l.taken ? html`<button type="button" class="tx" ?disabled=${locked} onclick=${() => answer(cx, false, `${who} has the body from before, for two weeks.`)}>Undo its last change</button>` : html`<button type="button" class="tx" ?disabled=${locked} onclick=${() => answer(cx, true, `${who} has a new look.`)}>Let its last change come after all</button>`
}

const stay = (cx, on) => command(cx, { do: 'body-stay', on }, on ? `${nameOf(cx.creature)} keeps this body for good.` : `The body of ${nameOf(cx.creature)} can change again.`, on && cx.data.e.last?.taken === null ? undefined : () => of(cx.id).post('/command', { do: 'body-stay', on: !on }))

// ---- more of one side: a job that comes back, as a side grows only from what it does. Sleep and a calm mood can't be given.
const MORE = {
  explorer: ['Find one thing on the web that is new to you, and tell me in three sentences what it is.', '10:00'],
  maker: ['Make one small thing of your own, a file or a picture, and tell me what it is for.', '10:00'],
  friend: ['Write me what you did today and what you wonder about.', '18:00'],
  finisher: ['Take one thing that you began and did not finish. Finish it, and tell me what it was.', '10:00'],
  nightowl: ['Look at what you began today, and go on with the part that you like most.', '22:00'],
  daring: ['Try a tool or a program that you never used before, and tell me how it went.', '10:00'],
}
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
async function more(cx, side) {
  const who = nameOf(cx.creature), d = { text: MORE[side][0], time: MORE[side][1] }
  const yes = await dialog({ label: `More for its ${SIDES[side].name.toLowerCase()} side`, view: (close, draw) => html`<h2 class="dlh">More for its ${SIDES[side].name.toLowerCase()} side</h2><p class="dlt">${who} gets this as a job every day. It can say that it can’t.</p><label for="bot" class="lab bo-lb">What it does</label><textarea id="bot" class="fd bo-tx" maxlength="4000" value=${d.text} oninput=${(_e, t) => { d.text = t.value; draw() }}></textarea><label for="boh" class="lab bo-lb">Every day at</label>${timeField({ id: 'boh', value: d.time, onchange: (v) => { d.time = v; draw() } })}<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(false)}>Not now</button><button type="button" class="btn pri" ?disabled=${!d.text.trim() || !d.time} onclick=${() => close(true)}>Give it this job</button></div>` })
  if (!yes) return
  const r = await change(cx, (b) => post('/jobs', b), { body: { text: d.text.trim(), who: Number(cx.id), repeat: { days: DAYS, time: d.time, zone: zoneHere() }, zone: zoneHere() }, words: `${who} has it, every day at ${d.time}.` })
  if (r) cx.go('jobs', { sub: r.job.id })
}

export default {
  css: true, every: 60_000,
  async load(cx) {
    if (cx.creature && !cx.creature.alive) return {}
    const c = of(cx.id), [r, now] = await Promise.all([c.get('/evolution', cx.signal), quiet(c.get('/now', cx.signal))])
    return { e: r.evolution, lock: now?.lock ?? null }
  },
  view(cx) {
    const me = cx.creature, e = cx.data.e
    if (!me) return ''
    if (!me.alive) return over(cx)
    const top = head(cx, 'It grows into what it does.', { title: `${nameOf(me)}’s body`, more: html`<a class="tx" href=${cx.href('evolution', { sub: 'rules' })}>How it decides</a>` })
    if (!e) return html`${top}<div class="mainx vs-main">${html`<div class="bo-em">${creature(me, 150)}</div>`}${empty('Round, as on its first day', 'After its first night it is counted here what it does most. After about three nights the first sign grows.')}</div>`
    const last = e.night, from = Math.min(e.nights[0]?.night ?? last, last), n = Math.min(cx.state.n ?? last, last), old = n < last, side = cx.state.side ?? null, may = side && ifLed(e, side), c = e.changes.filter((x) => x.night <= n).at(-1), night = e.nights.find((x) => x.night === n)
    const body = may ? may.body : old ? bodyAt(e, n) : e.body, now = !old && !side
    const big = side ? (may ? `If its ${SIDES[side].name.toLowerCase()} side leads, it grows ${may.what === 'shape' ? `like ${SIDES[side].shape} or ${SIDES[side].shape2}` : SIDES[side].sign}.` : `${SIDES[side].name} stands for ${SIDES[side].sign} and the shapes of ${SIDES[side].shape} and ${SIDES[side].shape2}.`) : `${bodyWords(body)}.`
    const line = side ? `${SIDES[side].does}.${may ? e.next ? '' : ' It has to lead for two weeks.' : ''}` : c && c.night === n ? `${what(c)} ${why(c)}` : c ? why(c) : 'It is still as on its first day.'
    const pos = (x) => `${last === from ? 100 : ((x - from) / (last - from)) * 100}%`, order = Object.keys(SIDES).sort((a, b) => e.pulls[b] - e.pulls[a]), marks = e.changes.filter((x) => x.night >= from)
    return html`${top}<div class="mainx vs-main">${cx.data.lock ? html`<p class="vs-lock">${icon('lock', 18)}<span>It is locked, so its body stays as it is. Its nights still pass.</span><a class="tx" href=${cx.href('versions')}>See the lock</a></p>` : ''}<div class="bo-main"><div class="bo-left"><section class="bo-st" aria-label="Its body"><div class="bo-hl" aria-hidden="true"></div><div class="bo-c">${creature({ ...me, body }, isPhone() ? 180 : 230, { awake: !!me.awake || !!side, mark: now || side ? e.marks[0] : undefined })}</div>
<div class="bo-t" role="status"><p class="sm"><b>${side ? 'What could be' : `Night ${n}`}</b>${side ? '' : old && night ? ` ${date(night.at)}` : ' now'}</p><p class="bo-b">${big}</p><p class="sf">${line}</p></div>
<div class="bo-l"><div class="bo-e">${marks.map((x) => html`<button type="button" key=${`${x.at} ${x.what}`} aria-pressed=${String(!side && c === x)} aria-label=${`Night ${x.night}: ${what(x)}`} data-tip=${`Night ${x.night}: ${what(x)}`} style=${`left:${pos(x.night)}`} onclick=${() => cx.set({ n: x.night, side: null })}>${creature({ ...me, body: x.body }, 38, { awake: false })}</button>`)}</div>${last > from ? html`<div class="bo-r">${slider({ value: n, min: from, max: last, label: 'Night of its life', says: `Night ${n}`, oninput: (v) => cx.set({ n: v, side: null }) })}</div><p class="bo-x sm"><span>${from <= 1 ? 'Born' : `Night ${from}`}</span><span>Now</span></p>` : ''}</div></section>
<div class="tg bo-n"><p><b>${nextWords(e)}</b></p>${word(cx, !!cx.data.lock)}<button type="button" class="tx" onclick=${() => stay(cx, !e.stays)}>${e.stays ? 'Let it change again' : 'Keep this body for good'}</button></div>${e.marks.length ? html`<ul class="bo-m">${e.marks.map((m) => html`<li>${icon(m === 'gold' ? 'undo' : 'star', 18)}<span><b>${m === 'gold' ? 'Golden cracks' : 'A crown of stars'}</b> <span class="sm">${m === 'gold' ? 'It once went back to an older version.' : 'It has lived for a hundred days.'}</span></span></li>`)}</ul>` : ''}</div>
<section><h2 class="h2">What it does most</h2><p class="sm">The line is an ordinary agent. Press one to see what could grow from it.</p><div class="bo-ps" role="group" aria-label="What it does most">${order.map((k) => html`<button type="button" class="bo-p" key=${k} aria-pressed=${String(side === k)} data-tip=${SIDES[k].does} onclick=${() => cx.set({ side: side === k ? null : k })}>${creature({ ...me, body: { ...NONE, sign: k } }, 38, { awake: true })}<b>${SIDES[k].name}</b><span class="vh">, ${e.pulls[k] > 0.55 ? 'more than ordinary' : e.pulls[k] < 0.45 ? 'less than ordinary' : 'ordinary'}</span><span class="bo-bar" aria-hidden="true"><i class=${e.pulls[k] > 0.5 ? 'hi' : ''} style=${`width:${Math.round(e.pulls[k] * 100)}%`}></i></span></button>`)}</div><p class="sm bo-w">${last === 1 ? 'One night was' : `${last} nights were`} counted. The newest ones count most.</p>${side || old ? html`<div class="tg">${side && MORE[side] && isHere(cx.id) && me.mode !== 'alone' ? html`<button type="button" class="btn pri" onclick=${() => more(cx, side)}>Give it more of this to do</button>` : ''}<button type="button" class="btn" onclick=${() => cx.set({ n: null, side: null })}>Back to now</button></div>` : ''}</section></div></div>`
  },
}
