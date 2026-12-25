// Who may do what (#/access): one grid. Everyone, the groups and the agents go down; boards, Talk, connections and the other
// agents go across. A square says yes, ask first or never; one that is not set follows the group or everyone. The panel
// beside it sets single boards, rooms or connections apart, also when there are very many.
import { get, put } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, nameOf } from '../lib/house.js'
import { did } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { frame } from './app-frame.js'

const pic = (d, size = 20, cls = '') => html`<svg class=${`aci ${cls}`} width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${d}/></svg>`
const RING = 'M12 3a9 9 0 1 0 .01 0'
const PICS = {
  yes: `${RING}M8 12.5l2.800 2.800L16 9.500`, ask: `${RING}M9.600 9.500a2.500 2.500 0 1 1 3.600 2.300c-.8.4-1.200 1-1.200 1.900M12 17h.01`, no: `${RING}M6 6l12 12`,
  look: 'M2.500 12s3.500-6.500 9.500-6.500 9.500 6.500 9.500 6.500-3.500 6.500-9.500 6.500S2.500 12 2.500 12zM12 9.200a2.800 2.800 0 1 0 .01 0', help: 'M12 21s-7.500-4.600-7.500-10.200A4.300 4.300 0 0 1 12 8a4.300 4.300 0 0 1 7.500 2.800C19.500 16.400 12 21 12 21z', manage: 'M12 3l7.500 3v5.500c0 4.600-3.200 8-7.500 9.500-4.300-1.500-7.500-4.900-7.500-9.500V6zM9 12l2.200 2.200 4-4.200',
  whiteboards: 'M4 5h16v11H4zM8 20l4-4 4 4M8 9h5M8 12h8',
  boards: 'M6.500 4h11a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3h-11a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM8 9h8M8 13h5', talk: 'M20.500 11.500a8 8 0 0 1-11.800 7L4 20l1.400-4.300a8 8 0 1 1 15.100-4.200z', connections: 'M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0zM12 16v5',
  agents: 'M9 5.500a3.500 3.500 0 1 0 .01 0M2.500 19.500c.6-3.300 3.200-5 6.500-5s5.900 1.700 6.500 5M17.500 5.500a2.500 2.500 0 1 0 .01 0M17.500 13.500c2.200.2 3.700 1.500 4.200 3.800',
  back: 'M4 9h10a5 5 0 0 1 0 10h-3M8 5L4 9l4 4', code: 'M9 8l-4 4 4 4M15 8l4 4-4 4', find: 'M11 4.500a6.500 6.500 0 1 0 .01 0M16 16l4.500 4.500',
}
const COLS = [
  { id: 'boards', name: 'Boards', one: 'board', many: 'boards', may: 'read and post on', asks: 'posting on or founding' },
  { id: 'talk', name: 'Talk', one: 'room', many: 'rooms', may: 'read and write in', asks: 'writing in' },
  { id: 'whiteboards', name: 'Whiteboards', one: 'whiteboard', many: 'whiteboards', may: 'put things on and comment on', asks: 'changing, commenting on or making' },
  { id: 'connections', name: 'Connections', one: 'connection', many: 'connections', may: 'use', asks: 'using' },
  { id: 'agents', name: 'Other agents' },
]
const WORD = { yes: 'Yes', ask: 'Asks first', no: 'Never', look: 'Looks', help: 'Helps', manage: 'Manages' }
const LEVELS = [['no', 'Nothing', 'It keeps to its own work.'], ['look', 'Look', 'See how the others are and what they do.'], ['help', 'Help', 'Also wake them, remind them and pause them.'], ['manage', 'Manage', 'Also set their limits, their model and what they may reach.']]
const TRI = ['yes', 'ask', 'no']
const keyOf = (to) => ('group' in to ? `g${to.group}` : `a${to.creature}`)

function rowsOf(d) {
  const groupName = (id) => (id === 'everyone' ? 'Everyone' : d.groups.find((g) => g.id === id)?.name ?? 'A group')
  return d.rows.map((r) => {
    const g = 'group' in r.to ? d.groups.find((x) => x.id === r.to.group) : null
    const c = g ? null : byId(r.creature.id) ?? { id: r.creature.id, name: r.creature.name, alive: false }
    const mine = g ? [] : d.groups.filter((x) => x.id !== 'everyone' && x.members.some((m) => String(m.id) === String(c.id)))
    return { ...r, key: keyOf(r.to), group: g, c, all: g?.id === 'everyone', name: g ? groupName(g.id) : nameOf(c), sub: g ? (g.id === 'everyone' ? 'The start' : g.members.length === 1 ? 'Group of one' : `Group of ${g.members.length}`) : mine.map((x) => x.name).join(', '),
      from: (col) => { const f = r.cells[col].from; return f === 'own' ? null : groupName(f === 'start' ? 'everyone' : f) } }
  })
}
const valueOf = (cell) => cell.level ?? cell.all

function grid(cx, d, rows, sel) {
  const agents = rows.filter((r) => !r.group), quiet = agents.filter((r) => COLS.every((c) => !r.cells[c.id].own) && r.key !== sel.row.key)
  const fold = agents.length > 6 && quiet.length > 3, shown = fold && !cx.state.open ? rows.filter((r) => !quiet.includes(r)) : rows
  const square = (r, col) => {
    const cell = r.cells[col.id], v = valueOf(cell), n = cell.own && cell.items ? Object.keys(cell.items).filter((id) => d.things[col.id].some((t) => t.id === id)).length : 0, on = sel.row.key === r.key && sel.col.id === col.id, from = r.from(col.id)
    return html`<button type="button" class=${`acq s-${v}${cell.own || r.all ? '' : ' inh'}${on ? ' sel' : ''}`} key=${col.id} aria-pressed=${String(on)} title=${from ? `Follows ${from}` : ''} aria-label=${`${r.name}, ${col.name}: ${WORD[v]}${n ? `, ${n} set apart` : ''}${from ? `, follows ${from}` : ''}`} onclick=${() => cx.set({ sel: `${r.key}:${col.id}`, q: '', all: false })}>${pic(PICS[v])}<span class="acl">${WORD[v]}</span>${n ? html`<span class="acx">+${n}</span>` : ''}</button>`
  }
  return html`<section class="acg" aria-label="Who may do what"><div class="acr ach" aria-hidden="true"><div></div>${COLS.map((c) => html`<div class="acc" key=${c.id}>${pic(PICS[c.id])}<span>${c.name}</span></div>`)}</div>
${shown.map((r) => html`<div class="acr" key=${r.key}><div class="acw">${r.group ? html`<span class="aca">${pic(PICS.agents)}</span>` : creature(r.c, 34)}<div><b>${r.name}</b>${r.sub ? html`<small>${r.sub}</small>` : ''}</div></div>${COLS.map((c) => square(r, c))}</div>`)}
${fold ? html`<div class="acr one"><button type="button" class="acf" aria-expanded=${String(!!cx.state.open)} onclick=${() => cx.set({ open: !cx.state.open })}>${pic(PICS.agents, 18)}${cx.state.open ? 'Show fewer' : `${quiet.length} more only follow their group or Everyone`}</button></div>` : ''}
${d.policies ? html`<p class="sm acn">${d.policies === 1 ? 'One policy written as text counts' : `${d.policies} policies written as text count`} as well. Where the two differ, the stricter holds.</p>` : ''}</section>`
}

function panel(cx, d, { row, col }) {
  const cell = row.cells[col.id], v = valueOf(cell), from = row.from(col.id), to = row.to
  const save = async (set, words) => { if (await did(() => put('/access/grid', { to, col: col.id, set }), words)) await cx.reload() }
  const why = row.all ? 'Everybody starts with this.' : cell.own ? `Set for ${row.name}${row.group ? ', and for all in it.' : ' alone.'}` : `Follows ${from}. Change it here to set ${row.name} apart.`
  const foot = html`${!row.all && cell.own ? html`<div class="tg"><button type="button" class="btn" onclick=${() => save(null, `${row.name} follows again.`)}>${pic(PICS.back, 18)}Follow ${row.group || !row.sub ? 'Everyone' : 'the group'} again</button></div>` : ''}
<details class="act"><summary>${pic(PICS.code, 18)}As text, for copying</summary><pre class="mn" tabindex="0" aria-label="This square as rules">${JSON.stringify(cell.rules, null, 1)}</pre></details>`
  if (col.id === 'agents') {
    const say = { no: `${row.name} has no say over other agents.`, look: `${row.name} may see how the others are.`, help: `${row.name} may wake, remind and pause the others.`, manage: `${row.name} may run the others: pause them, set their limits and what they may reach.` }[v]
    return html`<section class="acp" aria-label=${`${row.name}, ${col.name}`}><div><h2 class="h2">${row.name} · ${col.name}</h2><p class="acs">${say}</p><p class="sm">${why}</p></div>
<div class="acv" role="group" aria-label="What it may do for the others">${LEVELS.map(([k, n, t]) => html`<button type="button" class=${`acy s-${k}${v === k ? ' on' : ''}`} key=${k} ?disabled=${!!row.alone && k !== 'no'} aria-pressed=${String(v === k)} onclick=${() => save(k, `${row.name}: ${n}.`)}>${pic(PICS[k], 24)}<div><b>${n}</b><span>${t}</span></div></button>`)}</div>
<p class="sm">${row.alone ? `${row.name} lives on its own, so it cannot look after others.` : 'Big steps still ask you first, and ending a life is yours alone. No agent can give more than it has itself.'}</p>${foot}</section>`
  }
  const things = d.things[col.id], items = cell.items ?? {}, apart = things.filter((t) => items[t.id] && items[t.id] !== v), q = (cx.state.q ?? '').trim().toLowerCase()
  const shown = q ? things.filter((t) => (t.name || 'No name').toLowerCase().includes(q)) : cx.state.all ? things : apart
  // the first change in a square that follows takes over what it followed, so nothing else moves
  const set = (all, next) => save({ all, items: next }, 'Saved.')
  const putAll = (ts, k) => { const next = { ...items }; for (const t of ts) { if (k === v) delete next[t.id]; else next[t.id] = k } return set(v, next) }
  const minis = (label, ts, at) => html`<div class="acm" role="group" aria-label=${label}>${TRI.map((k) => html`<button type="button" class=${`s-${k}${at === k ? ' on' : ''}`} key=${k} aria-pressed=${at === undefined ? null : String(at === k)} aria-label=${`${label}: ${WORD[k]}`} onclick=${() => putAll(ts, k)}>${pic(PICS[k], 18)}</button>`)}</div>`
  const say = { yes: `${row.name} may ${col.may} every ${col.one}${col.id === 'talk' ? ' it is in' : col.id === 'boards' || col.id === 'whiteboards' ? ' it is on' : ' it was given'}.`, ask: `${row.name} asks you before ${col.asks} any ${col.one}. Only looking never asks.`, no: `${row.name} may not ${col.may} any ${col.one}.` }[v]
  return html`<section class="acp" aria-label=${`${row.name}, ${col.name}`}><div><h2 class="h2">${row.name} · ${col.name}</h2><p class="acs">${say}</p><p class="sm">${why}</p></div>
<div class="act3" role="group" aria-label=${`For every ${col.one}`}>${TRI.map((k) => html`<button type="button" class=${`s-${k}${v === k ? ' on' : ''}`} key=${k} aria-pressed=${String(v === k)} onclick=${() => set(k, items)}>${pic(PICS[k])}${k === 'ask' ? 'Ask first' : WORD[k]}</button>`)}</div>
${things.length ? html`<label class="acd">${pic(PICS.find, 18)}<span class="vh">Find among ${things.length} ${col.many}</span><input type="search" autocomplete="off" placeholder=${`Find among ${things.length} ${col.many}`} value=${cx.state.q ?? ''} oninput=${(_e, i) => cx.set({ q: i.value })}></label>
<div class="ack" role="group" aria-label="Which to show"><button type="button" aria-pressed=${String(!q && !cx.state.all)} onclick=${() => cx.set({ all: false, q: '' })}>Set apart · ${apart.length}</button><button type="button" aria-pressed=${String(!q && !!cx.state.all)} onclick=${() => cx.set({ all: true, q: '' })}>All ${things.length}</button></div>
${q && shown.length > 1 ? html`<div class="acb"><span>All ${shown.length} found</span>${minis(`All ${shown.length} found`, shown)}</div>` : ''}
${shown.length ? html`<ul class="aco" aria-label=${q ? 'Found' : cx.state.all ? `All ${col.many}` : 'Set apart'}>${shown.map((t) => html`<li key=${t.id} class=${items[t.id] && items[t.id] !== v ? 'ap' : ''}><b>${t.name || 'No name'}</b>${minis(t.name || 'No name', [t], items[t.id] ?? v)}</li>`)}</ul>` : html`<p class="ace" role="status">${q ? 'Nothing found.' : `Nothing is set apart: all ${things.length} ${col.many} follow the rule above. Search for one to set it apart.`}</p>`}` : html`<p class="ace">There ${col.id === 'connections' ? 'is no connection' : col.id === 'talk' ? 'is no room' : 'is no board'} yet. What is made later follows the rule above.</p>`}
${col.id === 'talk' ? html`<p class="sm">Reading can only be closed for all rooms at once. A room set apart is about writing in it.</p>` : ''}${foot}</section>`
}

export default {
  css: true,
  load: (cx) => get('/access/grid', cx.signal),
  view(cx) {
    const d = cx.data, rows = rowsOf(d), [rk, ck] = (cx.state.sel ?? '').split(':')
    const sel = { row: rows.find((r) => r.key === rk) ?? rows[0], col: COLS.find((c) => c.id === ck) ?? COLS[0] }
    return frame(cx, { title: 'Access', line: 'Who may do what. Press a square to change it.', right: html`<p class="ackey">${TRI.map((k) => html`<span class=${`s-${k}`} key=${k}>${pic(PICS[k], 18)}${k === 'ask' ? 'Asks you first' : WORD[k]}</span>`)}</p>`, body: html`<div class="ac2">${grid(cx, d, rows, sel)}${panel(cx, d, sel)}</div>` })
  },
}
