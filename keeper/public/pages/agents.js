// Agents: everyone who lives here on one page. The living crowd stands on top, each group in its place; below it the same ones
// as a list, their days or their bodies, and the lives that are over (#/agents, /days, /bodies, /ended). A press opens a card.
import { get, of, patch } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, house, living, nameOf, stateOf } from '../lib/house.js'
import { bar, empty, hereNow, sky } from '../lib/parts.js'
import { dialog, did, icon, isPhone } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { card, moodOf, open, shut, tiesOf } from './agents-card.js'
import { foundBy, lookFor, stopLooking } from './agents-find.js'
import { dayPaint } from './day-paint.js'
import { heap } from './everyone-heap.js'
import { bodyOf } from './evolution.js'
import { groupBox } from './group-box.js'
import { many, rowsOf } from './home-needs.js'
import { lifeRow, moreOf } from './lives.js'
import { listed, quiet, waiting, worksOf } from './team-parts.js'

const VIEWS = [['list', 'Now'], ['days', 'Days'], ['bodies', 'Bodies']]
const viewOf = (cx) => (['bodies', 'days', 'ended'].includes(cx.sub[0]) ? cx.sub[0] : 'list')
const to = (cx, v) => cx.href('agents', v === 'list' ? {} : { sub: v })
const same = (a, b) => String(a) === String(b)
const all = () => house.creatures.filter((c) => c.alive || c.birth)
const needing = () => new Map(rowsOf(house.needs).filter((r) => r.spent).map((r, i) => [String(r.id), { ...r, at: i }]))

// ---- which of them
const groupsOf = (cx) => cx.data?.groups ?? []
const isIn = (g, c) => g.members.some((m) => same(m.id, c.id))
/** Those that are shown now, and what was found about them when something is looked for. */
function chosen(cx, needs) {
  const s = cx.state, q = (s.find ?? '').trim().toLowerCase(), g = groupsOf(cx).find((x) => x.id === s.group)
  const by = new Map(q ? all().map((c) => [c.id, foundBy(cx, c, q, needs.get(String(c.id)))]) : [])
  const urgent = (c) => needs.get(String(c.id))?.at ?? 1e6
  const list = all().filter((c) => (s.group === 'none' ? !groupsOf(cx).some((x) => isIn(x, c)) : !g || isIn(g, c)) && (!q || by.get(c.id)))
  return { q, by, list: list.sort((a, b) => (q ? by.get(a.id).at - by.get(b.id).at : 0) || urgent(a) - urgent(b)) }
}

/** The groups as they stand in the crowd: [{id, name, n, ids, mid, wide}], the last two as parts of its width. One who is in two stands in the first. None at all without groups. */
function places(cx) {
  const l = groupsOf(cx), here = all(), left = new Set(here), out = []
  if (!l.length) return out
  for (const g of l) { const m = here.filter((c) => left.has(c) && isIn(g, c)); for (const c of m) left.delete(c); if (here.some((c) => isIn(g, c))) out.push({ id: g.id, name: g.name, n: here.filter((c) => isIn(g, c)).length, ids: m.map((c) => String(c.id)) }) }
  if (left.size) out.push({ id: 'none', name: 'No group', n: left.size, ids: [...left].map((c) => String(c.id)) })
  // the more there are, the wider their place
  const sum = out.reduce((n, g) => n + (g.wide = 1 + Math.sqrt(g.ids.length)), 0)
  let from = 0
  for (const g of out) { g.wide /= sum; g.mid = from + g.wide / 2; from += g.wide }
  return out
}
/** Whether each group has its own place in the crowd: not on a phone, and not when there are too many to stand beside each other. */
const apart = (l) => l.length > 1 && !isPhone() && innerWidth / l.length > 150

function top(cx, view, needs) {
  const l = all(), up = l.filter((c) => c.awake).length, n = house.needs?.count ?? 0, s = cx.state, gs = places(cx), wide = apart(gs), small = view !== 'list'
  const set = (id) => cx.set({ group: s.group === id ? null : id, card: null })
  const add = l.length > 5 ? html`<button type="button" class="agi" onclick=${() => groupBox(cx, null)}>${icon('plus', 18)}Group</button>` : ''
  const names = gs.map((g) => html`<span key=${`g${g.id}`} style=${wide ? `flex-grow:${g.wide.toFixed(4)}` : null}><button type="button" class="agi" aria-pressed=${String(s.group === g.id)} onclick=${() => set(g.id)}><span class="el">${g.name}</span> ${g.n}</button></span>`)
  return html`<section class=${`agc${small ? ' low' : ''}${l.length < 6 ? ' few' : ''}`} aria-label="All of them">${sky(0, '', 'The night they live in')}<canvas class="ewk" key="heap" role="img" data-cx="creature" aria-label=${`All ${living().length} of them in one crowd. The list below shows the same as text.`}></canvas>
<header class="agh"><div><h1>Agents</h1><p>${l.length === 1 ? 'One agent' : `${l.length} agents`}, ${up === 0 ? 'all rest' : `${up} awake`}${n ? html`, <a href=${cx.href('inbox')}>${n === 1 ? 'one needs you' : `${n} need you`}</a>` : ''}</p></div><label class="vh" for="ewq">Find one</label><input id="ewq" class="fd" type="search" autocomplete="off" placeholder="Name, skill or work" value=${s.find ?? ''} oninput=${(_e, i) => find(cx, i.value)}>${living().length > 1 ? html`<a class="btn agx" href=${cx.href('mix')}>${icon('mix')}Breed two</a>` : ''}<a class="btn pri" href=${cx.href('birth')} aria-label="New agent">${icon('plus')}<span>New agent</span></a></header>
${wide ? html`<div class="agn_" role="group" aria-label="Groups">${names}</div>` : ''}</section>${!wide && gs.length ? html`<div class="agn_ row" role="group" aria-label="Groups">${names}${add}</div>` : ''}`
}
function find(cx, v) {
  cx.state.find = v
  lookFor(cx, v)
  if (viewOf(cx) === 'ended') cx.go('agents'); else cx.set({ card: null })
}

/** Over the list: which of them it shows, how, and choosing several. */
function listHead(cx, view) {
  const s = cx.state, g = groupsOf(cx).find((x) => x.id === s.group), q = (s.find ?? '').trim(), n = all().length
  return html`<div class="agt"><h2>${view === 'ended' ? 'Lives that are over' : s.group === 'none' ? 'In no group' : g ? g.name : q ? 'Found' : 'Everyone'}</h2>${g ? html`<button type="button" class="tx" onclick=${() => groupBox(cx, g)}>Change this group</button>` : n > 5 && view === 'list' && !isPhone() ? html`<button type="button" class="tx" onclick=${() => groupBox(cx, null)}>${icon('plus', 18)}New group</button>` : ''}<span class="agsp"></span>
<nav class="sg" aria-label="Show">${VIEWS.map(([k, t]) => html`<a class="ch" href=${to(cx, k)} aria-current=${view === k ? 'page' : null}>${t}</a>`)}</nav>${view === 'list' && n > 1 ? html`<button type="button" class="btn agv" aria-pressed=${String(!!s.several)} onclick=${() => { if (s.several) s.ticks.clear(); cx.set({ several: !s.several, card: null }) }}>${isPhone() ? icon('check', 20) : ''}<span class=${isPhone() ? 'vh' : ''}>Choose several</span></button>` : ''}</div>`
}

// ---- the list
function row(cx, c, needs, why) {
  const s = cx.state, now = cx.data.works.get(c.id), goal = now?.goals?.find((g) => g.status === 'active'), need = needs.get(String(c.id))?.items[0], state = stateOf(c), on = s.ticks.has(c.id)
  const tick = () => { if (on) s.ticks.delete(c.id); else s.ticks.add(c.id); cx.draw() }
  return html`<li key=${c.id} class=${why ? 'why' : ''}><button type="button" class="ewr" data-cx="creature" data-id=${c.id} role=${s.several ? 'checkbox' : null} aria-checked=${s.several ? String(on) : null} aria-pressed=${s.several ? null : String(same(s.card, c.id))} onclick=${(_e, b) => (s.several ? tick() : open(cx, c.id, b))}>${s.several ? html`<span class=${`agk${on ? ' on' : ''}`}>${on ? icon('check', 18) : ''}</span>` : ''}${creature(c, 46, { awake: state.is === 'awake' })}<span class="agn"><b class="el">${nameOf(c)}</b>${need && !why ? html`<span class=${`el ${need.tone}`}><span class="vh">Needs you. </span>${need.text}</span>` : html`<span class=${why ? '' : 'el'}>${why ?? goal?.text ?? c.lastTitle ?? hereNow(c, state)}</span>`}</span>${goal?.progress?.total && !why && !need ? bar(goal.progress.done / goal.progress.total, `${goal.progress.done} of ${goal.progress.total} steps done`) : ''}</button></li>`
}
function list(cx, needs, { q, by, list: hit }) {
  const s = cx.state, k = q && s.skills?.q === (s.find ?? '').trim() ? s.skills : null, waits = q.length > 1 && !k, away = k?.unread ?? []
  const says = !q ? '' : waits ? 'Looking at what they can do.' : k?.failed ? 'What they can do can’t be looked at just now.' : `${k?.found.length ? 'Best first, by their jobs, tests and what they know.' : ''}${away.length ? ` ${listed(away.map((x) => x.name ?? 'One'))} could not be looked at: ${away.length > 1 ? 'their computers don’t' : 'its computer doesn’t'} say what ${away.length > 1 ? 'they know' : 'it knows'}.` : ''}`
  const over = house.creatures.length - all().length
  return html`<p class="sm agf" role="status">${says}</p>${hit.length ? html`<ul class="agr" aria-label="Agents">${hit.map((c) => row(cx, c, needs, by.get(c.id)?.why))}</ul>` : waits ? '' : html`<p class="ewp">${q ? 'Nobody has that name, did that lately or is good at it.' : 'Nobody just now.'}</p>`}${over && !q && !s.group ? html`<a class="tx ago" href=${to(cx, 'ended')}>${over === 1 ? 'One life is over' : `${over} lives are over`}</a>` : ''}${together(cx)}`
}
/** What is done with all that are ticked. */
function together(cx) {
  const s = cx.state, on = living().filter((c) => s.ticks.has(c.id)), up = on.filter((c) => c.paused), down = on.filter((c) => !c.paused), rest = down.filter((c) => !c.awake)
  if (!on.length) return ''
  const act = async (l, step, words) => { if (s.busy) return; cx.set({ busy: true }); const r = await many(l.map((c) => ({ creature: c.id, ...step })), words); if (r?.good.length) { s.ticks.clear(); s.several = false } cx.set({ busy: false }) }
  const b = (l, text, step, words) => (l.length ? html`<button type="button" class="btn" ?disabled=${!!s.busy} onclick=${() => act(l, step, words)}>${text}${l.length === on.length ? '' : ` ${l.length}`}</button>` : '')
  return html`<div class="ewa" role="group" aria-label="All that are chosen"><b role="status">${on.length} chosen</b><a class="btn" href=${cx.href('work', { sub: ['new', on.map((c) => c.id).join()] })}>Give a job</a><a class="btn" href=${cx.href('daymany', { sub: on.map((c) => c.id).join() })}>Plan their day</a>${on.some((c) => !c.host) ? html`<button type="button" class="btn" onclick=${() => toGroup(cx, on.filter((c) => !c.host))}>Put in a group</button>` : ''}${b(down, 'Pause', { do: 'pause' }, 'Paused')}${b(up, 'End the pause of', { do: 'resume' }, 'Off pause')}${b(rest, 'Wake', { do: 'wake-now' }, 'Waking up')}<button type="button" class="tx" onclick=${() => { s.ticks.clear(); cx.set({ several: false }) }}>Stop</button></div>`
}
async function toGroup(cx, on) {
  const l = groupsOf(cx), first = on.map((c) => ({ id: c.id }))
  const g = l.length ? await dialog({ label: 'Put in a group', view: (close) => html`<h2 class="dlh">Into which group?</h2><div class="agp">${l.map((x) => html`<button type="button" class="btn" onclick=${() => close(x)}>${x.name}</button>`)}<button type="button" class="btn" onclick=${() => close('new')}>${icon('plus', 18)}New group</button></div><div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Not now</button></div>` }) : 'new'
  if (!g) return
  const ok = g === 'new' ? await groupBox(cx, null, first) : await did(() => patch(`/groups/${g.id}`, { members: [...new Set([...g.members.map((m) => m.id), ...first.map((m) => m.id)])] }), `They are in ${g.name} now.`)
  if (ok) { cx.state.ticks.clear(); cx.state.several = false; await cx.reload() }
}

// ---- the other ways to see them
const bodies = (cx, l) => html`<div class="tg agl"><span class="sm">They grow into what they do.</span><a class="tx" href=${cx.href('evolution', { sub: 'rules' })}>How it decides</a></div>${l.length ? html`<div class="evs">${l.map((c) => bodyOf(cx, c, cx.data.bodies))}</div>` : html`<p class="ewp">Nobody just now.</p>`}`
function days(cx, l) {
  const read = l.filter((c) => cx.data.settings.get(c.id)), lost = l.filter((c) => c.alive && !cx.data.settings.get(c.id))
  const items = read.map((c) => ({ c, settings: cx.data.settings.get(c.id).settings, zone: cx.data.settings.get(c.id).timeZone, lock: cx.data.works.get(c.id)?.lock ?? null }))
  return html`<div class="tg agl"><span class="sm">Draw over the hours, or put one on call. It counts from their next wake.</span>${items.length > 1 ? html`<a class="tx" href=${cx.href('daymany')}>Give one day to many</a>` : ''}</div>
${items.length ? dayPaint(cx, items) : empty('No days to plan', lost.length ? 'What their hours are for can’t be read now.' : 'Nobody just now.')}${lost.length && items.length ? html`<p class="sm">${`The day of ${listed(lost.map(nameOf))} can’t be read now.`}</p>` : ''}`
}
const ended = (cx) => { const l = cx.data.people.filter((p) => p.died).sort((a, b) => b.died - a.died); return html`<p class="sm agf">A life that has ended can still be looked at, and it can begin again in someone new.</p>${l.length ? l.map((p) => lifeRow(cx, p)) : html`<p class="ewp">No life has ended yet.</p>`}` }

const nobody = (cx) => html`${sky(isPhone() ? 300 : Math.round(Math.max(260, innerHeight * 0.5)), html`<svg class="ewy" viewBox="0 0 200 180" aria-hidden="true"><path d="M100 6c54 0 92 38 92 86s-34 82-92 82S8 140 8 92 46 6 100 6z"></path></svg>`, 'Nobody is here yet')}<div class="mainx ew0"><h1>Nobody lives here yet</h1><p class="sf">Here your agents work, alone or as a team, and you breed better ones from the best of them. Each has a life of its own.</p><div class="tg"><a class="btn pri" href=${cx.href('birth')}>Wake the first one</a><a class="btn" href=${cx.href('models')}>Connect an AI first</a></div>${house.creatures.length ? html`<a class="tx" href=${cx.href('lives')}>Look back at the lives that are over</a>` : ''}</div>`

export default {
  css: true, every: 15_000,
  async load(cx) {
    const view = viewOf(cx), l = living(), g = (path) => quiet(get(path, cx.signal)), was = cx.data ?? {}
    const [ties, works, roles, more] = await Promise.all([g('/chat/ties'), worksOf(l, cx.signal), g('/roles'),
      view === 'bodies' ? get('/society/evolution', cx.signal) : view === 'days' ? Promise.all(l.map(async (c) => [c.id, await quiet(of(c.id).get('/settings', cx.signal))])) : view === 'ended' ? get('/family', cx.signal) : null])
    const d = { view, ties, works, groups: roles?.groups ?? was.groups ?? [], lives: was.lives }
    if (view === 'bodies') d.bodies = { rules: more.rules, by: new Map(more.creatures.map((x) => [String(x.creatureId), x.evolution])), locks: new Map([...works].map(([id, x]) => [String(id), x.lock])) }
    if (view === 'days') d.settings = new Map(more)
    if (view === 'ended') { d.people = more.people; cx.data = d; void moreOf(cx, d.people.filter((p) => p.died)) }
    return d
  },
  view(cx) {
    const s = cx.state, view = viewOf(cx), needs = needing()
    if (!all().length && view !== 'ended') return nobody(cx)
    s.ticks ??= new Set()
    if (s.view !== view) { s.view = view; s.card = null; s.several = false; s.ticks.clear() }
    const now = chosen(cx, needs), ready = cx.data?.view === view, body = !ready ? waiting() : view === 'list' ? list(cx, needs, now) : view === 'bodies' ? bodies(cx, now.list) : view === 'days' ? days(cx, now.list) : ended(cx)
    return html`<div class="ag">${top(cx, view, needs)}${s.card ? card(cx) : ''}<div class="agm">${listHead(cx, view)}${body}</div></div>`
  },
  drawn(cx) {
    const s = cx.state
    if (!s.esc) {
      // the card opens beside the others without taking the focus, so Escape closes it from anywhere on the page
      s.esc = (e) => { if (e.key === 'Escape' && s.card && !e.defaultPrevented && (e.target === document.body || cx.el.contains(e.target))) shut(cx) }
      document.addEventListener('keydown', s.esc)
    }
    const at = cx.el.querySelector('.ewk')
    if (s.canvas !== at) { s.heap?.stop(); s.canvas = at; s.heap = at && heap(at, { press: (id) => (s.several ? (s.ticks.has(byId(id)?.id) ? s.ticks.delete(byId(id).id) : s.ticks.add(byId(id).id), cx.draw()) : open(cx, id)), away: () => shut(cx) }) }
    if (!at) return
    const needs = needing(), marks = new Map([...needs].map(([id, r]) => [id, r.items[0]])), gs = places(cx), now = chosen(cx, needs)
    const homes = apart(gs) ? new Map(gs.flatMap((g) => g.ids.map((id) => [id, [g.mid, g.wide]]))) : null
    const hit = s.several && s.ticks.size ? new Set([...s.ticks].map(String)) : now.q || s.group ? new Set(now.list.map((c) => String(c.id))) : null
    s.heap.feed({ creatures: living().map((c) => ({ ...c, feels: moodOf(cx, c.id) })), nameOf, marks, ties: tiesOf(cx), chosen: s.card, hit, homes, low: homes ? 62 : isPhone() ? 16 : 26 })
  },
  leave(cx) { stopLooking(); document.removeEventListener('keydown', cx.state.esc); cx.state.esc = null; cx.state.heap?.stop(); cx.state.heap = cx.state.canvas = null },
}
