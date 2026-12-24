// The family tree: who came out of whom, and what each one got from whom. #/family/<creature>-<life> has somebody chosen.
import { get, of } from '../lib/api.js'
import { loadChat, roomWith, send } from '../lib/chat.js'
import { colourOf, GONE } from '../lib/creature.js'
import { house } from '../lib/house.js'
import { empty } from '../lib/parts.js'
import { date, DAY } from '../lib/time.js'
import { ask, icon, isPhone, say, still } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { called, face, heading, inWords, noteTold, noteWaiting, nowOf } from './family-parts.js'
import { glass, labPage } from './lab-parts.js'
import { cap, count, GENES, list } from './mix-parts.js'

const quiet = (p) => p.catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
const ROW = 212, WIDE = 118, ROWM = 152, WIDEM = 84

/** Who stands where: a row for each generation, children under the middle of their parents. Those without any relative stand apart. */
function tree(people) {
  const by = new Map(people.map((p) => [p.id, p])), kin = people.filter((p) => p.children.length || p.parents.some((x) => by.has(x.id))), rows = []
  // counted here and not taken from `generation`: a parent that came in a file stands in no row
  const depth = new Map(), down = (p) => { if (!depth.has(p.id)) { depth.set(p.id, 0); depth.set(p.id, Math.max(-1, ...p.parents.map((x) => (by.has(x.id) ? down(by.get(x.id)) : -1))) + 1) } return depth.get(p.id) }
  for (const p of kin) (rows[down(p)] ??= []).push(p)
  const at = new Map()
  rows.forEach((row, y) => {
    if (y) { const mid = (p) => { const l = p.parents.map((x) => at.get(x.id)?.x).filter(Number.isFinite); return l.reduce((a, b) => a + b, 0) / l.length }; row.sort((a, b) => mid(a) - mid(b)) }
    row.forEach((p, i) => at.set(p.id, { p, x: ((i + 0.5) / row.length) * 100, y }))
  })
  return { at, rows, alone: people.filter((p) => !at.has(p.id)), most: Math.max(0, ...rows.map((r) => r.length)) }
}
const hue = (p) => { const c = nowOf(p); return c ? colourOf(c) : GONE }
function choose(cx, id) {
  if (cx.sub[0] !== id) cx.go('family', { sub: id })
  // on a phone what is told about it stands further down
  if (isPhone()) setTimeout(() => cx.el.querySelector('.fm-who')?.scrollIntoView({ block: 'start', behavior: still() ? 'auto' : 'smooth' }), 60)
}
function drawTree(cx, t, me) {
  const m = isPhone(), h = m ? ROWM : ROW, size = m ? 56 : 84, height = t.rows.length * h + 8, half = m ? 46 : 64
  const lines = [...t.at.values()].flatMap(({ p, x, y }) => p.parents.filter((q) => t.at.has(q.id)).map((q) => { const o = t.at.get(q.id), y1 = o.y * h + h / 2 + half + (o.p.died ? 10 : 0), y2 = y * h + h / 2 - half + 4, near = p === me || o.p === me; return html`<path class=${near ? 'near' : ''} d=${`M${o.x} ${y1}C${o.x} ${(y1 + y2) / 2} ${x} ${(y1 + y2) / 2} ${x} ${y2}`} stroke=${hue(o.p)}></path>` }))
  return glass(html`<div class="fm-tree"><div style=${`height:${height}px;min-width:${t.most * (m ? WIDEM : WIDE)}px`}><svg aria-hidden="true" viewBox=${`0 0 100 ${height}`} preserveAspectRatio="none">${lines}</svg>${[...t.at.values()].map(({ p, x, y }) => html`<button type="button" key=${p.id} class="fm-one" aria-pressed=${String(p === me)} style=${`left:${x}%;top:${y * h + h / 2 + 4}px`} onclick=${() => choose(cx, p.id)}>${face(p, size)}<b>${called(p)}</b>${p.died ? html`<span class="sm">ended</span>` : ''}</button>`)}</div></div>`, { label: 'Family tree, the oldest at the top' })
}

// ---- the one that is chosen
const genesOf = (l) => list(l.map((g) => GENES[g].name.toLowerCase()))
/** What is told to somebody who asks where it comes from: only what this page knows. */
function words(p, people) {
  const by = new Map(people.map((x) => [x.id, x])), from = p.parents.map((x) => x.name ?? (by.has(x.id) ? called(by.get(x.id)) : 'somebody')), kids = p.children.map((id) => by.get(id)).filter(Boolean).map(called)
  return [from.length ? `You come from ${list(from)}.` : '', kids.length ? `${list(kids)} came out of you.` : '', 'They can tell you more, if you ask them.'].filter(Boolean).join(' ')
}
async function tell(cx, p, people) {
  const text = words(p, people), name = called(p)
  // the names of the others are in the question, so they are not asked about once more
  if (!(await ask({ title: `Tell ${name} about its family?`, text: `It gets this from you: “${text}”`, yes: 'Tell it', no: 'Not now' }))) return
  await loadChat()
  const room = roomWith(p.creature), ok = room ? await send(room.id, { text, namesOk: true }) : await of(p.creature).post('/command', { do: 'message', text }).catch((err) => { if (err.status !== 401) say(err.message, { bad: true }); return null })
  if (!ok) return
  say(`${name} reads it when it is awake.`)
  await quiet(noteTold(p.creature))
  await cx.reload()
}
function person(cx, p, people) {
  if (!p) return ''
  const c = nowOf(p), by = new Map(people.map((x) => [x.id, x])), name = called(p), kids = p.children.map((id) => by.get(id)).filter(Boolean), life = cx.data.lives?.[p.id], later = kids.filter((k) => k.born > (p.told ?? Infinity))
  const quote = p.died ? life?.lastWords : c?.lastTitle, gave = p.parents.map((x) => ({ ...x, n: x.gave?.length ?? 0, called: x.name ?? (by.has(x.id) ? called(by.get(x.id)) : 'Unnamed'), hue: by.has(x.id) ? hue(by.get(x.id)) : GONE })), all = gave.reduce((n, x) => n + x.n, 0)
  const link = (id, text) => (by.has(id) ? html`<a href=${cx.href('family', { sub: id })}>${text}</a>` : text)
  const days = p.died ? Math.max(1, Math.round((p.died - p.born) / DAY)) : c?.day
  return html`<section class="fm-who" aria-live="polite"><p class="sm">${p.died ? `Lived for ${count(days, 'day')}, until ${date(p.died)}` : c ? `${c.awake ? 'Awake' : 'Living'}, day ${days ?? 1}` : 'Not awake yet'}</p><h2>${name}</h2>${quote ? html`<p class="sf fm-say">“${quote}”</p>` : ''}
<h3 class="lab">Where it comes from</h3>${gave.length ? html`${gave.length > 1 && all ? html`<div class="fm-bar" role="img" aria-label=${gave.map((x) => `${x.called} gave ${x.n}`).join(', ')}>${gave.map((x) => html`<span style=${`flex:${x.n || 0.01};background:${x.hue}`}></span>`)}</div>` : ''}<ul>${gave.map((x) => html`<li><i style=${`background:${x.hue}`} aria-hidden="true"></i><span><b>${link(x.id, x.called)}</b>${x.version ? ', as it was earlier' : ''}<br><span class="fm-gene">${x.n ? cap(genesOf(x.gave)) : 'Nothing was taken in the end'}</span></span></li>`)}</ul>` : html`<p>Nobody came before it. All it is, it became by itself.</p>`}
${p.mixed.length ? html`<h3 class="lab">Mixed in later</h3><ul>${p.mixed.map((x) => html`<li><span>${date(x.at)}: something of ${list(x.with.map((w) => (by.has(w.id) ? called(by.get(w.id)) : w.name ?? 'somebody')))}</span></li>`)}</ul>` : ''}
<h3 class="lab">Children</h3><p>${kids.length ? kids.map((k, i) => html`${i ? ', ' : ''}${link(k.id, called(k))}`) : 'None yet.'}</p>
${c && (gave.length || kids.length) ? html`<h3 class="lab">Does it know?</h3><p>${p.told ? `You told it on ${date(p.told)}.${later.length ? ` ${list(later.map(called))} came after that.` : ''}` : 'Only if you told it.'} <button type="button" class="tx fm-tell" onclick=${() => void tell(cx, p, people)}>${p.told ? 'Tell it again' : 'Tell it'}</button></p>` : ''}
<div class="fm-do">${c || p.died ? html`<a class="btn pri" href=${cx.href('mix', { sub: ['new', p.died ? `${p.creature}@life-${p.life}` : p.creature] })}>${icon('mix', 19)}Grow someone new from it</a>` : ''}${p.died ? html`<a class="btn" href=${cx.href('lives', { sub: [p.creature, p.life] })}>Look back at its life</a>` : c ? html`<a class="btn" href=${cx.href('versions', { c: p.creature })}>Its versions</a>` : html`<a class="btn" href=${cx.href('newborn', { sub: ['born', p.creature] })}>See how far it is</a>`}${gave.length && c ? html`<a class="tx" href=${cx.href('tests')}>See if it does better than ${gave.length > 1 ? 'they do' : gave[0].called}</a>` : ''}</div></section>`
}
/** What it said last is only in the list of its lives. */
async function lastWords(cx) {
  const p = chosenOf(cx)
  if (!p?.died || cx.data.lives?.[p.id]) return
  const l = (await quiet(of(p.creature).get('/lives', cx.signal)))?.lives.find((x) => x.lifeId === p.life)
  if (l) { (cx.data.lives ??= {})[p.id] = l; cx.draw() }
}
function chosenOf(cx) {
  const l = cx.data.people, named = l.find((p) => p.id === cx.sub[0])
  // whoever has the most to tell: the youngest with parents
  return named ?? [...l].reverse().find((p) => p.parents.length && !p.died) ?? l.find((p) => p.children.length) ?? l.find((p) => !p.died) ?? l[0]
}

export default {
  css: true, every: 30_000,
  async load(cx) { const lives = cx.data?.lives; await noteWaiting(); cx.data = { people: (await get('/family', cx.signal)).people, lives }; void lastWords(cx); return cx.data },
  turn(cx) { if (cx.data?.people) void lastWords(cx) },
  view(cx) {
    const people = cx.data?.people ?? []
    if (!people.length) return labPage(cx, 'family', empty('No family yet', 'Here you see who came out of whom, as soon as somebody lives here.', html`<a class="btn pri" href=${cx.href('birth')}>Wake the first one</a>`))
    const t = tree(people), me = chosenOf(cx), born = people.filter((p) => p.parents.length).length
    const line = `${cap(inWords(people.length))} ${people.length === 1 ? 'life' : 'lives'}. ${born ? `${cap(inWords(born))} of them began with somebody before ${born === 1 ? 'it' : 'them'}.` : 'Nobody has a child yet.'}`
    return labPage(cx, 'family', html`${heading(cx, 'tree', line)}${t.rows.length ? drawTree(cx, t, me) : html`<div class="fm-non"><p>Mix two of them, or let one have a child alone, and the tree begins here.</p></div>`}
<div class="tg"><a class="btn pri" href=${cx.href('mix')}>${icon('mix', 19)}Mix two</a><a class="btn" href=${cx.href('birth')}>Start from nothing</a></div>
${t.alone.length ? html`<section><h3 class="lab">${t.rows.length ? 'On their own so far' : 'Who lives and lived here'}</h3><div class="fm-solo">${t.alone.map((p) => html`<button type="button" key=${p.id} aria-pressed=${String(p === me)} onclick=${() => choose(cx, p.id)}>${face(p, 36)}<span><b>${called(p)}</b>${p.died ? html`<span class="sm">ended</span>` : ''}</span></button>`)}</div></section>` : ''}
<p class="sm">They can’t see this page. Nobody knows about the others unless you say so.</p>`, person(cx, me, people))
  },
}
