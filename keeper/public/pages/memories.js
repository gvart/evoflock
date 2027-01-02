// Mind, memories: one dot is one memory, at the place of its topic; amber ones are fading. A memory can be deleted for good
// here, the only thing about a mind that a person changes by hand.
//   #/c/1/memories            all            .../fading    .../people (or /you)    .../used   .../topic/3    .../one/118
import { get, of } from '../lib/api.js'
import { nameOf, refresh } from '../lib/house.js'
import { menuFor } from '../lib/menu.js'
import { DAY, when } from '../lib/time.js'
import { ask, did, icon, isPhone, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { big, BODY, dots, everything, fades, filters, fit, forgetMoved, glass, goesAt, LATELY, many, mindPage, pictureOrList, placeOf, quiet, readable, seed } from './mind-parts.js'

const PART = 60, STATES = [['ok', 'check', 'Stays'], ['warn', 'warn', 'Fading'], ['warn', 'warn', 'Nearly gone']]
const KIND = { belief: 'A belief', preference: 'Something it likes', person: 'About people', project: 'A project', skill: 'Something it can do', question: 'A question it has', self: 'About itself' }
const TIE = { supports: 'backs it', contradicts: 'speaks against it', caused: 'led to it', 'part-of': 'part of it' }
let asList = false, cur = null
const used = (n) => Math.max(n.createdAt, n.lastUsedAt ?? 0)

/** Which are shown: beliefs have a page of their own, and stand here only with what fades and with their topic. */
function shows(cx, n) {
  const [show, topic] = cx.state.show ?? ['all']
  if (show === 'fading') return fades(n) > 0
  if (show === 'topic') return n.topic === topic
  return n.kind !== 'belief' && (show === 'people' ? n.kind === 'person' : show === 'used' ? used(n) > Date.now() - LATELY : true)
}
const hits = (cx, n) => { const q = (cx.state.q ?? '').trim().toLowerCase(); return shows(cx, n) && (!q || n.text.toLowerCase().includes(q)) }
const topicName = (cx, n) => cx.data.scan.topics?.find((t) => t.id === n.topic)?.name

/** Where every dot stands. The dots of a topic lie round its place in the scan, those without one in the middle. */
let laid = { of: null }
function layout(cx) {
  const nodes = cx.data.nodes
  if (laid.of === nodes) return laid
  const topics = cx.data.scan.topics ?? [], groups = [...topics.map((t) => ({ ...placeOf(t), name: t.name, id: t.id })), { at: topics.length ? [48, 48] : [50, 50], room: topics.length ? 9 : 40, name: topics.length ? 'No topic yet' : null, id: null }].map((g) => ({ ...g, list: nodes.filter((n) => (topics.some((t) => t.id === n.topic) ? n.topic : null) === g.id).sort((a, b) => a.id - b.id) })).filter((g) => g.list.length)
  const step = fit(groups.map((g) => ({ ...g, r: (k) => k * Math.sqrt(g.list.length) + 1 })), topics.length ? 2.4 : 4, 0.4), at = new Map()
  for (const g of groups) { g.r = step * Math.sqrt(g.list.length) + 1; g.list.forEach((n, i) => { const [x, y] = seed(i, step); at.set(n.id, [g.at[0] + x, g.at[1] + y]) }) }
  return (laid = { of: nodes, groups, at })
}
function near(cx, e, box) {
  const b = box.getBoundingClientRect(), x = ((e.clientX - b.left) / b.width) * 100, y = ((e.clientY - b.top) / b.height) * 100, { at } = layout(cx)
  let best = null, m = 60
  for (const n of cx.data.nodes) { const p = at.get(n.id), d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < m && hits(cx, n)) { m = d; best = n } }
  return best
}
/** The one that was pressed, or the strongest of those shown. */
const current = (cx) => { const l = cx.data.nodes, p = cx.state.pick; return p != null ? l.find((n) => n.id === p) ?? null : l.reduce((a, n) => (hits(cx, n) && (!a || n.strength > a.strength) ? n : a), null) }
const tiesOf = (cx, n) => cx.data.links.filter((l) => !l.archived && (l.from === n.id || l.to === n.id)).map((l) => ({ kind: l.kind, node: cx.data.nodes.find((x) => x.id === (l.from === n.id ? l.to : l.from)) })).filter((l, i, all) => l.node && all.findIndex((o) => o.node?.id === l.node.id) === i).slice(0, 6)

function choose(cx, id) {
  cx.set({ pick: id, gone: null, over: null })
  // on a phone it opens under the list: go there
  if (isPhone()) requestAnimationFrame(() => { const e = cx.el.querySelector('.pop'); if (!e) return; e.tabIndex = -1; e.focus({ preventScroll: true }); e.scrollIntoView({ block: 'start', behavior: 'smooth' }) })
}
async function origin(cx, id) {
  const d = await quiet(of(cx.id).get(`/brain/nodes/${id}/origin`, cx.signal)).catch(() => null)
  if (current(cx)?.id !== id) return
  cx.set({ from: { id, d: d?.brain === 'ok' ? d : null } })
}
/** One that the address names and that is not on its mind any more. */
async function lost(cx, id) {
  const d = await quiet(of(cx.id).get(`/brain/nodes/${id}/origin`, cx.signal)).catch(() => null)
  if (cx.state.pick === id) cx.set({ away: d?.node?.text ?? 'none' })
}

async function remove(cx, n) {
  const name = nameOf(cx.creature)
  if (cx.state.busy || !await ask({ title: 'Delete this for good?', text: html`<span class="sf qte">“${n.text}”</span>It goes from ${name}, from every older version and from its log. This can’t be undone. What ${name} wrote or said of it in other words stays.${cx.creature.awake ? ` ${name} is awake: this cuts it short.` : ''}`, yes: 'Delete it', no: 'Keep it', red: true })) return
  cx.set({ busy: true })
  const r = await did(() => of(cx.id).post('/command', { do: 'memory-forget', id: n.id, made: n.createdAt }))
  if (!r) return cx.set({ busy: false })
  forgetMoved()
  const [file, night] = await Promise.all([quiet(get('/house-file', cx.signal)).then((h) => h.last, () => null), quiet(get('/nightly', cx.signal)).then((n) => n.copies.length > 0, () => false)])
  cx.data.nodes = cx.data.nodes.filter((x) => x.id !== n.id)
  cx.set({ busy: false, pick: null, gone: { text: n.text, left: r.left?.length ?? 0, kin: new Set([...(r.grew ?? []), ...(r.from ?? [])]).size, note: r.note, file, night } })
  cx.el.querySelector('.gon')?.focus({ preventScroll: true })
  void refresh(); await cx.reload()
}

function fate(n) {
  const g = goesAt(n)
  if (g === null) return 'It is kept as it is, so this doesn’t fade.'
  const nights = Math.max(1, Math.round((g - Date.now()) / DAY)), f = fades(n)
  const last = n.lastUsedAt ? `It thought of it ${when(n.lastUsedAt).replace(/^(\d+:)/, 'at $1')}. ` : ''
  return last + (f === 2 ? 'It is likely gone after its next long sleep, unless something brings it back.' : f ? `It goes in about ${many(nights, 'night')}, unless something brings it back.` : `It stays for about ${nights} more nights, and longer whenever it thinks of it.`)
}
function chosen(cx, n) {
  const s = cx.state
  if (s.gone) return html`<div class="gon" tabindex="-1"><p role="status">${s.gone.left ? 'Deleted. A few copies follow.' : 'Deleted, from every version too.'}</p><p class="sf">${s.gone.text}</p>${s.gone.left ? html`<p class="say">${many(s.gone.left, 'copy', 'copies')} couldn’t be changed yet. It is tried again every night, and nobody can go back to such a version until then.</p>` : ''}${s.gone.kin ? html`<p class="say">${many(s.gone.kin, 'memory that belongs to it stays', 'memories that belong to it stay')}, and may say something like it.</p>` : ''}${s.gone.file ? html`<p class="say">The backup file you saved ${when(s.gone.file.at).replace(/^(\d+:)/, 'at $1')} still has it. <a class="tx" href=${cx.href('backup')}>Save a new one</a> and delete the old.</p>` : ''}${s.gone.night ? html`<p class="say">Copies saved each night before this still have it. They are gone in about five weeks.</p>` : ''}${s.gone.note ? html`<p class="say">${s.gone.note}</p>` : ''}<p class="say">${nameOf(cx.creature)} now has ${many(cx.data.scan.remembers, 'memory', 'memories')}. Pick one to read it.</p></div>`
  if (!n) return s.away ? html`<h2 class="big">${s.away === 'none' ? 'This memory isn’t here' : 'It let this one go'}</h2>${s.away === 'none' ? '' : html`<p class="sf was">“${s.away}”</p>`}` : ''
  const f = fades(n), [cls, pic, word] = STATES[f], ties = tiesOf(cx, n), from = s.from?.id === n.id ? s.from.d : null, w = from?.wake
  return html`<div class="pop" key=${n.id} data-cx="memory" data-id=${n.id}><p class="sm">${[topicName(cx, n) ?? KIND[n.kind] ?? 'No topic yet', when(n.createdAt)].join(', ')}</p><h2 class=${`sf${n.text.length > 120 ? ' lng' : ''}`}>${n.text}</h2><span class=${`mvd ${cls}`}>${icon(pic, 15, 2.2)}${word}</span><p class="fate">${fate(n)}</p>
${w ? html`<p class="sm frm">From <a href=${cx.href('wake', { sub: w.id })}>${w.kind === 'sleep' ? 'its long sleep' : 'the wake'} at ${when(w.startedAt)}</a></p>` : ''}
<div class="tg mac"><button type="button" class="tx" onclick=${() => cx.talkTo({ creature: cx.id, about: n.text })}>Tell it that’s wrong</button><button type="button" class="tx del" ?disabled=${!!s.busy} onclick=${() => remove(cx, n)}>${s.busy ? 'Deleting…' : 'Delete for good'}</button></div>
${ties.length ? html`<h3 class="lab">Connects to</h3>${ties.map((l) => html`<button type="button" class="rw" key=${l.node.id} style="--c:minmax(0,1fr) auto;--h:46px" onclick=${() => choose(cx, l.node.id)}><span class="sf el" style="font-size:17px">${l.node.text}</span><span class="lnk">${TIE[l.kind] ?? ''}${icon('next', 16)}</span></button>`)}` : html`<p class="say">It connects to nothing else yet.</p>`}
${from?.sources?.length ? html`<h3 class="lab">Made of</h3>${from.sources.slice(0, 5).map((x) => html`<p class="ln t"><span class="sf">${x.node.text}</span></p>`)}` : ''}</div>`
}
function picture(cx, c) {
  const { at, groups } = layout(cx), s = cx.state, all = cx.data.nodes, on = all.filter((n) => hits(cx, n)), pts = (l) => l.map((n) => at.get(n.id)), k = isPhone() ? 1.35 : 1
  const mark = c && !s.gone ? at.get(c.id) : null, ties = mark ? tiesOf(cx, c).map((l) => at.get(l.node.id)) : [], over = s.over != null && s.over !== c?.id ? all.find((n) => n.id === s.over) : null, tip = over && at.get(over.id)
  return html`<div class="pic1"><div class=${`bod${over ? ' pk' : ''}`} data-cx="memory" data-id=${(over ?? c)?.id ?? null} onpointermove=${(e, b) => { if (e.pointerType === 'touch') return; const n = near(cx, e, b); if ((n?.id ?? null) !== (cx.state.over ?? null)) cx.set({ over: n?.id ?? null }) }} onpointerleave=${() => cx.state.over != null && cx.set({ over: null })} onclick=${(e, b) => { const n = near(cx, e, b); if (n) choose(cx, n.id) }}>${BODY}<svg class="mdots" role="img" aria-label="Every dot is a memory. The list has the same as text." viewBox="0 0 100 100"><path class="ddo" d=${dots(pts(all.filter((n) => !hits(cx, n) && (n.kind !== 'belief' || s.show?.[0] === 'topic'))), 0.45 * k)}></path><path class="ddd" d=${dots(pts(on.filter((n) => !fades(n))), 0.68 * k)}></path><path class="ddw" d=${dots(pts(on.filter((n) => fades(n))), 0.8 * k)}></path>${mark ? html`<path class="ddl" d=${ties.map((t) => `M${mark[0]} ${mark[1]}L${t[0]} ${t[1]}`).join('')}></path><path class="ddt" d=${dots(ties, 0.95 * k)}></path><path class="ddt hal" d=${dots([mark], 2.4 * k)}></path><path class="ddt" d=${dots([mark], 1.25 * k)}></path>` : ''}</svg>${groups.map((g) => (g.name ? html`<span class="mpt" style=${`left:${g.at[0]}%;top:${(g.id === null ? g.at[1] + g.r + 3 : Math.max(4, g.at[1] - g.r - 2.6)).toFixed(1)}%`}>${g.name}</span>` : ''))}${over ? html`<span class="sf mph el" style=${`left:${Math.min(66, Math.max(34, tip[0]))}%;top:${tip[1]}%`}>${over.text}</span>` : ''}</div></div>`
}
function list(cx, l, c) {
  const rows = cx.state.rows ?? PART
  return html`<div class="lst" onscroll=${(_e, b) => { if (rows < l.length && b.scrollTop + b.clientHeight > b.scrollHeight - 200) cx.set({ rows: rows + PART }) }}>${l.slice(0, rows).map((n) => { const f = fades(n); return html`<button type="button" class="rw" key=${n.id} data-cx="memory" data-id=${n.id} aria-pressed=${String(!cx.state.gone && c?.id === n.id)} onclick=${() => choose(cx, n.id)} style="--c:minmax(0,1fr) minmax(0,110px) 104px;--mc:minmax(0,1fr) auto;--h:46px"><span class="sf el">${n.text}</span><span class="sm dk el">${topicName(cx, n) ?? KIND[n.kind] ?? ''}</span><span class="r">${f ? html`<span class="mvd warn">${STATES[f][2]}</span>` : html`<span class="sm">${when(used(n)).replace(/,.*/, '')}</span>`}</span></button>` })}${rows < l.length ? html`<p class="sm">${l.length - rows} more follow as you scroll.</p>` : ''}${l.length ? '' : html`<p>It remembers nothing like that.</p>`}</div>`
}

menuFor('memory', (e) => {
  const n = cur?.data && cur.data.nodes.find((x) => String(x.id) === e.dataset.id), cx = cur
  return n && { title: n.text, items: [{ icon: 'eye', text: 'Open it', key: 'o', do: () => choose(cx, n.id) }, { icon: 'talk', text: 'Tell it that’s wrong', key: 't', do: () => cx.talkTo({ creature: cx.id, about: n.text }) }, { icon: 'copy', text: 'Copy the words', key: 'c', do: () => navigator.clipboard?.writeText(n.text).then(() => say('Copied.')) }, '-', { icon: 'trash', text: 'Delete for good', bad: true, do: () => remove(cx, n) }] }
})
/** On a phone the chips scroll: the one that is on is in view. */
const seeChip = (cx) => { const b = cx.el.querySelector('.mft [aria-pressed=true]'); if (b) b.parentElement.scrollLeft = b.offsetLeft - b.parentElement.offsetLeft - 20 }
/** What the address asks for. */
function turnTo(cx) {
  const [a, b] = cx.sub, s = cx.state
  s.show = a === 'fading' || a === 'used' ? [a] : a === 'you' || a === 'people' ? ['people'] : a === 'topic' ? ['topic', Number(b)] : ['all']
  if (a === 'you') asList = true
  s.pick = a === 'one' ? Number(b) : null; s.gone = null; s.rows = PART; s.away = null
}
export default {
  css: true, every: 60_000,
  async load(cx) {
    if (!cx.state.show) turnTo(cx)
    const c = of(cx.id), [scan, mind] = await Promise.all([c.get('/brain/topics', cx.signal).then(readable), everything(c, cx.signal)])
    return { scan, ...mind }
  },
  enter(cx) { cur = cx; seeChip(cx) },
  turn: turnTo,
  drawn(cx) {
    if (!cx.data) return
    const { pick } = cx.state
    if (pick != null && !cx.data.nodes.some((n) => n.id === pick)) { if (cx.state.sought !== pick) { cx.state.sought = pick; void lost(cx, pick) } return }
    const n = current(cx)
    if (n && cx.state.asked !== n.id) { cx.state.asked = n.id; void origin(cx, n.id) }
  },
  leave() { cur = null },
  view(cx) {
    const { scan, total, nodes: all } = cx.data, cut = total > all.length, [show, topic] = cx.state.show, c = current(cx), name = nameOf(cx.creature)
    const count = (k, t) => { const s = cx.state.show, q = cx.state.q; cx.state.show = [k, t]; cx.state.q = ''; const n = cx.data.nodes.filter((x) => hits(cx, x)).length; cx.state.show = s; cx.state.q = q; return n }
    const top = [...(scan.topics ?? [])].sort((a, b) => b.memories - a.memories)[0], tonight = cx.data.nodes.filter((n) => fades(n) === 2).sort((a, b) => a.goesAt - b.goesAt), l = all.filter((n) => hits(cx, n)).sort((a, b) => used(b) - used(a)), t = scan.topics?.find((x) => x.id === topic)
    const nothing = !cx.data.nodes.length && !scan.remembers, set = (k) => cx.set({ show: k === 'topic' ? ['topic', topic] : [k], rows: PART, pick: null, gone: null, over: null })
    const sum = nothing ? 'It remembers nothing yet.' : `${many(scan.remembers, 'memory', 'memories')}${top?.memories ? `, most of them about ${top.name}` : ''}.${tonight.length ? ` ${tonight.length === 1 ? 'One' : tonight.length > 12 ? 'Many' : 'A few'} may be gone after tonight.` : ''}`
    const seg = pictureOrList(asList, (v) => { asList = v; cx.draw() })
    const none = html`<div class="bod">${BODY}</div><div class="pic1"><div class="stm"><h2>Nothing here yet</h2><p>What ${name} lives through shows here after its first wakes.</p></div></div>`
    return mindPage(cx, {
      at: 'memories', sum, counts: scan, current: show === 'fading' ? 'fading' : null,
      help: 'Every dot is a memory. Amber ones are fading. Press one to follow what it connects to.',
      centre: nothing ? glass(none) : html`${glass(html`${asList ? list(cx, l, c) : picture(cx, c)}${isPhone() ? '' : seg}`, { list: asList })}${isPhone() ? seg : ''}${filters({ chips: [{ key: 'all', name: 'All', n: scan.remembers }, ...(t ? [{ key: 'topic', name: t.name, n: t.memories }] : []), { key: 'used', name: 'Used lately', n: cut ? null : count('used') }, { key: 'people', name: 'About people', n: cut ? null : count('people') }, { key: 'fading', name: 'Fading', n: scan.fading }], on: show, pick: set, q: cx.state.q ?? '', search: (q) => cx.set({ q, over: null, rows: PART, pick: null, gone: null }), label: 'Search its memories' })}${cut ? html`<p class="mno">Shown are ${big(all.length)} of ${big(total)}.</p>` : ''}<p class="vh" role="status">${cx.state.q ? many(l.length, 'memory', 'memories') : ''}</p>`,
      chosen: chosen(cx, c),
      under: nothing ? '' : html`<div class="mdu"><h2 class="lab">May be gone after tonight</h2>${tonight.length ? html`<div class="mv3">${tonight.slice(0, 3).map((n) => html`<button type="button" class="rw" key=${n.id} data-cx="memory" data-id=${n.id} onclick=${() => choose(cx, n.id)}><span class="sf el">${n.text}</span><span class="sm">used ${when(used(n))}</span></button>`)}</div>` : html`<p class="mno">Nothing. All it remembers stays for now.</p>`}</div>`,
    })
  },
}
