// What the five pages of Versions share: their head, the words for versions, bodies, nature and what changed, the line of
// its life, and going back.
import { get, of, post } from '../lib/api.js'
import { sideOf } from '../lib/creature.js'
import { nameOf, refresh } from '../lib/house.js'
import { band, empty, views } from '../lib/parts.js'
import { clock, date, when } from '../lib/time.js'
import { ask, icon, isPhone, say } from '../lib/ui.js'
import { html } from '../lib/view.js'

export const quiet = (p) => p.catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
export const NOW = 'now'
/** Mixing, files and the lab know only who lives on this machine. */
export const isHere = (id) => !String(id).includes(':')

const TABS = [['versions', 'Line'], ['body', 'Body'], ['genome', 'Genes'], ['compare', 'Compare'], ['checkup', 'Check-up']]
/** The head of the five pages. In a wide window the line of its life leads to the other four, and each has a way back. */
export function head(cx, line, { title = `${nameOf(cx.creature)}’s versions`, more = '' } = {}) {
  const tabs = views(TABS.filter(([p]) => p !== 'checkup' || isHere(cx.id)).map(([p, name]) => ({ name, to: cx.href(p), on: cx.route.name === p })), 'Versions', true)
  return isPhone() ? html`${band({ title, line, who: cx.creature })}<div class="vs-tabs">${tabs}</div>${more ? html`<div class="vs-more">${more}</div>` : ''}`
    : html`<header class="vs-head"><div>${cx.route.name === 'versions' ? '' : html`<a class="tx vs-up" href=${cx.href('versions')}>${icon('back', 16, 2)}Versions</a>`}<h1>${title}</h1><p class="sf">${line}</p></div>${more}</header>`
}

/** What stands around one of them that is on its way (see app.js). */
export const around = (cx, body) => html`${head(cx, '')}<div class="mainx vs-main">${body}</div>`
/** For a creature whose life is over: nothing of it can change any more. */
export const over = (cx) => html`${head(cx, 'Its life is over.')}${empty('Its versions went with it', 'You can look back at its life, and grow someone new from how it was at the end.', html`<a class="btn pri" href=${cx.href('lives')}>Look back</a>`)}`
/** Five sides of a nature: now, and what it is held against. `was`: null when it wasn't written down. */
export const nature = (now, was, before, after = 'Now') => html`${TRAITS.map((t) => html`<div class="vs-tr"><span>${upper(t)}</span><span class="sm">${was ? shift(was[t], now[t]) : now[t] >= 65 ? 'a lot' : now[t] >= 35 ? 'some' : 'a little'}</span><span class="vs-tb" aria-hidden="true">${was ? html`<i style=${`left:${Math.min(was[t], now[t])}%;width:${Math.abs(was[t] - now[t])}%`}></i><u style=${`left:${was[t]}%`}></u>` : ''}<b style=${`left:${now[t]}%`}></b></span></div>`)}<p class="sm vs-key">${was ? html`<span><u aria-hidden="true"></u>${before}</span>` : ''}<span><b aria-hidden="true"></b>${after}</span></p>`

// ---- versions in words
const WHY = { night: (v) => `Night of ${date(v.at)}`, hand: (v) => `Saved ${when(v.at)}`, backup: () => 'Before an update', before: () => 'Before it went back', grew: () => 'Its body changed', mixed: () => 'After a mix' }
const SAYS = { night: 'Every night makes one by itself.', hand: 'You saved this moment.', backup: 'Saved before its program was updated.', before: 'How it was just before it went back.', grew: 'From this day its body looked different.', mixed: 'Something was mixed into it here.' }
/** What a version is called. `list`: all of them, to tell what came after it. */
export const nameIt = (v, list = []) => v.name ?? (v.why === 'before' && list.some((x) => x.why === 'mixed' && x.parent === v.id) ? 'Before the mix' : (WHY[v.why] ?? WHY.hand)(v))
export const saysOf = (v, list = []) => v.note ?? (v.why === 'before' && nameIt({ ...v, name: null }, list) === 'Before the mix' ? 'How it was just before something was mixed into it.' : SAYS[v.why] ?? '')
export const at = (v) => `${date(v.at)}, ${clock(v.at)}`
/** What takes it away, and when. */
export function staysOf(v) {
  if (!v.goes) return 'It stays for good.'
  if (v.goes.nights) return `It makes room for newer ones after ${v.goes.nights} more. A star keeps it for good.`
  return `It stays until ${date(v.goes.at)}. A star keeps it for good.`
}
/** Those it lives on from. The others are ways it left when it went back. */
export function wayOf(versions, headId) {
  const by = new Map(versions.map((v) => [v.id, v])), way = new Set()
  if (!by.has(headId)) return new Set(by.keys())
  let first = null
  for (let v = by.get(headId); v && !way.has(v.id); v = by.get(v.parent)) { way.add(v.id); first = v }
  // from before anybody wrote down which one came from which
  for (const v of versions) if (v.at <= first.at) way.add(v.id)
  return way
}

// ---- a body and a nature in words
export const SIDES = {
  explorer: { name: 'Explorer', does: 'New places on the web and new questions', sign: 'two feelers', shape: 'a pear', shape2: 'a hill' },
  maker: { name: 'Maker', does: 'Files, pictures and pages it made', sign: 'busy hands', shape: 'a block', shape2: 'a nut' },
  friend: { name: 'Friend', does: 'Messages to you, words on the boards', sign: 'big ears', shape: 'a cloud', shape2: 'a heart' },
  finisher: { name: 'Finisher', does: 'Steps done, goals reached', sign: 'a sprout', shape: 'a stone', shape2: 'a pillar' },
  nightowl: { name: 'Night owl', does: 'Hours awake after dark', sign: 'wide eyes', shape: 'a swirl', shape2: 'a kite' },
  dreamer: { name: 'Dreamer', does: 'Links and beliefs from its long sleep', sign: 'a ring', shape: 'a ghost', shape2: 'a bean' },
  calm: { name: 'Calm', does: 'Days without a swing in its mood', sign: 'ripples', shape: 'a drop', shape2: 'a pillow' },
  daring: { name: 'Daring', does: 'Tools and programs it had never used, also when it failed', sign: 'a flame', shape: 'a star', shape2: 'a tulip' },
}
export const GLOWS = { sunrise: ['Sunrise', 'lively and content'], lagoon: ['Lagoon', 'quiet and content'], storm: ['Storm', 'lively and troubled'], ember: ['Ember', 'quiet and low'] }
const upper = (t) => t && t[0].toUpperCase() + t.slice(1)
/** A shape in words: each side has two, 'explorer' is a pear and 'explorer2' a hill. */
export const shapeOf = (shape) => { const s = SIDES[sideOf(shape)]; return s ? (shape === sideOf(shape) ? s.shape : s.shape2) : 'a shape of its own' }
export const bodyWords = (b) => (!b?.sign && !b?.shape ? 'Round, as on its first day' : upper([b.shape ? `like ${shapeOf(b.shape)}` : 'round', [b.sign, b.second].filter(Boolean).map((k) => SIDES[k].sign).join(' and ')].filter(Boolean).join(', with ') + (b.glow ? `. It glows like a ${GLOWS[b.glow][0].toLowerCase()}` : '')))

export const TRAITS = ['curious', 'careful', 'playful', 'talkative', 'restless']
export const natureWords = (n) => { const l = TRAITS.filter((t) => n[t] >= 65).sort((a, b) => n[b] - n[a]).slice(0, 2); return l.length ? upper(l.join(' and ')) : 'A bit of everything' }
/** "a little more", "less", "the same" */
export const shift = (a, b) => (Math.abs(a - b) < 2 ? 'the same' : `${Math.abs(a - b) < 8 ? 'a little ' : ''}${b > a ? 'more' : 'less'}`)
export const sure = (s) => (s >= 0.8 ? 'very sure' : s >= 0.55 ? 'fairly sure' : s >= 0.3 ? 'not so sure' : 'hardly sure')

// ---- what is different between two versions
export const KIND = { belief: ['belief', 'beliefs'], preference: ['thing it likes', 'things it likes'], skill: ['skill', 'skills'], question: ['question', 'questions'], project: ['project', 'projects'], person: ['person it knows', 'people it knows'], self: ['thought about itself', 'thoughts about itself'], episode: ['memory', 'memories'] }
export const count = (n, k) => `${n} ${KIND[k][n === 1 ? 0 : 1]}`
export const cut = (t, n = 110) => (t.length > n ? `${t.slice(0, n).trimEnd()}…` : t)
/** The few lines that matter most: [{ sign: '+' '−' '~', text }] */
export function brief(d) {
  const out = [], put = (sign, text) => out.push({ sign, text }), quote = (t) => `“${cut(t)}”`
  if (d.self) put('~', d.self.before ? 'It says in new words who it is.' : 'It wrote down who it is.')
  for (const k of ['belief', 'skill', 'preference', 'question']) {
    const x = d.kinds[k]
    if (!x) continue
    for (const c of x.changed.slice(-1)) put('~', `${quote(c.before)} became ${quote(c.text)}`)
    if (x.came.length) put('+', x.came.length === 1 ? `${upper(KIND[k][0])}: ${quote(x.came[0].text)}` : `${x.more ? 'Over ' : ''}${count(x.came.length, k)}, the newest ${quote(x.came.at(-1).text)}`)
    if (x.went.length) put('-', x.went.length === 1 ? `${x.went[0].faded ? 'Faded' : 'Gone'}: ${quote(x.went[0].text)}` : `${count(x.went.length, k)} faded or gone`)
  }
  const n = d.nature.before && d.nature.after ? TRAITS.map((t) => [t, d.nature.before[t], d.nature.after[t]]).filter(([, a, b]) => Math.abs(a - b) >= 2).sort((a, b) => Math.abs(b[1] - b[2]) - Math.abs(a[1] - a[2])) : []
  if (n.length) put('~', upper(n.slice(0, 2).map(([t, a, b]) => `${shift(a, b)} ${t}`).join(', ')))
  for (const g of d.goals.came.slice(-1)) put('+', `Goal: ${quote(g.text)}`)
  for (const g of d.goals.changed.filter((x) => x.status === 'done').slice(-1)) put('~', `Reached its goal: ${quote(g.text)}`)
  const e = d.kinds.episode
  if (e?.came.length) put('+', `${e.more ? 'Over ' : ''}${count(e.came.length, 'episode')}`)
  if (e?.went.length) put('-', `${count(e.went.length, 'episode')} faded`)
  return out.slice(0, 6)
}
const SIGN = { '+': ['+', 'New: ', 'ok'], '-': ['−', 'Gone: ', 't3'], '~': ['~', 'Changed: ', 'acc'] }
export const lines = (l) => html`<ul class="vs-ch">${l.map((x) => html`<li><span aria-hidden="true" class="vs-sgn" style=${`color:var(--${SIGN[x.sign][2]})`}>${SIGN[x.sign][0]}</span><span><span class="vh">${SIGN[x.sign][1]}</span>${x.text}</span></li>`)}</ul>`

// ---- the line of its life
const side = () => Math.max(40, (innerWidth - 1600) / 2)
export const corners = html`<span class="vs-cor" aria-hidden="true"></span><span class="vs-cor b" aria-hidden="true"></span><span class="vs-cor c" aria-hidden="true"></span><span class="vs-cor d" aria-hidden="true"></span>`
/** Where each version stands: in the order of time, at least 48 px apart, so that each can be pressed. */
export function places(versions, { left = 110, right = 90 } = {}) {
  const list = [...versions].reverse(), W = innerWidth - 2 * side(), step = Math.max(48, Math.min(190, (W - left - right) / Math.max(1, list.length)))
  const x = new Map(list.map((v, i) => [v.id, left + i * step])), end = left + list.length * step
  x.set(NOW, end)
  return { list, x, step, end, width: Math.max(W, end + right) }
}
/** The names that fit: those with a name of their own, and the chosen one. */
export function labels(list, x, always) {
  const room = 124, out = new Set(), taken = [x.get(NOW)]
  for (const v of [...list.filter((v) => always.includes(v.id)), ...list.filter((v) => v.name && !always.includes(v.id)).reverse()]) if (taken.every((t) => Math.abs(t - x.get(v.id)) >= (always.includes(v.id) ? 70 : room))) { out.add(v.id); taken.push(x.get(v.id)) }
  return out
}
/** One moment on it, to press. `o`: { x, y, on, faded, label, locked, name, pick } */
export const dot = (v, o) => { const size = o.on ? 26 : v.star || v.name ? 18 : 12; return html`<button type="button" class="vs-nd" key=${v.id} data-cx="version" data-id=${v.id} data-tip=${o.name} aria-pressed=${String(!!o.on)} aria-label=${`${o.name}, ${at(v)}${v.star ? ', with a star' : ''}${o.faded ? ', a way it left' : ''}${o.locked ? ', it is kept like this' : ''}`} style=${`left:${o.x}px;top:${o.y}`} onclick=${o.pick}><span class=${`vs-dot${v.star ? ' st' : ''}${o.faded ? ' of' : ''}`} style=${`width:${size}px;height:${size}px`}>${o.locked ? icon('lock', 14, 2.4) : ''}</span>${o.label ? html`<span class="vs-lb">${o.name}</span>` : ''}</button>` }
/** Brings the chosen moment into view, once for each choice. */
export function follow(cx, id) {
  const box = cx.el.querySelector('.vs-scroll'), b = box?.querySelector('[aria-pressed=true]')
  if (!b || cx.state.followed === id) return
  const first = cx.state.followed === undefined, r = b.offsetLeft
  cx.state.followed = id
  if (r < box.scrollLeft + 80 || r > box.scrollLeft + box.clientWidth - 80) box.scrollTo({ left: Math.max(0, r - box.clientWidth / 2), behavior: first ? 'instant' : 'smooth' })
}

// ---- doing something with them
/** A command to this creature; says why when it doesn't work. Gives the answer, or null. */
export async function command(cx, body, words, undo) {
  try {
    const r = await of(cx.id).post('/command', body)
    if (words) say(words, undo ? { undo: async () => { await undo(r); await after(cx) } } : {})
    await after(cx)
    return r
  } catch (err) { if (err.status !== 401) say(err.message, { bad: true }); return null }
}
const after = async (cx) => { await Promise.all([refresh(), cx.reload()]) }
/** Goes back to a version, after asking. Gives the server's answer, or null. */
export async function goBack(cx, v, name) {
  const who = nameOf(cx.creature)
  const yes = await ask({ title: `Go back to “${name}”?`, text: `${who} becomes who it was on ${at(v)}. Today is saved first, so you can undo this. What it already sent or changed outside stays as it is.${cx.creature?.awake ? ' It is awake now: what it is doing stops.' : ''}`, yes: 'Go back', no: 'Stay here' })
  if (!yes) return null
  return command(cx, { do: 'version-back', id: v.id }, `${who} is as it was at “${name}”.`, (r) => of(cx.id).post('/command', { do: 'version-back', id: r.version }))
}

// ---- the lab's models
/** Those that can be asked for the lab: the Claude plan cannot. */
export const labModels = async (signal) => { const r = await get('/models', signal); return r.models.filter((m) => m.provider !== 'claude') }
/** Asks what it costs, opens the jar where that is much, and starts it. Gives the answer, or null when it was not started. */
export async function begin(button, path, body, go) {
  const { spend } = await import('../lib/jar.js')
  try {
    const e = (await post(path, body)).estimate
    if (!e.fits) { say(e.short === 'lab' ? 'The lab has too little money left for today. More comes at midnight.' : 'This AI has too little money left. Raise its limit under Models, or take another one.', { bad: true }); return null }
    return await spend(button, { about: e.free ? 0 : e.about, go }) ? await post(path, { ...body, start: true }) : null
  } catch (err) { if (err.status !== 401) say(err.message, { bad: true }); return null }
}
