// Agents: the crowd, one sentence, and what needs you. All else about one of them is on a card that a press opens.
import { get, of } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, house, living, nameOf, reachWords, stateOf } from '../lib/house.js'
import { hereNow, sky } from '../lib/parts.js'
import { icon, isPhone } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { heap } from './everyone-heap.js'
import { answerButtons, many, needsHead, rowsOf, unseenLine } from './home-needs.js'

const quiet = (p) => p.catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
const LINE = { well: 'Gets on with', angry: 'Is angry with', silent: 'Doesn’t talk with' }
/** The ties as the crowd needs them: ids as text, and who of the two owes an answer. */
const tiesOf = (cx) => (cx.data?.ties?.ties ?? []).map((t) => ({ a: String(t.a), b: String(t.b), line: t.line, talking: t.talking, silentA: t.ofA?.silentSince != null, silentB: t.ofB?.silentSince != null }))
const rowOf = (id) => rowsOf(house.needs).find((r) => String(r.id) === String(id) && r.spent) ?? null
const moodOf = (cx, id) => cx.data?.ties?.creatures?.find((c) => String(c.id) === String(id))?.mood ?? null

function open(cx, id, spot, from) {
  const phone = isPhone(), w = 340
  const place = phone || !spot ? '' : `left:${Math.round(Math.max(16, Math.min(spot.w - w - 16, spot.x + spot.r + w + 30 > spot.w ? spot.x - spot.r - w - 14 : spot.x + spot.r + 14)))}px;top:${Math.round(Math.max(112, Math.min(cx.el.clientHeight - 400, spot.y + cx.el.clientHeight - spot.h - 160)))}px`
  cx.state.from = from ?? null
  cx.set({ card: String(id), place, said: '', now: null })
  void quiet(of(id).get('/now', cx.signal)).then((now) => { if (cx.state.card === String(id)) cx.set({ now }) }, () => {})
  if (from) cx.el.querySelector('.ewc')?.focus({ preventScroll: true })
}
function shut(cx) {
  if (!cx.state.card) return
  const from = cx.state.from, had = cx.el.querySelector('.ewc')?.contains(document.activeElement)
  cx.set({ card: null, from: null })
  if (had) (from?.isConnected ? from : cx.el.querySelector('#ewq'))?.focus({ preventScroll: true })
}

function card(cx) {
  const c = byId(cx.state.card)
  if (!c) return ''
  const s = stateOf(c, cx.state.now), name = nameOf(c), row = rowOf(c.id), mood = moodOf(cx, c.id), tie = tiesOf(cx).find((t) => t.line && (t.a === String(c.id) || t.b === String(c.id))), other = tie && byId(tie.a === String(c.id) ? tie.b : tie.a)
  const now = cx.state.now, goal = now?.goals?.find((g) => g.status === 'active'), here = hereNow(c, s)
  return html`<section class="ewc" key=${`card${c.id}`} tabindex="-1" aria-label=${name} style=${cx.state.place || null}>
<button type="button" class="ewx" aria-label="Close" onclick=${() => shut(cx)}>${icon('close', 18)}</button>
<h2>${name}</h2><p class="ews">${here[0].toUpperCase()}${here.slice(1)}. ${mood ? `Feels ${mood.word}${mood.cause ? `: ${mood.cause}` : ''}. ` : ''}${other ? `${LINE[tie.line]} ${nameOf(other)}.` : ''}</p>
${reachWords(c) ? html`<p class="ews">${reachWords(c)}</p>` : ''}${foundFor(cx, c.id)?.why.length ? html`<div class="ewz"><h3>Why it is found</h3>${foundFor(cx, c.id).why.map((w) => html`<p>${w.text}</p>`)}</div>` : ''}
<p class="ewd" role="status">${cx.state.said}</p>
${row ? row.items.map((it, i) => html`<div class="ewn" key=${it.key}><p class=${it.tone}>${it.text}</p>${it.why ? html`<p class="sm">Why: ${it.why}</p>` : ''}<div class="ewb">${answerButtons(cx, it, { pri: !i, done: (words) => cx.set({ said: words }) })}</div></div>`) : goal ? html`<p class="eww">Works on: ${goal.text}</p>` : ''}
<div class="ewg"><a class=${`btn${row ? '' : ' pri'}`} href=${cx.href('jobs', { sub: ['new', c.id] })}>Give ${name} a job</a><a class="btn" href=${cx.href('home', { c: c.id })}>Look in</a><button type="button" class="btn" onclick=${() => cx.talkTo({ creature: c.id })}>Write</button></div></section>`
}

/** Who is good at what is looked for, as the server says it: the best first, each with what speaks for it. */
const foundFor = (cx, id) => { const k = cx.state.skills; return k && k.q === (cx.state.find ?? '').trim() ? k.found.find((f) => String(f.id) === String(id)) : null }
let asking = null
function lookFor(cx, v) {
  const q = v.trim()
  clearTimeout(asking)
  if (q.length < 2 || cx.state.skills?.q === q) return
  // a moment after the last letter
  asking = setTimeout(async () => {
    let r
    // 400: only words like "who is the best" so far
    try { r = await get(`/skills?q=${encodeURIComponent(q.slice(0, 200))}`, cx.signal) } catch (err) { if (err.status === 401 || err.name === 'AbortError') return; r = { found: [], unread: [], failed: err.status !== 400 } }
    if ((cx.state.find ?? '').trim() === q) cx.set({ skills: { q, ...r } })
  }, 350)
}
/** Its place among those that were found, and why; null when it was not. By name first, then by skill, then by what it did last or needs. */
function foundBy(cx, c, q, n) {
  const at = cx.state.skills?.found.findIndex((f) => String(f.id) === String(c.id)) ?? -1, good = foundFor(cx, c.id), why = good?.why[0]?.text
  if (nameOf(c).toLowerCase().includes(q)) return { at: -1, why }
  if (good) return { at, why }
  return (c.lastTitle ?? '').toLowerCase().includes(q) || n?.items.some((i) => i.text.toLowerCase().includes(q)) ? { at: 1e6 } : null
}
/** What is done with all that are ticked. */
function together(cx, all) {
  const on = all.filter((c) => cx.state.ticks?.has(c.id)), up = on.filter((c) => c.paused), down = on.filter((c) => !c.paused), rest = down.filter((c) => !c.awake)
  if (!on.length) return ''
  const act = async (l, step, words) => { if (cx.state.busy) return; cx.set({ busy: true }); const r = await many(l.map((c) => ({ creature: c.id, ...step })), words); if (r?.good.length) cx.state.ticks.clear(); cx.set({ busy: false }) }
  const b = (l, text, step, words) => (l.length ? html`<button type="button" class="btn" ?disabled=${!!cx.state.busy} onclick=${() => act(l, step, words)}>${text}${l.length === on.length ? '' : ` ${l.length}`}</button>` : '')
  return html`<div class="ewa" role="group" aria-label="All that are ticked"><b role="status">${on.length} ticked</b>${b(down, 'Pause', { do: 'pause' }, 'Paused')}${b(up, 'End the pause of', { do: 'resume' }, 'Off pause')}${b(rest, 'Wake', { do: 'wake-now' }, 'Waking up')}<a class="btn" href=${cx.href('daymany', { sub: on.map((c) => c.id).join() })}>Plan their day</a><button type="button" class="tx" onclick=${() => { cx.state.ticks.clear(); cx.draw() }}>Untick</button></div>`
}
const SHOW = [['all', 'Everyone', () => true], ['up', 'Awake', (c) => c.awake], ['zz', 'Asleep', (c) => !c.awake]]
function list(cx, all) {
  const s = cx.state, q = (s.find ?? '').trim().toLowerCase(), show = SHOW.find(([k]) => k === s.show) ?? SHOW[0], needs = new Map(rowsOf(house.needs).filter((r) => r.spent).map((r, i) => [String(r.id), { ...r, at: i }]))
  const by = new Map(q ? all.map((c) => [c.id, foundBy(cx, c, q, needs.get(String(c.id)))]) : []), ticks = (s.ticks ??= new Set())
  const k = q && s.skills?.q === (s.find ?? '').trim() ? s.skills : null, waits = q.length > 1 && !k, away = k?.unread ?? []
  const hit = all.filter((c) => show[2](c) && (!q || by.get(c.id))).sort((a, b) => (q ? by.get(a.id).at - by.get(b.id).at : 0) || (needs.get(String(a.id))?.at ?? 1e6) - (needs.get(String(b.id))?.at ?? 1e6))
  return html`<div class="ewl"><div class="ewt"><div class="sg" role="group" aria-label="Who">${SHOW.map(([k, t, is]) => html`<button type="button" class="ch" aria-pressed=${String(show[0] === k)} onclick=${() => cx.set({ show: k })}>${t} ${all.filter(is).length}</button>`)}</div><div class="tg"><a class="tx" href=${cx.href('team')}>Team</a><a class="tx" href=${cx.href('evolution')}>Bodies</a><a class="tx" href=${cx.href('daymany')}>Plan days</a><a class="tx" href=${cx.href('roles')}>Roles</a><a class="tx" href=${cx.href('birth')}>Wake one more</a></div></div>
<p class="sm ewf" role="status">${!q ? '' : waits ? 'Looking at what they can do.' : k?.failed ? 'What they can do can’t be looked at just now.' : `${k?.found.length ? 'Best first, by their jobs, tests and what they know.' : ''}${away.length ? ` ${away.map((x) => x.name ?? 'One').join(', ')} could not be looked at: ${away.length > 1 ? 'their computers don’t' : 'its computer doesn’t'} say what ${away.length > 1 ? 'they know' : 'it knows'}.` : ''}`}</p>
${hit.map((c) => { const n = needs.get(String(c.id)); return html`<div class="ewq" key=${c.id}><label class="ewx1"><input type="checkbox" aria-label=${`Tick ${nameOf(c)}`} ?checked=${ticks.has(c.id)} onchange=${(_e, i) => { if (i.checked) ticks.add(c.id); else ticks.delete(c.id); cx.draw() }}></label><button type="button" class=${`rw ewr${by.get(c.id)?.why ? ' why' : ''}`} data-cx="creature" data-id=${c.id} aria-pressed=${String(s.card === String(c.id))} onclick=${(e, b) => open(cx, c.id, null, b)}><span class="ewi">${creature(c, 30)}<b class="el">${nameOf(c)}</b></span><span class="sm ewh">${hereNow(c, stateOf(c))}</span><span class="el ewo">${by.get(c.id)?.why ?? (n ? html`<b>Needs you.</b> ${n.items[0].text}` : c.lastTitle ?? '')}</span></button></div>` })}
${hit.length || waits ? '' : html`<p class="ewp">${q ? 'Nobody has that name, did that lately or is good at it.' : 'Nobody just now.'}</p>`}${together(cx, all)}</div>`
}

const nobody = (cx) => html`${sky(isPhone() ? 300 : Math.round(Math.max(260, innerHeight * 0.5)), html`<svg class="ewy" viewBox="0 0 200 180" aria-hidden="true"><path d="M100 6c54 0 92 38 92 86s-34 82-92 82S8 140 8 92 46 6 100 6z"></path></svg>`, 'Nobody is here yet')}<div class="mainx ew0"><h1>Nobody lives here yet</h1><p class="sf">Here your agents work, alone or as a team, and you breed better ones from the best of them. Each has a life of its own.</p><div class="tg"><a class="btn pri" href=${cx.href('birth')}>Wake the first one</a><a class="btn" href=${cx.href('models')}>Connect an AI first</a></div></div>`

function find(cx, v) {
  const q = v.trim().toLowerCase(), hit = q && (living().find((c) => nameOf(c).toLowerCase().startsWith(q)) ?? living().find((c) => nameOf(c).toLowerCase().includes(q)))
  cx.state.find = v
  lookFor(cx, v)
  if (hit && cx.sub[0] !== 'list') { if (cx.state.card !== String(hit.id)) open(cx, hit.id, cx.state.heap?.spot(hit.id)); else cx.draw() } else cx.set({ card: null })
  cx.set({ lost: !!q && !hit })
}

export default {
  css: true, every: 15_000,
  async load(cx) { return { ties: await quiet(get('/chat/ties', cx.signal)) } },
  view(cx) {
    const all = living(), needs = house.needs, asList = cx.sub[0] === 'list', rest = needs ? needs.total - needs.creatures.length : 0, dark = unseenLine(needs)
    if (!all.length) return nobody(cx)
    const says = !needs ? '' : dark ? dark : needs.count ? (rest > 1 ? `The other ${rest} are fine.` : rest === 1 ? 'The other one is fine.' : '') : all.length === 1 ? `${nameOf(all[0])} is fine.` : `All ${needs.total} are fine.`
    return html`<div class="ewy_">${sky(0, '', 'The night they live in')}
<header class="ewh_"><div><h1>${needsHead(needs)}</h1><p>${!asList && cx.state.lost ? html`<span role="status">Nobody has that name. <a href=${cx.href('agents', { sub: 'list' })} onclick=${() => { cx.state.lost = false }}>Look for who is good at it</a></span>` : says}</p></div><div class="tg">${needs?.count ? html`<a class="btn pri" href=${cx.href('inbox')}>${needs.count === 1 ? 'Look at it' : 'Go through them'}</a>` : html`<a class="btn pri" href=${cx.href('jobs', { sub: 'new' })}>Give a job</a>`}<label class="vh" for="ewq">Find one</label><input id="ewq" class="fd" type="search" autocomplete="off" placeholder=${isPhone() ? 'Find' : 'Name or skill'} value=${cx.state.find ?? ''} oninput=${(e, i) => find(cx, i.value)}><a class="btn ewv" href=${cx.href('agents', asList ? {} : { sub: 'list' })}>${asList ? 'Picture' : 'List'}</a></div></header>
${asList ? list(cx, all) : html`<canvas class="ewk" key="heap" role="img" data-cx="creature" aria-label=${`All ${all.length} of them in one crowd. The list shows the same as text.`}></canvas>`}${cx.state.card ? card(cx) : ''}</div>`
  },
  turn(cx) { cx.state.card = null },
  drawn(cx) {
    if (!cx.state.esc) {
      // the card opens beside the picture without taking the focus, so Escape closes it from anywhere on the page
      cx.state.esc = (e) => { if (e.key === 'Escape' && cx.state.card && !e.defaultPrevented && (e.target === document.body || cx.el.contains(e.target))) shut(cx) }
      document.addEventListener('keydown', cx.state.esc)
    }
    // a card with much on it moves up as far as it has to
    const box = cx.el.querySelector('.ewc[style*="top"]'), low = box && box.parentElement.clientHeight - box.offsetHeight - 24
    if (box && box.offsetTop > low) box.style.top = `${Math.max(16, low)}px`
    const at = cx.el.querySelector('.ewk')
    if (cx.state.canvas !== at) { cx.state.heap?.stop(); cx.state.canvas = at; cx.state.heap = at && heap(at, { press: (id, spot) => open(cx, id, spot), away: () => shut(cx) }) }
    if (!at) return
    const marks = new Map(rowsOf(house.needs).filter((r) => r.spent).map((r) => [String(r.id), r.items[0]]))
    cx.state.heap.feed({ creatures: living().map((c) => ({ ...c, feels: moodOf(cx, c.id) })), nameOf, marks, ties: tiesOf(cx), chosen: cx.state.card, find: cx.state.find ?? '', low: isPhone() ? 20 : 78 })
  },
  leave(cx) { clearTimeout(asking); document.removeEventListener('keydown', cx.state.esc); cx.state.esc = null; cx.state.heap?.stop(); cx.state.heap = cx.state.canvas = null },
}
