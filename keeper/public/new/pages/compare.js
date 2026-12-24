// Two versions beside each other: what came, what went, and what it holds in other words now.
//   #/c/2/compare                 the last one that matters, and now
//   #/c/2/compare/<from>/<to>     two of them; to: a version or "now"
import { of } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { nameOf } from '../lib/house.js'
import { empty } from '../lib/parts.js'
import { icon, isPhone, pick } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { at, count, dot, follow, goBack, head, headOf, isHere, labels, nameIt, nature, NOW, over, places, quiet, sure, wayOf } from './versions-parts.js'

const GROUPS = [['belief', 'Beliefs'], ['skill', 'Skills'], ['preference', 'What it likes'], ['question', 'Questions'], ['project', 'Projects'], ['person', 'People']], FIRST = 12
const GOAL = { active: 'Working on it', done: 'Reached', dropped: 'Let go', paused: 'Set aside' }
/** The two that the address names, or the last one that somebody marked and now. */
function sides(cx, versions) {
  const has = (id) => id === NOW || versions.some((v) => v.id === id), [a, b] = cx.sub
  const usual = versions.find((v) => v.star || v.name) ?? versions[Math.min(versions.length - 1, 6)]
  return { from: a && has(a) ? a : usual?.id, to: b && has(b) ? b : NOW, lost: !!(a && !has(a)) || !!(b && !has(b)) }
}
const show = (cx, from, to) => location.replace(cx.href('compare', { sub: [from, to] }))
const named = (d, id) => (id === NOW ? 'Now' : nameIt(d.versions.find((v) => v.id === id), d.versions))

/** What changed: [{ group, a, b, no: which side has nothing }] */
function rows(x) {
  const out = [], put = (group, a, b, no) => out.push({ group, a, b, no })
  if (x.self) put('Who it is', x.self.before ?? 'Not written yet', x.self.after ?? 'Not written', x.self.before ? null : 'a')
  const v = [x.voice.before, x.voice.after].map((l) => (Array.isArray(l) ? l.join(' ') : ''))
  if (v[0] !== v[1]) put('How it speaks', v[0] || 'Not written down', v[1] || 'Not written down', v[0] ? (v[1] ? null : 'b') : 'a')
  for (const [k, group] of GROUPS) {
    const d = x.kinds[k]
    if (!d) continue
    for (const c of d.changed) put(group, c.before, c.text)
    for (const c of [...d.came].reverse()) put(group, 'Not there yet', c.text, 'a')
    for (const c of d.went) put(group, c.text, c.faded ? 'Faded' : 'Gone', 'b')
    for (const c of d.moved) { const [a, b] = [sure(c.before), sure(c.after)]; if (a !== b) put(group, `${c.text} It was ${a}.`, `It is ${b}.`) }
  }
  for (const g of x.goals.came) put('Goals', 'Not there yet', g.text, 'a')
  for (const g of x.goals.changed) put('Goals', g.text, GOAL[g.status] ?? 'Changed')
  for (const g of x.goals.went) put('Goals', g.text, 'Gone', 'b')
  const e = x.kinds.episode
  if (e && (e.came.length || e.went.length)) put('Memories', count(e.from, 'episode'), `${count(e.to, 'episode')}${e.went.length ? `, ${e.went.length} faded or gone` : ''}`)
  return out
}

/** The same line as on the first page, only lower. A press takes the moment that is nearer to it. */
function strip(cx) {
  const d = cx.data, p = places(d.versions), way = wayOf(d.versions, d.head), x0 = p.x.get(d.from), x1 = p.x.get(d.to), on = p.list.filter((v) => way.has(v.id)), show2 = labels(on, p.x, [d.from, d.to]), l = p.list.filter((v) => way.has(v.id) || v.id === d.from || v.id === d.to)
  const place = (id) => (id === NOW ? Infinity : d.versions.length - d.versions.findIndex((v) => v.id === id))
  const take = (id) => { const [n, a, b] = [id, d.from, d.to].map(place); if (n === a || n === b) return; show(cx, ...(Math.abs(n - a) <= Math.abs(n - b) || n < a ? [id, d.to] : [d.from, id])) }
  return html`<div class="vs-stage cm"><div class="vs-dots" aria-hidden="true"></div><div class="vs-scroll" role="group" aria-label="The line of its life"><div class="vs-in" style=${`width:${p.width}px`}><span class="cm-ln" aria-hidden="true" style=${`left:110px;width:${p.end - 110}px`}></span><span class="cm-on" aria-hidden="true" style=${`left:${Math.min(x0, x1)}px;width:${Math.abs(x1 - x0)}px`}></span>${l.map((v) => dot(v, { x: p.x.get(v.id), y: '46%', on: v.id === d.from || v.id === d.to, faded: !way.has(v.id), label: show2.has(v.id) || v.id === d.from || v.id === d.to, name: nameIt(v, d.versions), pick: () => take(v.id) }))}<button type="button" class="vs-nd now" key="now" aria-pressed=${String(d.to === NOW || d.from === NOW)} aria-label=${`${nameOf(cx.creature)}, now`} style=${`left:${p.end}px;top:46%`} onclick=${() => show(cx, d.from, NOW)}><span class="vs-me">${creature(cx.creature, 50)}</span><span class="vs-lb">Now</span></button></div></div></div>`
}
const choose = (cx) => {
  const d = cx.data, all = [{ value: NOW, label: 'Now' }, ...d.versions.map((v) => ({ value: v.id, label: v.name ? `${v.name}, ${at(v)}` : `${nameIt(v, d.versions)}` }))]
  const list = (not) => all.map((o) => ({ ...o, disabled: o.value === not }))
  return html`<div class="cm-pk">${pick({ value: d.from, label: 'Before', options: list(d.to), onchange: (v) => show(cx, v, d.to) })}<span class="cm-ar" aria-hidden="true">${icon('M3 10h13M11 5l5 5-5 5', 18)}</span>${pick({ value: d.to, label: 'After', options: list(d.from), onchange: (v) => show(cx, d.from, v) })}</div>`
}
const side = (cx, id) => (id === NOW ? String(cx.id) : `${cx.id}@${id}`)

export default {
  css: true,
  async load(cx) {
    if (cx.creature && !cx.creature.alive) return {}
    const c = of(cx.id), v = await c.get('/versions', cx.signal), s = sides(cx, v.versions)
    const x = s.from && s.from !== s.to ? await quiet(c.get(`/versions/compare?from=${s.from}&to=${s.to}`, cx.signal)) : null
    return { ...v, ...s, head: headOf(v), x: x?.brain === 'ok' ? x : null }
  },
  turn(cx) { cx.state.all = false; void cx.reload() },
  drawn(cx) { if (cx.data?.from) follow(cx, `${cx.data.from} ${cx.data.to}`) },
  view(cx) {
    const d = cx.data, me = cx.creature
    if (!me) return ''
    if (!me.alive) return over(cx)
    const top = head(cx, 'What is different, and what stayed.')
    if (!d.versions.length) return html`${top}${empty('Nothing to compare yet', 'Every night makes a version by itself. From the first one on you can see here what changed.', html`<a class="btn" href=${cx.href('versions')}>Its versions</a>`)}`
    const all = d.x ? rows(d.x) : [], l = cx.state.all ? all : all.slice(0, FIRST), a = named(d, d.from), b = named(d, d.to), v = d.versions.find((y) => y.id === d.from), n = d.x?.nature
    return html`${top}<div class="mainx vs-main cm-main">${d.lost ? html`<p class="vs-lock">${icon('ask', 18)}<span>One of them is not there any more.</span></p>` : ''}${isPhone() ? '' : strip(cx)}${choose(cx)}${d.x ? html`<div class="cm-two"><section><h2 class="h2">What changed</h2>${all.length ? html`<ul>${l.map((r) => html`<li class="cm-r"><span class="sm">${r.group}</span><span class=${`sf${r.no === 'a' ? ' no' : ''}`}><span class="vh">${a}: </span>${r.a}</span><span class="cm-ar" aria-hidden="true">${icon('M3 10h13M11 5l5 5-5 5', 18)}</span><span class=${`sf${r.no === 'b' ? ' no' : ''}`}><span class="vh">${b}: </span>${r.b}</span></li>`)}</ul>${all.length > FIRST ? html`<button type="button" class="tx" onclick=${() => cx.set({ all: !cx.state.all })}>${cx.state.all ? 'Show fewer' : `Show all ${all.length}`}</button>` : ''}` : html`<p class="vs-no">Nothing. They think the same.</p>`}
<div class="tg cm-do">${isHere(cx.id) ? html`<a class="btn pri" href=${cx.href('mix', { sub: ['new', side(cx, d.from), side(cx, d.to)] })}>${d.to === NOW ? 'Mix now and then' : 'Mix the two'}</a>` : ''}${v ? html`<button type="button" class="btn cm-bk" ?disabled=${!!d.locked} onclick=${async () => { if (await goBack(cx, v, a)) cx.go('versions') }}><span class="el">Go back to “${a}”</span></button>` : ''}<p class="sm">${d.locked ? 'It is locked: unlock it on its line before it can go back.' : isHere(cx.id) ? `Mixing makes someone new from both. ${nameOf(me)} stays as it is.` : ''}</p></div></section>
<section><h2 class="h2">Its nature</h2>${n.after ? nature(n.after, n.before, a, b) : html`<p class="vs-no">It was not written down in ${n.before ? `“${b}”` : 'either of them'}.</p>`}${n.after && !n.before ? html`<p class="sm">It was not written down in “${a}”.</p>` : ''}</section></div>` : html`<p class="vs-no" role="alert">These two can’t be read right now. <button type="button" class="tx" onclick=${() => cx.reload()}>Try again</button></p>`}</div>`
  },
}
