// Mind, beliefs: the nearer to the middle of its body, the surer it is. Nothing here can be rewritten by hand: whoever
// disagrees tells it, and it decides.
import { of } from '../lib/api.js'
import { nameOf } from '../lib/house.js'
import { menuFor } from '../lib/menu.js'
import { DAY, date, when } from '../lib/time.js'
import { isPhone, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { BODY, dots, filters, glass, keyOf, many, mindPage, move, movedBeliefs, pictureOrList, quiet, readable, wordsIn } from './mind-parts.js'

const SURE = 0.7, IN = 7, OUT = 12, MOST = 14
let asList = false, cur = null // the page that is open, for the menu

/** How far the body reaches from its middle in this direction (its shape is in mind-parts.css). */
function edge(a) {
  const [c, d] = [Math.cos(a), Math.sin(a)], inside = (r) => { const x = 50 + r * c, y = 50.5 + r * d, [cx, cy, w, h] = y < 57 ? (x < 51 ? [52, 59.4, 51, 56.4] : [52, 57.5, 47, 54.5]) : x < 54 ? [53.9, 59.4, 52.9, 37.6] : [53.9, 57.5, 45.1, 39.5]; return ((x - cx) / w) ** 2 + ((y - cy) / h) ** 2 <= 1 }
  let r = 30
  while (r < 50 && inside(r)) r += 0.5
  return r
}
/** Where each belief stands: the sure ones round the middle, the surest in it, the others in a ring outside. */
export function placesOf(beliefs) {
  const sure = beliefs.filter((b) => b.strength >= SURE).slice(0, IN), rest = beliefs.filter((b) => b.strength < SURE).slice(0, Math.min(OUT, MOST - sure.length)), out = new Map()
  const ring = (list, r, turn) => [...list].sort((a, b) => a.id - b.id).forEach((b, i, l) => { const a = turn + (i / l.length) * Math.PI * 2, d = r(b, a); out.set(b.id, { a, x: 50 + d * Math.cos(a), y: 50.5 + d * Math.sin(a) }) })
  if (sure.length === 1) out.set(sure[0].id, { a: -Math.PI / 2, x: 50, y: 50.5 })
  else if (sure.length <= 5) ring(sure, () => (sure.length < 4 ? 13.5 : 17), -Math.PI / 2)
  else { out.set(sure[0].id, { a: -Math.PI / 2, x: 50, y: 50.5 }); ring(sure.slice(1), () => 19, -Math.PI / 2) }
  // the ring is turned to where the body has most room for it
  const n = rest.length, turns = Array.from({ length: 24 }, (_, i) => -Math.PI / 2 + (i / 24) * ((Math.PI * 2) / n)), room = (t) => Math.min(...rest.map((_, i) => edge(t + (i / n) * Math.PI * 2)))
  const turn = n ? turns.reduce((a, t) => (room(t) > room(a) ? t : a)) : 0
  // on a ring of twelve they stand side by side; with fewer there is room to be nearer or farther
  ring(rest, (b, a) => Math.max(33, Math.min(rest.length > 10 ? 38 : 36 + (1 - b.strength / SURE) * 3.5, edge(a) - 8.5)), turn)
  return out
}
/** Small dots from where it was: outside of it when it is surer now, on the inside when it is less sure. */
function trail(p, m, wide) {
  const side = m.up ? 1 : -1, n = Math.min(4, Math.max(2, Math.round(Math.abs(m.after - m.before) * 10)))
  return Array.from({ length: n }, (_, i) => { const d = side * (wide / 2 + 1.4 + i * 2); return dots([[p.x + d * Math.cos(p.a), p.y + d * Math.sin(p.a)]], 1 - i * 0.18) }).join('')
}

const matches = (cx, b) => { const s = cx.state, m = cx.data.moved, q = (s.q ?? '').trim().toLowerCase(), k = keyOf(b), show = s.show ?? 'all'; return (show === 'all' || (show === 'moved' ? m?.moved.has(k) || m?.said.has(k) : show === 'new' ? m?.came.has(k) : b.revisions.length > 0)) && (!q || b.text.toLowerCase().includes(q)) }
const word = (cx, b) => { const m = cx.data.moved, k = keyOf(b); return move(m?.moved.get(k)) || (m?.said.has(k) ? html`<span class="mvd plain">says it differently</span>` : m?.came.has(k) ? html`<span class="mvd plain">new</span>` : '') }
function choose(cx, id) { cx.set({ pick: id }); void origin(cx, id) }
async function origin(cx, id) {
  if (id == null || cx.state.from?.id === id) return
  const d = await quiet(of(cx.id).get(`/brain/nodes/${id}/origin`, cx.signal)).catch(() => null)
  if (current(cx)?.id === id) cx.set({ from: { id, d: d?.brain === 'ok' ? d : null } })
}
const current = (cx) => cx.data?.beliefs.find((b) => b.id === cx.state.pick) ?? cx.data?.beliefs[0] ?? null

function chosen(cx, b) {
  const m = cx.data.moved, k = keyOf(b), last = b.revisions.at(-1), from = cx.state.from?.id === b.id ? cx.state.from.d : undefined
  const behind = from ? (from.sources.length ? from.sources.map((s) => s.node) : from.wakeEpisodes) : [], recent = last && last.at > Date.now() - 7 * DAY
  const marks = b.revisions.slice(-10)
  return html`<div class="pop" key=${b.id} data-cx="belief" data-id=${b.id}><p class="sm">${from?.wake ? (from.wake.kind === 'sleep' ? 'From a long sleep' : 'From a wake') : 'From'}${from?.wake ? ', ' : ' '}${when(b.createdAt)}</p><h2 class=${`sf${b.text.length > 120 ? ' lng' : ''}`}>${b.text}</h2>${word(cx, b)}
${last ? html`<h3 class="lab">It said before</h3><p class="sf was">“${last.before}”</p>` : ''}
${last?.why ? html`<h3 class="lab">${recent && (m?.moved.has(k) || m?.said.has(k)) ? 'Why it moved' : 'Why it changed'}</h3><p class="sf was">${last.why}</p>` : ''}
<h3 class="lab">Its history</h3><div aria-hidden="true" class="bhi"><i></i>${marks.map(() => html`<i class="x"></i>`)}${marks.length ? html`<i></i>` : ''}</div><p class="bhx">Since ${date(b.createdAt)}. ${b.revisionsTruncated ? 'Changed very often.' : b.revisions.length ? `Changed ${b.revisions.length === 1 ? 'once' : `${b.revisions.length} times`}, last on ${date(last.at)}.` : 'It never changed.'}</p>
${from === undefined ? '' : behind.length ? html`<h3 class="lab">${from.sources.length ? 'The memories behind it' : 'From the same wake'}</h3>${behind.slice(0, 5).map((n) => html`<a class="ln t" href=${cx.href('memories', { sub: ['one', n.id] })}><span class="sf el">${n.text}</span></a>`)}${behind.length > 5 ? html`<p class="sm">and ${behind.length - 5} more</p>` : ''}` : from ? html`<p class="bhx">No memory is noted behind it.</p>` : html`<p class="bhx">Where it comes from can’t be read right now.</p>`}
<button type="button" class="tx bha" onclick=${() => cx.talkTo({ creature: cx.id, about: b.text })}>Tell it that’s wrong</button></div>`
}
function picture(cx, shown, c) {
  const at = placesOf(shown), size = cx.state.size ?? 590, wide = size < 420 ? 20 : 18.5, m = cx.data.moved, here = shown.filter((b) => at.has(b.id))
  const trails = (up) => here.filter((b) => m?.moved.get(keyOf(b))?.up === up).map((b) => trail(at.get(b.id), m.moved.get(keyOf(b)), wide)).join('')
  return html`<div class="pic1"><div class="bod">${BODY}<svg aria-hidden="true" viewBox="0 0 100 100"><circle class="ddr" cx="50" cy="50.5" r="27"></circle><path class="ddk" d=${trails(true)}></path><path class="ddw" d=${trails(false)}></path></svg>${here.map((b) => { const p = at.get(b.id), mv = m?.moved.get(keyOf(b)); return html`<button type="button" key=${b.id} data-cx="belief" data-id=${b.id} data-tip=${b.text.length > 90 ? `${b.text.slice(0, 88)}…` : b.text} class=${`cel${mv && !mv.up ? ' dn' : ''}${matches(cx, b) ? '' : ' off'}`} aria-pressed=${String(c?.id === b.id)} aria-label=${`${b.text}${b.strength >= SURE ? ', sure' : ''}${mv ? (mv.up ? ', surer' : ', less sure') : ''}`} onclick=${() => choose(cx, b.id)} style=${`left:${p.x.toFixed(1)}%;top:${p.y.toFixed(1)}%;width:${wide}%`}><span>${wordsIn(b.text, (size * wide) / 100).map((l) => html`<b class="l3">${l}</b>`)}</span></button>` })}</div></div>`
}
const list = (cx, l, c) => html`<div class="lst">${l.map((b) => html`<button type="button" class="rw" key=${b.id} data-cx="belief" data-id=${b.id} aria-pressed=${String(c?.id === b.id)} onclick=${() => choose(cx, b.id)} style="--c:minmax(0,1fr) auto;--h:50px"><span class="sf el">${b.text}</span><span>${word(cx, b) || html`<span class="sm">${b.strength >= SURE ? 'sure' : b.strength >= 0.35 ? 'fairly sure' : 'not so sure'}</span>`}</span></button>`)}${l.length ? '' : html`<p>It holds no belief like that.</p>`}</div>`

menuFor('belief', (e) => {
  const b = cur?.data?.beliefs.find((x) => String(x.id) === e.dataset.id)
  return b && { title: b.text, items: [{ icon: 'eye', text: 'Open it', key: 'o', do: () => choose(cur, b.id) }, { icon: 'talk', text: 'Tell it that’s wrong', key: 't', do: () => cur.talkTo({ creature: cur.id, about: b.text }) }, { icon: 'copy', text: 'Copy the words', key: 'c', do: () => navigator.clipboard?.writeText(b.text).then(() => say('Copied.')) }] }
})
export default {
  css: true, every: 60_000,
  async load(cx) {
    const c = of(cx.id), [scan, self, moved] = await Promise.all([c.get('/brain/topics', cx.signal).then(readable), c.get('/self', cx.signal).then(readable), movedBeliefs(cx.id, cx.signal)])
    return { scan, beliefs: self.beliefs.filter((b) => !b.archived), cut: !!self.truncated?.beliefs, moved }
  },
  enter(cx) { cur = cx; void document.fonts.ready.then(() => cur === cx && cx.data && cx.draw()); addEventListener('resize', () => cx.data && cx.draw(), { signal: cx.signal }); if (cx.sub[0]) cx.state.pick = Number(cx.sub[0]); void origin(cx, current(cx)?.id) },
  turn(cx) { if (cx.sub[0]) { cx.state.pick = Number(cx.sub[0]); void origin(cx, cx.state.pick) } },
  drawn(cx) {
    const size = cx.el.querySelector('.pic1 > .bod')?.clientWidth
    if (size && size !== cx.state.size) return cx.set({ size })
    const b = current(cx); if (b && cur === cx && cx.state.from?.id !== b.id && cx.state.asked !== b.id) { cx.state.asked = b.id; void origin(cx, b.id) }
  },
  leave() { cur = null },
  view(cx) {
    const { beliefs: all, moved: m, scan } = cx.data, c = current(cx), has = (set) => all.filter((b) => set?.has(keyOf(b))), movedNow = all.filter((b) => m?.moved.has(keyOf(b)) || m?.said.has(keyOf(b))), show = cx.state.show ?? 'all'
    const down = has(m?.moved).filter((b) => !m.moved.get(keyOf(b)).up), name = nameOf(cx.creature)
    const sum = !all.length ? 'It believes nothing yet.' : movedNow.length ? `${movedNow.length === 1 ? 'One belief' : `${movedNow.length} beliefs`} moved this week.${down.length ? ` It is less sure about ${down.length === 1 ? 'one' : down.length}.` : ''}` : m ? 'No belief moved this week.' : 'What it holds to be true.'
    const l = all.filter((b) => matches(cx, b)), at = placesOf(all), rest = all.length - at.size
    const under = !all.length || !m ? '' : html`<div class="mdu"><h2 class="lab">${Date.now() - m.since < 6 * DAY ? `Moved since ${when(m.since)}` : 'Moved this week'}</h2>${movedNow.length ? html`<div class="mv3">${movedNow.slice(0, 3).map((b) => html`<button type="button" class="rw" data-cx="belief" data-id=${b.id} onclick=${() => choose(cx, b.id)}><span class="sf el">${b.text}</span><span>${word(cx, b)}</span></button>`)}</div>` : html`<p class="mno">Nothing. It holds what it held.</p>`}</div>`
    const seg = pictureOrList(asList, (v) => { asList = v; cx.draw() })
    const none = html`<div class="bod">${BODY}</div><div class="pic1"><div class="stm"><h2>No beliefs yet</h2><p>${name} comes to them by itself, mostly in its long sleep, from what it lived through.</p></div></div>`
    return mindPage(cx, {
      at: 'beliefs', sum, counts: scan, under,
      help: 'The nearer to the middle, the surer it is. Inside the dashed ring it is sure. Small dots show from where a belief moved.',
      centre: !all.length ? glass(none) : html`${glass(html`${asList ? list(cx, l, c) : picture(cx, all, c)}${isPhone() ? '' : seg}`, { corner: false, list: asList })}${isPhone() ? seg : ''}${filters({ chips: [{ key: 'all', name: 'All', n: all.length }, ...(m ? [{ key: 'moved', name: 'Moved', n: movedNow.length }, { key: 'new', name: 'New', n: has(m.came).length }] : []), { key: 'changed', name: 'Changed', n: all.filter((b) => b.revisions.length).length }], on: show, pick: (k) => cx.set({ show: k }), q: cx.state.q ?? '', search: (q) => cx.set({ q }), label: 'Search its beliefs' })}${rest > 0 && !asList ? html`<p class="mno">${many(rest, 'more belief stands', 'more beliefs stand')} in the list.</p>` : ''}${cx.data.cut ? html`<p class="mno">Only its firmest hundred are here.</p>` : ''}<p class="vh" role="status">${cx.state.q ? many(l.length, 'belief') : ''}</p>`,
      chosen: c ? chosen(cx, c) : '',
    })
  },
}
