// Agents: everyone who lives here on one page, as a list, a crowd, their bodies or their days; and the lives that are over
// (#/agents, #/agents/crowd, /bodies, /days, /ended). A press opens a card with all else about one of them.
import { get, of, patch } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { house, living, nameOf, stateOf } from '../lib/house.js'
import { bar, empty, hereNow, sky } from '../lib/parts.js'
import { dialog, did, icon, isPhone, pick } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { card, mendPlace, moodOf, open, shut, tiesOf } from './agents-card.js'
import { foundBy, lookFor, stopLooking } from './agents-find.js'
import { dayPaint, dayStrip, dayWords, kindOf, slotsOf } from './day-paint.js'
import { heap } from './everyone-heap.js'
import { bodyOf } from './evolution.js'
import { groupBox } from './group-box.js'
import { many, rowsOf } from './home-needs.js'
import { lifeRow, moreOf } from './lives.js'
import { listed, quiet, waiting, worksOf } from './team-parts.js'

const VIEWS = [['list', 'List', 'M4 5h12M4 10h12M4 15h12'], ['crowd', 'Crowd', 'people'], ['bodies', 'Bodies', 'star'], ['days', 'Days', 'day']]
const viewOf = (cx) => (['crowd', 'bodies', 'days', 'ended'].includes(cx.sub[0]) ? cx.sub[0] : 'list')
const to = (cx, v) => cx.href('agents', v === 'list' ? {} : { sub: v })
const same = (a, b) => String(a) === String(b)
const all = () => house.creatures.filter((c) => c.alive || c.birth)
const needing = () => new Map(rowsOf(house.needs).filter((r) => r.spent).map((r, i) => [String(r.id), { ...r, at: i }]))

// ---- which of them
const WHICH = [['all', 'All', () => true], ['up', 'Awake', (c) => c.awake], ['need', 'Need you', (c, needs) => needs.has(String(c.id))]]
const groupsOf = (cx) => cx.data?.groups ?? []
const isIn = (g, c) => g.members.some((m) => same(m.id, c.id))
/** Those that are shown now, and what was found about them when something is looked for. */
function chosen(cx, needs) {
  const s = cx.state, q = (s.find ?? '').trim().toLowerCase(), which = WHICH.find(([k]) => k === s.which) ?? WHICH[0], g = groupsOf(cx).find((x) => x.id === s.group)
  const by = new Map(q ? all().map((c) => [c.id, foundBy(cx, c, q, needs.get(String(c.id)))]) : [])
  const urgent = (c) => needs.get(String(c.id))?.at ?? 1e6
  const list = all().filter((c) => which[2](c, needs) && (s.group === 'none' ? !groupsOf(cx).some((x) => isIn(x, c)) : !g || isIn(g, c)) && (!q || by.get(c.id)))
  return { q, by, list: list.sort((a, b) => (q ? by.get(a.id).at - by.get(b.id).at : 0) || urgent(a) - urgent(b)) }
}

function top(cx, view, needs) {
  const l = all(), up = l.filter((c) => c.awake).length, n = house.needs?.count ?? 0, over = house.creatures.length - l.length, s = cx.state
  const which = (k) => { cx.state.which = k; if (view === 'ended') cx.go('agents'); else cx.set({ card: null }) }
  return html`<header class="agh"><div><h1>Agents</h1><p>${l.length === 1 ? 'One lives here.' : `${l.length} live here.`} ${up === 0 ? 'All rest' : `${up} ${up === 1 ? 'is' : 'are'} awake`}${n ? html`, <a href=${cx.href('inbox')}>${n === 1 ? 'one needs you' : `${n} need you`}</a>` : ''}.</p></div><div class="tg">${living().length > 1 ? html`<a class="btn" href=${cx.href('mix')}>${icon('mix')}Breed two</a>` : ''}<a class="btn pri" href=${cx.href('birth')}>${icon('plus')}New agent</a></div></header>
<div class="agt"><label class="vh" for="ewq">Find one</label><input id="ewq" class="fd" type="search" autocomplete="off" placeholder="Name, skill or work" value=${s.find ?? ''} oninput=${(_e, i) => find(cx, i.value)}>
<div class="sg" role="group" aria-label="Which ones">${WHICH.map(([k, t, is]) => html`<button type="button" class="ch" aria-pressed=${String(view !== 'ended' && (s.which ?? 'all') === k)} onclick=${() => which(k)}>${t} ${l.filter((c) => is(c, needs)).length}</button>`)}${over ? html`<a class="ch" href=${to(cx, 'ended')} aria-current=${view === 'ended' ? 'page' : null}>Ended ${over}</a>` : ''}</div>
${isPhone() ? pick({ value: view, label: 'Show as', options: [...VIEWS.map(([value, label]) => ({ value, label })), ...(view === 'ended' ? [{ value: 'ended', label: 'Ended' }] : [])], onchange: (v) => cx.go('agents', v === 'list' ? {} : { sub: v }) }) : html`<nav class="sg agv" aria-label="Show as">${VIEWS.map(([k, t, pic]) => html`<a class="ch" href=${to(cx, k)} aria-current=${view === k ? 'page' : null}>${icon(pic, 18)}<span>${t}</span></a>`)}</nav>`}</div>`
}
function find(cx, v) {
  cx.state.find = v
  lookFor(cx, v)
  if (viewOf(cx) === 'ended') cx.go('agents'); else cx.set({ card: null })
}

/** The groups: beside the list, or as one field on a phone. */
function groups(cx) {
  const l = groupsOf(cx), s = cx.state, here = all(), none = here.filter((c) => !l.some((g) => isIn(g, c))).length, g = l.find((x) => x.id === s.group)
  if (!l.length && here.length < 6) return ''
  const items = [['', 'All', here.length], ...l.map((x) => [x.id, x.name, here.filter((c) => isIn(x, c)).length]), ...(l.length && none ? [['none', 'In no group', none]] : [])]
  const set = (id) => cx.set({ group: id || null, card: null }), change = g ? html`<button type="button" class="tx" onclick=${() => groupBox(cx, g)}>Change this group</button>` : '', add = html`<button type="button" class="tx" onclick=${() => groupBox(cx, null)}>${icon('plus', 18)}New group</button>`
  if (isPhone()) return html`<div class="agg">${l.length ? pick({ value: s.group ?? '', label: 'Group', options: items.map(([value, name, n]) => ({ value, label: `${name} ${n}` })), onchange: set }) : ''}${change || add}</div>`
  return html`<div class="agg" role="group" aria-label="Groups">${items.map(([id, name, n]) => html`<button type="button" key=${`g${id}`} class="agi" aria-pressed=${String((s.group ?? '') === id)} onclick=${() => set(id)}><span class="el">${name}</span><span class="sm">${n}</span></button>`)}${change}${add}</div>`
}

// ---- the list
function row(cx, c, needs, why) {
  const s = cx.state, now = cx.data.works.get(c.id), goal = now?.goals?.find((g) => g.status === 'active'), need = needs.get(String(c.id))?.items[0], state = stateOf(c), day = now?.day, slots = day && slotsOf(day.parts), planned = slots?.some((x) => kindOf(x) !== 'anything')
  const work = why ?? goal?.text ?? c.lastTitle ?? ''
  return html`<div class=${`agr${why ? ' why' : ''}`} key=${c.id} data-cx="creature" data-id=${c.id}><label class="agk"><input type="checkbox" aria-label=${`Tick ${nameOf(c)}`} ?checked=${s.ticks.has(c.id)} onchange=${(_e, i) => { if (i.checked) s.ticks.add(c.id); else s.ticks.delete(c.id); cx.draw() }}></label>
<button type="button" class="ewr" aria-pressed=${String(same(s.card, c.id))} onclick=${(_e, b) => open(cx, c.id, null, b)}>${creature(c, 38, { awake: state.is === 'awake' })}<span class="agn"><b class="el">${nameOf(c)}</b><span class="sm el">${hereNow(c, state)}</span></span><span class="agw"><span class=${why ? '' : 'el'}>${work}</span>${goal?.progress?.total && !why ? bar(goal.progress.done / goal.progress.total, `${goal.progress.done} of ${goal.progress.total} steps done`) : ''}</span><span class="agq">${need ? html`${icon(need.tone === 'acc' ? 'talk' : 'ask', 18)}<span class="el"><span class="vh">Needs you. </span>${need.text}</span>` : ''}</span><span class="dk agd">${!day ? '' : day.onCall ? html`<span class="sm">On call</span>` : planned ? html`${dayStrip(slots)}<span class="vh">Its day: ${dayWords(slots)}</span>` : ''}</span></button></div>`
}
const kept = () => { try { return new Set(JSON.parse(localStorage.getItem('agents-shut') ?? '[]')) } catch { return new Set() } }
function list(cx, needs, { q, by, list: hit }) {
  const s = cx.state, gs = groupsOf(cx), k = q && s.skills?.q === (s.find ?? '').trim() ? s.skills : null, waits = q.length > 1 && !k, away = k?.unread ?? []
  const says = !q ? '' : waits ? 'Looking at what they can do.' : k?.failed ? 'What they can do can’t be looked at just now.' : `${k?.found.length ? 'Best first, by their jobs, tests and what they know.' : ''}${away.length ? ` ${listed(away.map((x) => x.name ?? 'One'))} could not be looked at: ${away.length > 1 ? 'their computers don’t' : 'its computer doesn’t'} say what ${away.length > 1 ? 'they know' : 'it knows'}.` : ''}`
  const one = (c) => row(cx, c, needs, by.get(c.id)?.why)
  s.shut ??= kept()
  const flip = (id) => { if (s.shut.has(id)) s.shut.delete(id); else s.shut.add(id); try { localStorage.setItem('agents-shut', JSON.stringify([...s.shut])) } catch { /* private window */ } cx.draw() }
  const part = (id, name, l) => { const shut = s.shut.has(id), n = l.filter((c) => needs.has(String(c.id))).length; return l.length ? html`<section key=${`p${id}`}><h2><button type="button" class="ags" aria-expanded=${String(!shut)} onclick=${() => flip(id)}>${icon(shut ? 'next' : 'M5 8l5 5 5-5', 16)}${name} <span class="sm">${l.length}</span>${shut && n ? html`<span class="agu">${n === 1 ? 'one needs you' : `${n} need you`}</span>` : ''}</button></h2>${shut ? '' : l.map(one)}</section>` : '' }
  // one who is in two groups stands in the first
  const left = new Set(hit), take = (g) => { const l = hit.filter((c) => left.has(c) && isIn(g, c)); for (const c of l) left.delete(c); return l }
  const body = q || s.group || !gs.length ? hit.map(one) : [...gs.map((g) => part(g.id, g.name, take(g))), part('none', 'In no group', [...left])]
  return html`<p class="sm agf" role="status">${says}</p>${body}${hit.length || waits ? '' : html`<p class="ewp">${q ? 'Nobody has that name, did that lately or is good at it.' : 'Nobody just now.'}</p>`}${together(cx)}`
}
/** What is done with all that are ticked. */
function together(cx) {
  const s = cx.state, on = living().filter((c) => s.ticks.has(c.id)), up = on.filter((c) => c.paused), down = on.filter((c) => !c.paused), rest = down.filter((c) => !c.awake)
  if (!on.length) return ''
  const act = async (l, step, words) => { if (s.busy) return; cx.set({ busy: true }); const r = await many(l.map((c) => ({ creature: c.id, ...step })), words); if (r?.good.length) s.ticks.clear(); cx.set({ busy: false }) }
  const b = (l, text, step, words) => (l.length ? html`<button type="button" class="btn" ?disabled=${!!s.busy} onclick=${() => act(l, step, words)}>${text}${l.length === on.length ? '' : ` ${l.length}`}</button>` : '')
  return html`<div class="ewa" role="group" aria-label="All that are ticked"><b role="status">${on.length} ticked</b>${on.length === 1 ? html`<a class="btn" href=${cx.href('jobs', { sub: ['new', on[0].id] })}>Give a job</a>` : ''}<a class="btn" href=${cx.href('daymany', { sub: on.map((c) => c.id).join() })}>Plan their day</a>${on.some((c) => !c.host) ? html`<button type="button" class="btn" onclick=${() => toGroup(cx, on.filter((c) => !c.host))}>Put in a group</button>` : ''}${b(down, 'Pause', { do: 'pause' }, 'Paused')}${b(up, 'End the pause of', { do: 'resume' }, 'Off pause')}${b(rest, 'Wake', { do: 'wake-now' }, 'Waking up')}<button type="button" class="tx" onclick=${() => { s.ticks.clear(); cx.draw() }}>Untick</button></div>`
}
async function toGroup(cx, on) {
  const l = groupsOf(cx), first = on.map((c) => ({ id: c.id }))
  const g = l.length ? await dialog({ label: 'Put in a group', view: (close) => html`<h2 class="dlh">Into which group?</h2><div class="agp">${l.map((x) => html`<button type="button" class="btn" onclick=${() => close(x)}>${x.name}</button>`)}<button type="button" class="btn" onclick=${() => close('new')}>${icon('plus', 18)}New group</button></div><div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Not now</button></div>` }) : 'new'
  if (!g) return
  const ok = g === 'new' ? await groupBox(cx, null, first) : await did(() => patch(`/groups/${g.id}`, { members: [...new Set([...g.members.map((m) => m.id), ...first.map((m) => m.id)])] }), `They are in ${g.name} now.`)
  if (ok) { cx.state.ticks.clear(); await cx.reload() }
}

// ---- the other ways to see them
const crowd = (cx) => html`<div class="agc">${sky(0, '', 'The night they live in')}<canvas class="ewk" key="heap" role="img" data-cx="creature" aria-label=${`All ${living().length} of them in one crowd. The list shows the same as text.`}></canvas>${cx.state.card ? card(cx) : ''}</div>`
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
    if (s.view !== view) { s.view = view; s.card = null }
    const head = top(cx, view, needs), ready = cx.data?.view === view
    if (view === 'crowd') return html`<div class="ag wide">${head}${crowd(cx)}</div>`
    const now = chosen(cx, needs), body = !ready ? waiting() : view === 'list' ? list(cx, needs, now) : view === 'bodies' ? bodies(cx, now.list) : view === 'days' ? days(cx, now.list) : ended(cx)
    return html`<div class="ag">${head}<div class=${`agb${s.card ? ' s' : ''}`}>${view === 'ended' ? '' : groups(cx)}<div class="agm">${body}</div>${s.card ? card(cx) : ''}</div></div>`
  },
  drawn(cx) {
    const s = cx.state
    if (!s.esc) {
      // the card opens beside the others without taking the focus, so Escape closes it from anywhere on the page
      s.esc = (e) => { if (e.key === 'Escape' && s.card && !e.defaultPrevented && (e.target === document.body || cx.el.contains(e.target))) shut(cx) }
      document.addEventListener('keydown', s.esc)
    }
    mendPlace(cx)
    const at = cx.el.querySelector('.ewk')
    if (s.canvas !== at) { s.heap?.stop(); s.canvas = at; s.heap = at && heap(at, { press: (id, spot) => open(cx, id, spot), away: () => shut(cx) }) }
    if (!at) return
    const marks = new Map([...needing()].map(([id, r]) => [id, r.items[0]])), hit = new Set(chosen(cx, needing()).list.map((c) => c.id))
    s.heap.feed({ creatures: living().map((c) => ({ ...c, feels: moodOf(cx, c.id) })), nameOf, marks, ties: tiesOf(cx), chosen: s.card, find: hit.size === 1 ? nameOf(living().find((c) => hit.has(c.id)) ?? {}) : s.find ?? '', low: isPhone() ? 20 : 78 })
  },
  leave(cx) { stopLooking(); document.removeEventListener('keydown', cx.state.esc); cx.state.esc = null; cx.state.heap?.stop(); cx.state.heap = cx.state.canvas = null },
}
