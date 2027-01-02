// Mixing two: every question about the child is answered already; whoever likes changes an answer. The mix itself is kept by
// the server, so its address can be opened again: #/mix/<id>/<a>/<b>. A new one: #/mix, #/mix/2 or #/mix/new/2/3.
import { del, get, of, post, put } from '../lib/api.js'
import { creature, GONE } from '../lib/creature.js'
import { copyHere, isFar } from '../lib/from-afar.js'
import { byId, house, living, nameOf } from '../lib/house.js'
import { askable, spend } from '../lib/jar.js'
import { band, empty } from '../lib/parts.js'
import { clock, date } from '../lib/time.js'
import { dialog, icon, isPhone, pick, say, still } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { LAST, cap, childColours, childPattern, count, GENES, giftOf, givers, list, natureOf, sideFor, sideOf, thingOf, topicOf } from './mix-parts.js'

const quiet = (p) => p.catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
const isDraft = (s) => /^[0-9a-f]{16}$/.test(s ?? '')
const NOBODY = 'nobody'

// ---- the mix, and who is in it
/** `first`: what has to be done to it before it is the one on the page. When that fails, the page keeps the one it had. */
async function begin(cx, sides, first = (m) => m) {
  const [a, b] = sides, made = (await post('/mix', { a: sideOf(a), ...(b ? { b: sideOf(b) } : {}) })).mix
  let mix
  try { mix = await first(made) } catch (err) { void quiet(del(`/mix/${made.id}`)).catch(() => {}); throw err }
  cx.state.id = mix.id; cx.state.sides = sides
  // the address leads to this mix, also after the page was loaded again; whoever left meanwhile stays where they are
  if (!cx.signal.aborted && /^#\/mix(\/|$)/.test(location.hash)) history.replaceState(null, '', cx.href('mix', { sub: [mix.id, ...sides] }))
  return mix
}
/** What somebody answered in `m`, for `n`, a new mix of the same two: the home keeps a mix only until it restarts. Single things are
 *  found by what they say, as one of the two may have lived on meanwhile. */
function answersFor(m, n) {
  const there = (l, had, keys) => keys.map((k) => { const t = had.find((x) => x.key === k); return l.find((x) => x.key === k && x.text === t?.text) ?? l.find((x) => x.text === t?.text) }).filter(Boolean).map((x) => x.key)
  const genes = Object.fromEntries(m.questions.filter((q) => !q.usual).map((q) => { const now = n.questions.find((x) => x.gene === q.gene); return [q.gene, typeof q.answer === 'string' ? q.answer : { a: there(now.a, q.a, q.answer.a), b: there(now.b, q.b, q.answer.b) }] }))
  // words that an AI found for both are not in the new one
  const clashes = Object.fromEntries(m.clashes.filter((c) => !c.usual && c.answer !== 'new').map((c) => [n.clashes.find((x) => x.texts.a === c.texts.a && x.texts.b === c.texts.b)?.id, c.answer]).filter(([id]) => id))
  return { genes, clashes }
}
async function open(cx) {
  const s = cx.state, sub = cx.sub
  if (s.id || isDraft(sub[0])) {
    const id = s.id ?? sub[0], sides = s.id ? s.sides : sub.slice(1, 3)
    try { const { mix } = await get(`/mix/${id}`, cx.signal); s.id = id; s.sides = sides.length ? sides : [mix.a, mix.b].filter(Boolean).map((x) => (x.parent.creature === null ? 'genome@' : x.parent.version ? `${x.parent.creature}@${x.parent.version}` : sideFor(x.parent.creature))); return mix } catch (err) {
      if (err.status !== 404 || !sides.length) throw err
      const had = LAST.id === id ? LAST.mix : null
      const mix = await begin(cx, sides, async (n) => { const l = had && answersFor(had, n); return l && Object.keys({ ...l.genes, ...l.clashes }).length ? (await put(`/mix/${n.id}`, l)).mix : n })
      say(had ? 'Your home had forgotten this mix, so it was begun again with your answers.' : 'That mix was not kept any more, and what was answered in it is gone. This is a new one of the same two.')
      return mix
    }
  }
  const named = await Promise.all((sub[0] === 'new' ? sub.slice(1) : sub).slice(0, 2).map(async (x) => (x.includes('@') ? x : isFar(x) ? `genome@${(await copyHere(x)).id}` : sideFor(x))))
  const unborn = named.map((x) => byId(x.split('@')[0])).find((c) => c?.alive && c.state === 'waking')
  if (unborn) say(`${nameOf(unborn)} has not been awake yet. It can be mixed after it wakes for the first time.`)
  else if (named.length) return begin(cx, named)
  const l = living().filter((c) => !c.host && !c.birth && c.state !== 'waking'), first = l.find((c) => String(c.id) === String(house.chosen)) ?? l[0], second = l.find((c) => c !== first)
  return first ? begin(cx, [first, second].filter(Boolean).map((c) => String(c.id))) : null
}
/** What can be asked now. A gene that neither of them has is no question; two sentences that clash come after their gene. */
function questions(m) {
  const out = []
  for (const q of m.questions) {
    if (q.a.length || q.b.length) out.push({ ...q, id: q.gene, name: GENES[q.gene].name, title: GENES[q.gene].ask })
    for (const c of m.clashes) if (c.gene === q.gene && !c.moot) { const t = topicOf(c.texts.a, c.texts.b); out.push({ ...c, clash: true, name: t ? cap(t) : 'Two views', title: c.same ? 'They say nearly the same' : t ? `They disagree about “${t}”` : 'They don’t agree here' }) }
  }
  return out
}
/** Which of the two an answer takes from: a, b, both or none. */
const from = (v) => (typeof v !== 'object' ? v : v.a.length && v.b.length ? 'both' : v.a.length ? 'a' : v.b.length ? 'b' : 'none')

// ---- changing it. One after the other, so that the last answer is what stays
let line = Promise.resolve()
/** `body` can be a function: it gets the mix as it is once everything before it was saved. True when it was saved. */
function change(cx, body) {
  const id = cx.state.id
  return line = line.then(async () => {
    if (typeof body === 'function') { if (cx.state.id !== id) return false; body = body(cx.data.mix) }
    try { const { mix } = await put(`/mix/${id}`, body); if (cx.state.id === id) { cx.data.mix = mix; cx.draw() } return true } catch (err) {
      if (err.status === 401) return false
      if (err.status !== 404) { say(err.message, { bad: true }); return false }
      // this answer goes along with the others into the mix that is begun again
      const m = cx.state.id === id && LAST.id === id ? LAST.mix : null, take_ = (l, by, said = {}) => { for (const x of l) if (Object.hasOwn(said, x[by])) Object.assign(x, said[x[by]] === null ? { usual: true } : { answer: said[x[by]], usual: false }) }
      if (m) { take_(m.questions, 'gene', body.genes); take_(m.clashes, 'id', body.clashes); await cx.reload() }
      return false
    }
  })
}
const go = (cx, at) => { clearTimeout(cx.state.t); cx.set({ at, one: null }) }
function answer(cx, q, v) {
  clearTimeout(cx.state.t)
  const { id, at } = cx.state, pressed = performance.now(), saved = change(cx, q.clash ? { clashes: { [q.id]: v } } : { genes: { [q.id]: v } })
  cx.set({ one: null })
  // the next one comes by itself once this one is saved, unless somebody wants things to stand still
  if (!still()) void saved.then((ok) => {
    if (!ok || cx.signal.aborted || cx.state.id !== id || cx.state.at !== at) return
    clearTimeout(cx.state.t)
    cx.state.t = setTimeout(() => cx.set({ at: Math.min(at + 1, questions(cx.data.mix).length) }), Math.max(0, 520 - (performance.now() - pressed)))
  })
}
function single(cx, gene, side, key, on) {
  // worked out from the newest answer, not from the drawn one: two quick ticks both count
  void change(cx, (m) => {
    const q = m.questions.find((x) => x.gene === gene), now = q.answer, has = (s) => (typeof now === 'object' ? now[s] : now === s || now === 'both' ? q[s].map((t) => t.key) : [])
    const next = { a: [...has('a')], b: [...has('b')] }
    next[side] = [...next[side].filter((k) => k !== key), ...(on ? [key] : [])]
    const all = (s) => q[s].length > 0 && next[s].length === q[s].length, no = (s) => !next[s].length
    const whole = no('a') && no('b') ? 'none' : all('a') && all('b') ? 'both' : all('a') && no('b') ? 'a' : no('a') && all('b') ? 'b' : null
    return { genes: { [gene]: whole ?? next } }
  })
}
async function take(cx, sides) {
  const s = cx.state, m = cx.data.mix, old = s.id
  clearTimeout(s.t)
  // what was answered goes along, where the new two can be asked the same
  const kept = (n) => Object.fromEntries(m.questions.filter((q) => !q.usual && typeof q.answer === 'string').filter((q) => { const now = n.questions.find((x) => x.gene === q.gene); return q.answer === 'none' || (q.answer === 'both' ? now.a.length && now.b.length : now[q.answer].length) }).map((q) => [q.gene, q.answer]))
  try {
    const mix = await begin(cx, sides, async (n) => { const genes = kept(n); return Object.keys(genes).length ? (await put(`/mix/${n.id}`, { genes })).mix : n })
    Object.assign(s, { at: 0, one: null, into: 'new' })
    cx.data = { ...cx.data, mix }
    void quiet(del(`/mix/${old}`))
    await moments(cx)
  } catch (err) { if (err.status !== 401) say(err.message, { bad: true }) }
  cx.draw()
}
/** The versions of the two, to go back to an earlier moment of one. */
async function moments(cx) {
  cx.data.versions ??= {}
  await Promise.all(cx.state.sides.filter((x) => /^\d+(@brain|$)/.test(x)).map(async (x) => { const id = sideOf(x).creature; cx.data.versions[id] ??= (await quiet(of(id).get('/versions', cx.signal)))?.versions ?? [] }))
}
function luck(cx) {
  const m = cx.data.mix, any = (l) => l[Math.floor(Math.random() * l.length)], genes = {}, clashes = {}
  // memories stay as they are: what somebody lived is no matter of luck
  for (const q of m.questions) if (q.gene !== 'memories' && (q.a.length || q.b.length)) genes[q.gene] = any([...(q.a.length ? ['a'] : []), ...(q.b.length ? ['b'] : []), ...(q.a.length && q.b.length ? ['both', 'both'] : [])])
  for (const c of m.clashes) clashes[c.id] = any(['a', 'b', 'both'])
  void change(cx, { genes, clashes })
}
async function join(cx, side) {
  const m = cx.data.mix, id = m[side].parent.creature
  cx.set({ busy: true })
  try {
    const r = await post(`/mix/${cx.state.id}/into`, { side })
    say(r.note ?? `${m[side].name} has something of ${m[side === 'a' ? 'b' : 'a'].name} now.`, { undo: () => of(id).post('/command', { do: 'version-back', id: r.kept }) })
    cx.go('versions', { c: id })
  } catch (err) { if (err.status !== 401) say(err.message, { bad: true }); cx.set({ busy: false }) }
}

// ---- an AI that reads both and says where they don't agree
async function help(cx, button) {
  const models = askable((await quiet(get('/models')))?.models ?? [])
  if (!models.length) { if (await dialog({ label: 'No AI for this yet', view: (close) => html`<h2 class="dlh">No AI for this yet</h2><p class="dlt">This needs a model: sign in to Claude with your plan, add one with a key, or use one on your own computer.</p><div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(false)}>Not now</button><button type="button" class="btn pri" onclick=${() => close(true)}>Connect a model</button></div>` })) cx.go('models'); return }
  let model = models[0].id
  if (models.length > 1 && !(await dialog({ label: 'Which one should read them?', safe: false, view: (close, draw) => html`<h2 class="dlh">Which one should read them?</h2>${pick({ value: model, label: 'Model', style: 'width:100%', options: models.map((x) => ({ value: x.id, label: x.name })), onchange: (v) => { model = v; draw() } })}<div class="dlb"><button type="button" class="btn" onclick=${() => close(false)}>Not now</button><button type="button" class="btn pri" onclick=${() => close(true)}>Go on</button></div>` }))) return
  try {
    const { estimate } = await post(`/mix/${cx.state.id}/help`, { model })
    if (!(await spend(button, { about: estimate.free ? 0 : estimate.about, plan: estimate.plan, go: 'Ask it' }))) return
    cx.data.mix = (await post(`/mix/${cx.state.id}/help`, { model, start: true })).mix
    cx.draw(); watch(cx)
  } catch (err) { if (err.status !== 401) say(err.message, { bad: true }) }
}
function watch(cx) {
  clearTimeout(cx.state.w)
  if (cx.data?.mix?.help?.state !== 'running') return
  const id = cx.state.id
  cx.state.w = setTimeout(async () => {
    const r = await get(`/mix/${id}`, cx.signal).catch(() => null)
    if (cx.signal.aborted || cx.state.id !== id) return
    if (r) { cx.data.mix = r.mix; cx.draw() }
    watch(cx)
  }, 1500)
}

// ---- drawing
const isOver = (x) => x?.includes('@life-')
/** The colour of a side is that of the creature; somebody from a file has none here. */
function colours(cx) {
  const [a, b] = cx.state.sides, of1 = (x) => (!x || isOver(x) || x.startsWith('genome@') ? GONE : childColours([sideOf(x)], cx.data.people)[0])
  return { a: of1(a), b: of1(b) }
}
const paint = (v, c) => (v === 'a' ? c.a : v === 'b' ? c.b : v === 'both' ? `linear-gradient(90deg,${c.a} 50%,${c.b} 50%)` : v === 'new' ? 'var(--acc)' : 'transparent')
const dot = (v, c, size, now) => html`<span aria-hidden="true" class=${`mx-dt${v === 'none' ? ' no' : ''}${now ? ' now' : ''}`} style=${`width:${size}px;height:${size}px;background:${paint(v, c)}`}></span>`

function parent(cx, i) {
  const m = cx.data.mix, s = cx.state, side = 'ab'[i], me = m[side], now = s.sides[i], other = s.sides[1 - i], small = isPhone(), c = colours(cx)
  const all = givers(cx.data.people, cx.data.genomes), who = now === undefined ? NOBODY : isOver(now) || now.startsWith('genome@') ? now : now.split('@')[0]
  const options = [...all.filter((o) => o.value !== other?.split('@')[0] || o.alive), ...(i ? [{ value: NOBODY, label: 'Nobody else' }] : [])]
  // a genome that was deleted since, or a creature that this computer doesn't list
  if (me && !options.some((o) => o.value === who)) options.unshift({ value: who, label: me.name })
  const set = (v) => { const next = [...s.sides]; if (v === null) next.length = 1; else next[i] = v; void take(cx, next) }
  // the same one twice makes sense only at two moments
  const free = options.filter((o) => o.value !== other || (o.alive && cx.data.versions?.[o.value]?.length))
  const versions = me && /^\d+$/.test(who) ? cx.data.versions?.[who] ?? [] : null, at = now?.split('@')[1] ?? 'now'
  const name = ['First', 'Second'][i], ended = isOver(now) ? cx.data.people.find((p) => `${p.creature}@life-${p.life}` === now)?.died : null
  return html`<div class=${`mx-mxw ${side}`}>${me ? creature(null, small ? 60 : 66, { colour: c[side], body: me.look, awake: !isOver(now) }) : html`<span class="mx-mxn" aria-hidden="true"></span>`}<div>${pick({ id: `p${side}`, label: `${name} one`, value: who, style: 'width:100%', options: free, onchange: (v) => set(v === NOBODY ? null : v === other ? `${v}@${cx.data.versions[v][0].id}` : v) })}${versions ? pick({ id: `v${side}`, label: `Which moment of the ${name.toLowerCase()}`, value: at, style: 'width:100%', disabled: !versions.length, options: [{ value: 'now', label: 'Now', disabled: other === who }, ...versions.map((v) => ({ value: v.id, label: v.name ? `${v.name}, ${date(v.at)}` : `${date(v.at)}, ${clock(v.at)}`, disabled: other === `${who}@${v.id}` }))], onchange: (v) => set(v === 'now' ? who : `${who}@${v}`) }) : me ? html`<p class="sm">${isOver(now) ? `Its last night${ended ? `, ${date(ended)}` : ''}` : 'From a file'}</p>` : ''}</div></div>`
}
function child(cx, w) {
  const m = cx.data.mix, c = colours(cx), v = from(m.questions.find((q) => q.gene === 'look').answer), [a, b] = cx.state.sides.map((x) => (x ? sideOf(x) : null))
  const kin = v === 'none' ? [] : v === 'a' || !m.b ? [a] : v === 'b' ? [b] : [a, b], [first, second] = childColours(kin, cx.data.people)
  return creature(null, w, { colour: first ?? GONE, mix: second, pattern: childPattern(kin, cx.data.people), body: m.child.look, awake: false })
}
const saysOf = (m, q) => { const v = from(q.answer); return v === 'none' ? (q.clash ? 'neither' : 'its own') : v === 'both' ? 'both' : v === 'new' ? 'in new words' : m[v].name }
function stage(cx, Q) {
  const m = cx.data.mix, c = colours(cx), at = cx.state.at, x = (i) => (Q.length < 2 ? 60 : 38 + (44 * i) / (Q.length - 1))
  const knot = (q, i, small) => html`<button type="button" class=${small ? 'mx-kn' : 'mx-vnd'} aria-current=${i === at ? 'step' : null} aria-label=${`${q.name}: ${saysOf(m, q)}`} onclick=${() => go(cx, i)} style=${small ? null : `left:${x(i)}%`}>${dot(from(q.answer), c, i === at ? (small ? 24 : 30) : q.clash ? (small ? 12 : 16) : small ? 16 : 20, i === at)}${small ? '' : html`<span class=${`mx-vlb${i % 2 ? ' dn' : ''}`}>${q.name}</span>`}</button>`
  if (isPhone()) return html`<section class="mx-stg" aria-label="The two, and who comes out"><div class="mx-pr">${parent(cx, 0)}${parent(cx, 1)}</div><svg aria-hidden="true" viewBox="0 0 100 40" preserveAspectRatio="none"><path d="M24 0C24 24 50 14 50 40" stroke=${c.a}></path>${m.b ? html`<path d="M76 0C76 24 50 14 50 40" stroke=${c.b}></path>` : ''}</svg><div class="mx-ch">${child(cx, 76)}</div><div class="mx-ks">${Q.map((q, i) => knot(q, i, true))}</div></section>`
  return html`<section class="mx-stg" aria-label="The two, and who comes out"><svg aria-hidden="true" viewBox="0 0 100 260" preserveAspectRatio="none"><path d="M22 62C29 62 27 130 34 130" stroke=${c.a}></path>${m.b ? html`<path d="M22 198C29 198 27 130 34 130" stroke=${c.b}></path>` : ''}<path d="M34 130H92" class="ln"></path></svg>${parent(cx, 0)}${parent(cx, 1)}${Q.map((q, i) => knot(q, i, false))}<span class="mx-ch">${child(cx, 104)}</span></section>`
}

function cards(cx, q) {
  const m = cx.data.mix, c = colours(cx), now = q.answer, quote = (t) => ({ text: t, quote: true })
  const one = (v, title, gift) => html`<button type="button" class="mx-cd" aria-pressed=${String(now === v)} onclick=${() => answer(cx, q, v)}><span>${dot(v, c, 18)}<b>${title}</b>${now === v ? icon('check', 20, 2.6) : ''}</span><span class=${gift.quote ? 'sf' : 'lead'}>${gift.quote ? `“${gift.text}”` : gift.text}</span>${gift.more ? html`<span class="sm">${gift.more}</span>` : ''}</button>`
  if (q.clash) return html`<div role="group" aria-label=${q.title} class="mx-cs">${one('a', m.a.name, quote(q.texts.a))}${q.text ? one('new', 'In new words', quote(q.text)) : ''}${one('both', 'It finds out', { text: 'It lives with both, and decides one day' })}${one('b', m.b.name, quote(q.texts.b))}</div>`
  const g = GENES[q.gene]
  // who has nothing of it has nothing to choose
  return html`<div role="group" aria-label=${q.title} class="mx-cs">${q.a.length ? one('a', `Like ${m.a.name}`, giftOf(q.gene, q.a)) : ''}${q.a.length && q.b.length ? one('both', 'Both', { text: g.both }) : ''}${q.b.length ? one('b', `Like ${m.b.name}`, giftOf(q.gene, q.b)) : ''}${q.a.length && q.b.length ? '' : one('none', 'Not this', { text: g.none })}</div>`
}
function singles(cx, q) {
  const m = cx.data.mix, c = colours(cx), on = (s, k) => (typeof q.answer === 'object' ? q.answer[s].includes(k) : q.answer === s || q.answer === 'both')
  const side = (s) => (q[s].length ? html`<fieldset key=${s}><legend>${dot(s, c, 18)}From ${m[s].name}</legend><div class="scr">${q[s].map((t) => html`<label key=${t.key}><input type="checkbox" ?checked=${on(s, t.key)} ?disabled=${t.gone} onchange=${(e, el) => single(cx, q.gene, s, t.key, el.checked)}><span class="sf">${thingOf(q.gene, t)}</span></label>`)}</div></fieldset>` : '')
  const twice = q.gene === 'nature' && q.a.some((x) => on('a', x.key) && q.b.some((y) => y.key === x.key && on('b', y.key)))
  return html`<div class="bx mx-sg">${side('a')}${side('b')}</div>${q.gene === 'nature' && q.a.length && q.b.length ? html`<p class="sm" role="status">${twice ? 'Where both are ticked, it gets the middle of the two.' : 'Tick the same one on both sides, and it gets the middle of the two.'}</p>` : ''}`
}
function question(cx, Q) {
  const s = cx.state, m = cx.data.mix, q = Q[s.at], one = !q.clash && (s.one ?? typeof q.answer === 'object'), two = q.a.length && q.b.length
  return html`<div class="mx-qt"><div aria-live="polite"><p class="sm">${s.at + 1} of ${Q.length}</p><h2>${q.title}</h2></div><button type="button" class="btn" aria-label="Question before" ?disabled=${s.at === 0} onclick=${() => go(cx, s.at - 1)}>${icon('back', 19)}</button><button type="button" class="btn" aria-label=${s.at === Q.length - 1 ? 'To the end' : 'Next question'} onclick=${() => go(cx, s.at + 1)}>${icon('next', 19)}</button></div>
${q.advice?.why ? html`<p class="sm mx-ad">${icon('ask', 18)}<span>The AI says: ${q.advice.why}</span></p>` : ''}
${one ? singles(cx, q) : cards(cx, q)}
<div class="tg mx-no">${two || q.clash ? html`<button type="button" class="tx" aria-pressed=${String(from(q.answer) === 'none')} onclick=${() => answer(cx, q, 'none')}>${from(q.answer) === 'none' ? icon('check', 18) : ''}Neither of them</button>` : ''}${q.clash ? '' : html`<button type="button" class="tx" onclick=${() => cx.set({ one: !one })}>${one ? 'Back to the simple choice' : 'Choose single things'}</button>`}</div>`
}
function result(cx, Q) {
  const m = cx.data.mix, c = colours(cx)
  return html`<div class="mx-qt"><div><h2>This is what it gets</h2></div><button type="button" class="btn" aria-label="Back to the questions" onclick=${() => go(cx, Q.length - 1)}>${icon('back', 19)}</button></div>
<div class="mx-rs">${Q.map((q, i) => html`<button type="button" class="rw" style="--c:22px minmax(0,1fr) auto;--mc:22px minmax(0,1fr) auto;--h:46px" onclick=${() => go(cx, i)}>${dot(from(q.answer), c, 18)}<b>${q.name}</b><span class="sm">${cap(saysOf(m, q))}</span></button>`)}</div>`
}
/** Who it will be, in two sentences, and from whom. */
function whoText(m) {
  const by = Object.fromEntries(m.questions.map((q) => [q.gene, from(q.answer)])), names = { a: m.a.name, b: m.b?.name }, has = (g, s) => m.questions.find((q) => q.gene === g)[s].length > 0
  const voice = by.voice === 'none' || !m.child.voice.length ? 'It finds its own voice.' : by.voice === 'both' ? 'It talks a bit like both.' : `It talks like ${names[by.voice]}.`
  const n = m.child.counts, beliefs = !n.beliefs ? 'It starts without beliefs.' : by.beliefs === 'both' && has('beliefs', 'b') && has('beliefs', 'a') ? 'It has the beliefs of both.' : `It believes what ${names[by.beliefs === 'both' ? (has('beliefs', 'a') ? 'a' : 'b') : by.beliefs]} believes.`
  const takes = [n.skills ? count(n.skills, 'skill') : '', n.beliefs ? count(n.beliefs, 'belief') : '', n.dreams ? count(n.dreams, 'dream') : ''].filter(Boolean)
  return { kind: m.child.nature ? `Mostly ${natureOf(m.child.nature)}.` : 'It finds its own nature.', say: `${voice} ${beliefs}`, takes: `${takes.length ? `It begins with ${list(takes)}. ` : ''}${n.memories ? `It remembers ${count(n.memories, 'thing')} that it did not live itself.` : 'It starts with an empty memory.'}` }
}
function outcome(cx) {
  const m = cx.data.mix, s = cx.state, w = whoText(m), into = m.into.includes(s.into) ? s.into : 'new', busy = s.busy, h = m.help, advised = m.clashes.filter((c) => c.advice)
  return html`<section class="mot"><h2 class="lab">Who comes out</h2><p class="lead mx-wh" role="status"><b>${w.kind}</b> ${w.say}</p><p class="sm">${w.takes}</p>
${m.into.length ? html`<div class="mx-mk"><label for="mi">Make</label>${pick({ id: 'mi', label: 'Make', value: into, style: 'flex:1', options: [{ value: 'new', label: 'Someone new' }, ...m.into.map((x) => ({ value: x, label: `Change ${m[x].name}` }))], onchange: (v) => cx.set({ into: v }) })}</div>` : ''}
${into === 'new' ? html`<a class="btn pri mx-go" href=${cx.href('newborn', { sub: ['mix', s.id] })}>${m.b ? 'Join them' : 'Start it'}</a>` : html`<button type="button" class="btn pri mx-go" ?disabled=${busy} onclick=${() => void join(cx, into)}>${busy ? 'Joining…' : `Join into ${m[into].name}`}</button><p class="sm">Today is saved first, so you can go back.</p>${m[into === 'a' ? 'b' : 'a']?.parent.creature === null ? html`<p class="sm">The other one is from a file that somebody made. ${m[into].name} takes it for its own thoughts, and keeps its internet and programs. So read the file first.</p>` : ''}`}
<div class="tg mx-su"><button type="button" class="tx" onclick=${() => void change(cx, { genes: Object.fromEntries(m.questions.map((q) => [q.gene, null])), clashes: Object.fromEntries(m.clashes.map((c) => [c.id, null])) })}>Suggested answers</button><button type="button" class="tx" onclick=${() => luck(cx)}>Surprise me</button></div>
${m.b ? html`<div class="mx-hp">${h?.state === 'running' ? html`<p role="status">An AI is reading both of them.</p><button type="button" class="tx" onclick=${() => void quiet(del(`/mix/${s.id}/help`)).then(() => cx.reload())}>Stop</button>` : html`${h?.state === 'done' ? html`<p role="status">${advised.length ? `The AI has something to say about ${count(advised.length, 'point')} where they differ.` : 'The AI read both. It found nothing that you have to decide.'}</p>` : h?.state === 'failed' ? html`<p role="status">It didn’t work: ${h.error}.</p>` : ''}${advised.length && h?.state === 'done' ? html`<button type="button" class="tx" onclick=${() => void change(cx, { advice: true })}>Take its advice</button>` : html`<button type="button" class="tx" onclick=${(e, el) => void help(cx, el)}>Let an AI compare them</button>`}`}</div>` : ''}</section>`
}

export default {
  css: true,
  async load(cx) {
    const [mix, family, genomes] = await Promise.all([open(cx), quiet(get('/family', cx.signal)), quiet(get('/genomes', cx.signal))])
    cx.state.at ??= 0
    const d = { mix, people: family?.people ?? [], genomes: genomes?.genomes ?? [], versions: {} }
    cx.data = d
    if (mix) await moments(cx)
    return d
  },
  // another pair, from a link on a page that stays open, or back in the browser
  turn(cx) { if (cx.sub[0] === cx.state.id) return; clearTimeout(cx.state.t); Object.assign(cx.state, { id: null, at: 0, one: null, into: 'new', busy: false }); void cx.reload() },
  drawn(cx) { if (cx.data?.mix && cx.data.mix.id === cx.state.id) Object.assign(LAST, { id: cx.state.id, sides: cx.state.sides, mix: cx.data.mix }); if (cx.data?.mix && !cx.state.w) watch(cx) },
  leave(cx) { clearTimeout(cx.state.t); clearTimeout(cx.state.w) },
  view(cx) {
    const m = cx.data?.mix
    if (!m) return html`<div class="mainx"><h1 class="vh">Mix two into one</h1>${empty('There is nobody to mix yet', 'A new one comes out of somebody who lives here, whose life is over, or whose genome you brought.', html`<a class="btn pri" href=${cx.href('birth')}>Wake the first one</a>`)}</div>`
    const Q = questions(m), s = cx.state, title = m.b ? 'Mix two into one' : `Someone new, from ${m.a.name}`, verb = m.into.includes(s.into) ? `Join into ${m[s.into].name}` : m.b ? 'Join them' : 'Start it'
    // answering one question can take another one away
    s.at = Math.min(s.at, Q.length)
    const line = `Everything is answered already. Change what you like, then press “${verb}”.`, more = html`<a class="tx mx-how" href=${cx.href('guide')}>${icon('ask', 18)}Show me how it works</a>`
    return html`${isPhone() ? band({ title, line, right: more }) : ''}<div class="mx-pg">${isPhone() ? '' : html`<header><div><h1>${title}</h1><p class="lead">${line}</p></div>${more}</header>`}
${stage(cx, Q)}<div class="mx-cl"><section>${s.at < Q.length ? question(cx, Q) : result(cx, Q)}</section>${outcome(cx)}</div></div>`
  },
}
