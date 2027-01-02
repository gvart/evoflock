// Access: who may do what (#/access), and beside it the helpers and what they did (helpers.js). Who may do what is one grid. Everyone, the groups and the agents go down; boards, Talk, connections and the other
// agents go across. A square says yes, ask first or never; one that is not set follows the group or everyone. The panel
// beside it sets single boards, rooms or connections apart, also when there are very many.
import { del, get, patch, post, put } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, nameOf } from '../lib/house.js'
import { inTurn } from '../lib/in-turn.js'
import { did } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { views } from '../lib/parts.js'
import { frame } from './app-frame.js'
import { editHelper, helperButtons, helperLog, helpers } from './helpers.js'
import { FIVE } from './roles-words.js'
import { waiting } from './team-parts.js'
import { when } from '../lib/time.js'

const pic = (d, size = 20, cls = '') => html`<svg class=${`aci ${cls}`} width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${d}/></svg>`
const RING = 'M12 3a9 9 0 1 0 .01 0'
const PICS = {
  own: 'M12 3.500l2.600 5.300 5.900.900-4.300 4.100 1 5.800L12 16.800 6.800 19.600l1-5.800L3.500 9.700l5.900-.900z',
  yes: `${RING}M8 12.5l2.800 2.800L16 9.500`, ask: `${RING}M9.600 9.500a2.500 2.500 0 1 1 3.600 2.300c-.8.4-1.200 1-1.200 1.900M12 17h.01`, no: `${RING}M6 6l12 12`,
  look: 'M2.500 12s3.500-6.500 9.500-6.500 9.500 6.500 9.500 6.500-3.500 6.500-9.500 6.500S2.500 12 2.500 12zM12 9.200a2.800 2.800 0 1 0 .01 0', help: 'M12 21s-7.500-4.600-7.500-10.200A4.300 4.300 0 0 1 12 8a4.300 4.300 0 0 1 7.500 2.800C19.500 16.400 12 21 12 21z', manage: 'M12 3l7.500 3v5.500c0 4.600-3.200 8-7.500 9.500-4.300-1.500-7.500-4.900-7.500-9.500V6zM9 12l2.200 2.200 4-4.200',
  whiteboards: 'M4 5h16v11H4zM8 20l4-4 4 4M8 9h5M8 12h8',
  boards: 'M6.500 4h11a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3h-11a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM8 9h8M8 13h5', talk: 'M20.500 11.500a8 8 0 0 1-11.800 7L4 20l1.400-4.300a8 8 0 1 1 15.100-4.200z', connections: 'M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0zM12 16v5',
  agents: 'M9 5.500a3.500 3.500 0 1 0 .01 0M2.500 19.500c.6-3.300 3.200-5 6.500-5s5.900 1.700 6.500 5M17.500 5.500a2.500 2.500 0 1 0 .01 0M17.500 13.500c2.200.2 3.700 1.500 4.200 3.800',
  model: 'M9 6h6a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3zM10 3v3M14 3v3M10 18v3M14 18v3M3 10h3M3 14h3M18 10h3M18 14h3',
  full: 'M12 21v-8M12 13c0-4 2.500-6.500 7-6.500 0 4.500-2.500 6.500-7 6.500zM12 15c0-3-2-5-6.500-5 0 3.500 2 5 6.500 5z', plus: 'M12 5v14M5 12h14', bin: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  back: 'M4 9h10a5 5 0 0 1 0 10h-3M8 5L4 9l4 4', code: 'M9 8l-4 4 4 4M15 8l4 4-4 4', find: 'M11 4.500a6.500 6.500 0 1 0 .01 0M16 16l4.500 4.500',
}
const COLS = [
  { id: 'boards', name: 'Boards', one: 'board', many: 'boards', may: 'read and post on', asks: 'posting on or founding' },
  { id: 'talk', name: 'Talk', one: 'room', many: 'rooms', may: 'read and write in', asks: 'writing in' },
  { id: 'whiteboards', name: 'Whiteboards', one: 'whiteboard', many: 'whiteboards', may: 'put things on and comment on', asks: 'changing, commenting on or making' },
  { id: 'connections', name: 'Extensions', one: 'connection', many: 'connections', may: 'use', asks: 'using' },
  { id: 'agents', name: 'Other agents' },
  { id: 'model', name: 'Its own model', one: 'model', many: 'models' },
]
const WORD = { yes: 'Yes', ask: 'Asks first', no: 'Never', look: 'Looks', help: 'Helps', manage: 'Manages', full: 'Full' }
const LEVELS = [['no', 'Nothing'], ['look', 'Look'], ['help', 'Help'], ['manage', 'Manage'], ['full', 'Full']]
// What the ready-made levels come to, in the five parts that a level of one's own has.
const READY = { no: { see: 'no', help: 'no', run: 'no', make: 'no', end: 'no' }, look: { see: 'yes', help: 'no', run: 'no', make: 'no', end: 'no' }, help: { see: 'yes', help: 'yes', run: 'no', make: 'no', end: 'no' }, manage: { see: 'yes', help: 'yes', run: 'yes', make: 'no', end: 'no' }, full: { see: 'yes', help: 'yes', run: 'yes', make: 'yes', end: 'ask' } }
const shortOf = (p) => { const l = [p.see !== 'no' ? 'sees how they are' : '', p.help !== 'no' ? 'helps them' : '', p.run !== 'no' ? 'runs them' : '', p.make !== 'no' ? 'makes new agents' : '', p.end === 'yes' ? 'ends lives' : ''].filter(Boolean); return l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0] ?? 'may do nothing' }
const kindOf = (v) => (v in READY ? v : 'own')
const TRI = ['yes', 'ask', 'no']
const kindOf2 = (v) => (TRI.includes(v) ? v : kindOf(v))
const keyOf = (to) => ('group' in to ? `g${to.group}` : `a${to.creature}`)

function rowsOf(d, roles) {
  const groupName = (id) => (id === 'everyone' ? 'Everyone' : d.groups.find((g) => g.id === id)?.name ?? 'A group')
  return d.rows.map((r) => {
    const g = 'group' in r.to ? d.groups.find((x) => x.id === r.to.group) : null
    const c = g ? null : byId(r.creature.id) ?? { id: r.creature.id, name: r.creature.name, alive: false }
    const mine = g ? [] : d.groups.filter((x) => x.id !== 'everyone' && x.members.some((m) => String(m.id) === String(c.id)))
    return { ...r, helper: c ? roles.find((x) => x.holder === 'here' && String(x.who.id) === String(c.id)) ?? null : null, key: keyOf(r.to), group: g, c, all: g?.id === 'everyone', name: g ? groupName(g.id) : nameOf(c), sub: g ? (g.id === 'everyone' ? 'The default' : g.members.length === 1 ? 'Group of one' : `Group of ${g.members.length}`) : mine.map((x) => x.name).join(', '),
      from: (col) => { const f = r.cells[col].from; return f === 'own' ? null : groupName(f === 'start' ? 'everyone' : f) } }
  })
}
/** What one may do on a single whiteboard: each holds the ones before it. */
const ON_ONE = ['Look', 'Comment', 'Edit', 'Manage']
const valueOf = (cell) => cell.level ?? cell.all
const wordOf = (v, d) => WORD[v] ?? d.levels.find((l) => l.id === v)?.name ?? 'Its own'

function grid(cx, d, rows, sel) {
  const agents = rows.filter((r) => !r.group), quiet = agents.filter((r) => !r.helper && COLS.every((c) => !r.cells[c.id].own) && r.key !== sel.row.key)
  const fold = agents.length > 6 && quiet.length > 3, shown = fold && !cx.state.open ? rows.filter((r) => !quiet.includes(r)) : rows
  const square = (r, col) => {
    // whoever is a helper has its own page for this, unless something else was set here
    if (col.id === 'agents' && r.helper && (!r.cells.agents.own || valueOf(r.cells.agents) === 'no')) return html`<a class="acq s-help" key=${col.id} href=${cx.href('access', { sub: ['helpers', r.helper.id] })} aria-label=${`${r.name}, ${col.name}: Helper, ${r.helper.name}`}>${pic(PICS.manage)}<span class="acl">Helper</span></a>`
    const cell = r.cells[col.id], v = valueOf(cell), n = cell.own && cell.items ? Object.keys(cell.items).filter((id) => d.things[col.id].some((t) => t.id === id)).length : 0, g = askedFor(d, r, col).length, on = sel.row.key === r.key && sel.col.id === col.id, from = r.from(col.id)
    return html`<button type="button" class=${`acq s-${kindOf2(v)}${cell.own || r.all ? '' : ' inh'}${on ? ' sel' : ''}`} key=${col.id} aria-pressed=${String(on)} title=${from ? `Follows ${from}` : ''} aria-label=${`${r.name}, ${col.name}: ${wordOf(v, d)}${n ? `, ${n} set apart` : ''}${g ? `, ${g} more allowed when it asked` : ''}${from ? `, follows ${from}` : ''}`} onclick=${() => cx.set({ sel: `${r.key}:${col.id}`, q: '', all: false })}>${pic(PICS[kindOf2(v)])}<span class="acl">${wordOf(v, d)}</span>${n || g ? html`<span class="acx">+${n + g}</span>` : ''}</button>`
  }
  return html`<section class="acg" aria-label="Who may do what"><div class="acr ach" aria-hidden="true"><div></div>${COLS.map((c) => html`<div class="acc" key=${c.id}>${pic(PICS[c.id])}<span>${c.name}</span></div>`)}</div>
${shown.map((r) => html`<div class="acr" key=${r.key}><div class="acw">${r.group ? html`<span class="aca">${pic(PICS.agents)}</span>` : creature(r.c, 34)}<div><b>${r.name}</b>${r.helper || r.sub ? html`<small>${[r.helper && (r.helper.name === r.name ? 'Helper' : r.helper.name), r.sub].filter(Boolean).join(', ')}</small>` : ''}</div></div>${COLS.map((c) => square(r, c))}</div>`)}
${fold ? html`<div class="acr one"><button type="button" class="acf" aria-expanded=${String(!!cx.state.open)} onclick=${() => cx.set({ open: !cx.state.open })}>${pic(PICS.agents, 18)}${cx.state.open ? 'Show fewer' : `${quiet.length} more only follow their group or Everyone`}</button></div>` : ''}
${d.policies ? html`<p class="sm acn">${d.policies === 1 ? 'One policy written as text counts' : `${d.policies} policies written as text count`} as well. Where the two differ, the stricter holds.</p>` : ''}</section>`
}

/** What this one agent was allowed because it asked, beside its square; each can be taken back. */
const askedFor = (d, row, col) => (row.group ? [] : (d.grants ?? []).filter((g) => String(g.creature.id) === String(row.c.id) && (col.id === 'agents' ? /^(agent|work):/ : col.id === 'model' ? /^self:/ : /^$/).test(g.act)))
const upper = (s) => s.charAt(0).toUpperCase() + s.slice(1)
function allowed(cx, d, row, col) {
  const l = askedFor(d, row, col)
  if (!l.length) return ''
  const line = (g) => `${g.until === null ? 'Until you take it back' : `Until ${when(g.until)}`}${g.times === null ? '' : `, ${g.did} of ${g.times} used${g.until === null ? ' today' : ''}`}`
  return html`<div class="acgr"><h3 class="lab">You allowed it when it asked</h3><ul class="aco acwl">${l.map((g) => html`<li key=${g.id}><div class="acwb"><b>${upper(g.text)}</b><small>${line(g)}</small></div><button type="button" class="btn" aria-label=${`Take back: ${g.text}`} onclick=${async () => { if (await did(() => del(`/access/grants/${g.id}`), `Taken back. ${row.name} was told.`)) await cx.reload() }}>Take back</button></li>`)}</ul></div>`
}

function panel(cx, d, { row, col }) {
  const cell = row.cells[col.id], v = valueOf(cell), from = row.from(col.id), to = row.to
  const save = async (set, words) => { if (await did(() => put('/access/grid', { to, col: col.id, set }), words)) await cx.reload() }
  const why = row.all ? 'Everybody starts with this.' : cell.own ? `Set for ${row.name}${row.group ? ', and for all in it.' : ' alone.'}` : `Follows ${from}. Change it here to set ${row.name} apart.`
  const foot = html`${allowed(cx, d, row, col)}${!row.all && cell.own ? html`<div class="tg"><button type="button" class="btn" onclick=${() => save(null, `${row.name} follows again.`)}>${pic(PICS.back, 18)}Follow ${row.group || !row.sub ? 'Everyone' : 'the group'} again</button></div>` : ''}
<details class="act"><summary>${pic(PICS.code, 18)}As text, for copying</summary><pre class="mn" tabindex="0" aria-label="This square as rules">${JSON.stringify(cell.rules, null, 1)}</pre></details>`
  if (col.id === 'agents') {
    const own = d.levels.find((l) => l.id === v), parts = own ? own.parts : READY[v] ?? READY.no, over = cell.over ?? 'all', groups = d.groups.filter((g) => g.id !== 'everyone')
    const whom = over === 'made' ? 'For the agents it made itself' : over === 'all' ? 'For the others' : `For the group ${groups.find((g) => g.id === over.group)?.name ?? ''}`
    const say = v === 'no' ? `${row.name} has no say over other agents.` : `${whom}, ${row.name} ${shortOf(parts)}.${parts.end === 'ask' ? ' Ending a life asks you first.' : ''}`
    const pick = (k, n) => save({ level: k, ...(over === 'all' ? {} : { over }) }, `${row.name}: ${n}.`)
    const level = async (id, set, words) => { if (await did(() => inTurn(async () => patch(`/access/levels/${id}`, typeof set === 'function' ? await set() : set)), words)) await cx.reload() }
    const make = async () => {
      const taken = new Set(d.levels.map((l) => l.name.toLowerCase()))
      let n = 1
      while (taken.has(`my level ${n}`)) n++
      await did(async () => { const { id } = await post('/access/levels', { name: `My level ${n}`, parts }); await put('/access/grid', { to, col: col.id, set: { level: id, ...(over === 'all' ? {} : { over }) } }) }, 'Made. Give it a name and set its five parts.')
      await cx.reload()
    }
    const all = [...LEVELS, ...d.levels.map((l) => [l.id, l.name])]
    return html`<section class="acp" aria-label=${`${row.name}, ${col.name}`}><div><h2 class="h2">${row.name}: ${col.name}</h2><p class="acs">${say}</p><p class="sm">${why}</p></div>
<div class="acv" role="group" aria-label="What it may do for the others">${all.map(([k, n]) => html`<button type="button" class=${`acy s-${kindOf(k)}${v === k ? ' on' : ''}`} key=${k} ?disabled=${!!row.alone && k !== 'no'} aria-pressed=${String(v === k)} onclick=${() => pick(k, n)}>${pic(PICS[kindOf(k)], 22)}<b>${n}</b></button>`)}
<button type="button" class="acz" ?disabled=${!!row.alone || d.levels.length >= 20} onclick=${make}>${pic(PICS.plus, 18)}Make your own level</button></div>
${own ? html`<div class="acu" role="group" aria-label=${`The level ${own.name}`}><label class="vh" for="acname">Name of this level</label><input id="acname" class="acnm" maxlength="30" autocomplete="off" value=${own.name} onchange=${(_e, i) => { const name = i.value.trim(); if (name && name !== own.name) void level(own.id, { name }, 'Renamed.') }}>
<ul class="aco">${FIVE.map(([k, n, t]) => html`<li key=${k}><div class="acpt"><b>${n}</b><small>${t}.</small></div><div class="acm" role="group" aria-label=${n}>${TRI.map((x) => html`<button type="button" class=${`s-${x}${own.parts[k] === x ? ' on' : ''}`} key=${x} aria-pressed=${String(own.parts[k] === x)} aria-label=${`${n}: ${WORD[x]}`} onclick=${() => level(own.id, async () => { const now = (await get('/access/grid')).levels.find((l) => l.id === own.id) ?? own; return { parts: { ...now.parts, [k]: x } } }, 'Saved.')}>${pic(PICS[x], 18)}</button>`)}</div></li>`)}</ul>
<p class="sm">A change counts for everyone who has this level.</p>
<div class="tg"><button type="button" class="btn" onclick=${async () => { if (await did(() => del(`/access/levels/${own.id}`), `${own.name} is gone. Who had it follows again.`)) await cx.reload() }}>${pic(PICS.bin, 18)}Delete this level</button></div></div>` : ''}
${v !== 'no' ? html`<label class="acov"><span>Over whom</span><select onchange=${(_e, i) => save({ level: v, ...(i.value === 'all' ? {} : { over: i.value === 'made' ? 'made' : { group: i.value.slice(2) } }) }, 'Saved.')}><option value="all" ?selected=${over === 'all'}>All others</option><option value="made" ?selected=${over === 'made'}>Only the ones it made itself</option>${groups.map((g) => html`<option key=${g.id} value=${`g:${g.id}`} ?selected=${over?.group === g.id}>Only the group ${g.name}</option>`)}</select></label>` : ''}
${parts.end === 'yes' ? html`<p class="acwn" role="note">${pic(PICS.no, 20)}<span>${row.name} can end a life without asking you${over === 'all' ? ', also of an agent you made' : ''}.</span></p>` : ''}
<p class="sm">${row.alone ? `${row.name} lives on its own, so it cannot look after others.` : 'No agent can give more than it has itself. An ended life is kept, so a new agent can be born from it.'}</p>${row.group || row.alone ? '' : row.helper ? html`<p class="sm">It is also the helper <a href=${cx.href('access', { sub: ['helpers', row.helper.id] })}>${row.helper.name}</a>. Where the two differ, the stricter holds.</p>` : row.c.host ? '' : html`<a class="btn" href=${cx.href('access', { sub: ['helpers', 'new', row.c.id] })}>Make ${row.name} a helper with a task</a>`}${foot}</section>`
  }
  if (col.id === 'whiteboards' && row.c) {
    // one agent: the whiteboards it is on, each with what it may do there. The same as "Who is on it" on a whiteboard
    const me = Number(row.c.id), all = d.things.whiteboards.filter((t) => !t.own), on = all.filter((t) => t.on.includes(me)), q = (cx.state.q ?? '').trim().toLowerCase()
    const levelAt = (t) => (d.wb ?? []).find((w) => w.creature === me && String(w.board) === t.id)?.level ?? (t.maker === me ? 3 : 2)
    const shown = q ? all.filter((t) => (t.name || 'No name').toLowerCase().includes(q)) : cx.state.all ? all : on
    const move = async (t, to) => { const there = t.on.includes(me), body = to === 'off' ? { remove: [me] } : there ? { levels: { [me]: Number(to) } } : { add: [me], level: Number(to) }; if (await did(() => patch(`/whiteboards/${t.id}`, body), to === 'off' ? `${row.name} is not on it any more.` : `${row.name} may ${ON_ONE[Number(to)].toLowerCase()} there.`)) await cx.reload() }
    const say = { yes: `${row.name} does what its level lets it on every whiteboard it is on.`, ask: `${row.name} asks you before it changes a whiteboard or brings someone. Looking goes on.`, no: `${row.name} may not open any whiteboard.` }[v]
    return html`<section class="acp" aria-label=${`${row.name}, ${col.name}`}><div><h2 class="h2">${row.name}: ${col.name}</h2><p class="acs">${say}</p><p class="sm">${why}</p></div>
<div class="act3" role="group" aria-label="For every whiteboard">${TRI.map((k) => html`<button type="button" class=${`s-${k}${v === k ? ' on' : ''}`} key=${k} aria-pressed=${String(v === k)} onclick=${() => save({ all: k, items: cell.items ?? {} }, 'Saved.')}>${pic(PICS[k])}${k === 'ask' ? 'Ask first' : WORD[k]}</button>`)}</div>
${all.length ? html`${all.length > 6 ? html`<label class="acd">${pic(PICS.find, 18)}<span class="vh">Find among ${all.length} whiteboards</span><input type="search" autocomplete="off" placeholder=${`Find among ${all.length} whiteboards`} value=${cx.state.q ?? ''} oninput=${(_e, i) => cx.set({ q: i.value })}></label>` : ''}
<div class="ack" role="group" aria-label="Which to show"><button type="button" aria-pressed=${String(!q && !cx.state.all)} onclick=${() => cx.set({ all: false, q: '' })}>It is on: ${on.length}</button><button type="button" aria-pressed=${String(!q && !!cx.state.all)} onclick=${() => cx.set({ all: true, q: '' })}>All ${all.length}</button></div>
${shown.length ? html`<ul class="aco acwl" aria-label=${q ? 'Found' : cx.state.all ? 'All whiteboards' : 'The whiteboards it is on'}>${shown.map((t) => { const there = t.on.includes(me); return html`<li key=${t.id}><a class="acwb" href=${cx.href('whiteboards', { sub: [t.id] })}><b>${t.name || 'No name'}</b><small>${there ? (t.maker === me ? 'Made it' : 'On it') : 'Not on it'}</small></a><label class="vh" for=${`acw${t.id}`}>What ${row.name} may do on ${t.name || 'it'}</label><select id=${`acw${t.id}`} class="acsl" onchange=${(_e, i) => move(t, i.value)}>${there ? '' : html`<option value="" selected disabled>Not on it</option>`}${ON_ONE.map((n, i) => html`<option key=${n} value=${i} ?selected=${there && levelAt(t) === i}>${n}</option>`)}${there ? html`<option value="off">Take off</option>` : ''}</select></li>` })}</ul>` : html`<p class="ace" role="status">${q ? 'Nothing found.' : `${row.name} is on no whiteboard yet. Choose “All” to put it on one.`}</p>`}` : html`<p class="ace">There is no whiteboard yet.</p>`}
<p class="sm">The same as “Who is on it” on each whiteboard. No agent can give more than it has.</p>${foot}</section>`
  }
  const things = d.things[col.id], items = cell.items ?? {}, apart = things.filter((t) => items[t.id] && items[t.id] !== v), q = (cx.state.q ?? '').trim().toLowerCase()
  // so few are simply listed: nobody has to search for them
  const few = things.length <= FEW, shown = few ? things : q ? things.filter((t) => (t.name || 'No name').toLowerCase().includes(q)) : cx.state.all ? things : apart
  // the first change in a square that follows takes over what it followed, so nothing else moves
  const set = (all, next) => save({ all, items: next }, 'Saved.')
  const putAll = (ts, k) => { const next = { ...items }; for (const t of ts) { if (k === v) delete next[t.id]; else next[t.id] = k } return set(v, next) }
  const minis = (label, ts, at) => html`<div class="acm" role="group" aria-label=${label}>${TRI.map((k) => html`<button type="button" class=${`s-${k}${at === k ? ' on' : ''}`} key=${k} aria-pressed=${at === undefined ? null : String(at === k)} aria-label=${`${label}: ${WORD[k]}`} onclick=${() => putAll(ts, k)}>${pic(PICS[k], 18)}</button>`)}</div>`
  const own = col.id === 'model', say = own ? { yes: `${row.name} may change the model it thinks with, among those you connected.`, ask: `${row.name} asks you before it changes the model it thinks with.`, no: row.group ? 'Only you choose the model of each agent.' : `Only you choose the model of ${row.name}.` }[v] : { yes: `${row.name} may ${col.may} every ${col.one}${col.id === 'talk' ? ' it is in' : col.id === 'boards' || col.id === 'whiteboards' ? ' it is on' : ' it was given'}.`, ask: `${row.name} asks you before ${col.asks} any ${col.one}. Only looking never asks.`, no: `${row.name} may not ${col.may} any ${col.one}.` }[v]
  return html`<section class="acp" aria-label=${`${row.name}, ${col.name}`}><div><h2 class="h2">${row.name}: ${col.name}</h2><p class="acs">${say}</p><p class="sm">${why}</p></div>
<div class="act3" role="group" aria-label=${`For every ${col.one}`}>${TRI.map((k) => html`<button type="button" class=${`s-${k}${v === k ? ' on' : ''}`} key=${k} aria-pressed=${String(v === k)} onclick=${() => set(k, items)}>${pic(PICS[k])}${k === 'ask' ? 'Ask first' : WORD[k]}</button>`)}</div>
${things.length ? html`${few ? '' : html`<label class="acd">${pic(PICS.find, 18)}<span class="vh">Find among ${things.length} ${col.many}</span><input type="search" autocomplete="off" placeholder=${`Find among ${things.length} ${col.many}`} value=${cx.state.q ?? ''} oninput=${(_e, i) => cx.set({ q: i.value })}></label>
<div class="ack" role="group" aria-label="Which to show"><button type="button" aria-pressed=${String(!q && !cx.state.all)} onclick=${() => cx.set({ all: false, q: '' })}>Set apart: ${apart.length}</button><button type="button" aria-pressed=${String(!q && !!cx.state.all)} onclick=${() => cx.set({ all: true, q: '' })}>All ${things.length}</button></div>`}
${q && shown.length > 1 ? html`<div class="acb"><span>All ${shown.length} found</span>${minis(`All ${shown.length} found`, shown)}</div>` : ''}
${shown.length ? html`<ul class="aco" aria-label=${q ? 'Found' : cx.state.all || few ? `All ${col.many}` : 'Set apart'}>${shown.map((t) => html`<li key=${t.id} class=${items[t.id] && items[t.id] !== v ? 'ap' : ''}><b>${t.name || 'No name'}</b>${minis(t.name || 'No name', [t], items[t.id] ?? v)}</li>`)}</ul>` : html`<p class="ace" role="status">${q ? 'Nothing found.' : `Nothing is set apart: all ${things.length} ${col.many} follow the rule above. Search for one to set it apart.`}</p>`}` : html`<p class="ace">There ${col.id === 'connections' ? 'is no connection' : own ? 'is no model' : col.id === 'talk' ? 'is no room' : 'is no board'} yet. What is made later follows the rule above.</p>`}
${own && row.alone ? html`<p class="sm">${row.name} lives on its own, so this does not count for it.</p>` : own && (v !== 'no' || apart.length) ? html`<ul class="acl3"><li>If the new model does not work, it goes back to the last one that did.</li><li>Up to 6 changes a day. You see each one with its reason, and can undo it.</li><li>A paid model gets no more money a day than it has now, or $2 when it had none.</li></ul>` : ''}
${col.id === 'talk' ? html`<p class="sm">Reading can only be closed for all rooms at once. A room set apart is about writing in it.</p>` : ''}${foot}</section>`
}

const FEW = 6
const quiet = (p) => p.catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
const tabOf = (cx) => (cx.sub[0] === 'helpers' || cx.sub[0] === 'log' ? cx.sub[0] : 'grid')
const TABS = [['grid', 'Who may do what'], ['helpers', 'Helpers', 'helpers'], ['log', 'What they did', 'log']]
function theGrid(cx) {
  const d = cx.data.grid, rows = rowsOf(d, cx.data.roles?.roles ?? []), [rk, ck] = (cx.state.sel ?? '').split(':')
  const sel = { row: rows.find((r) => r.key === rk) ?? rows[0], col: COLS.find((c) => c.id === ck) ?? COLS[0] }
  return html`<div class="ac2">${grid(cx, d, rows, sel)}${panel(cx, d, sel)}</div>`
}
export default {
  css: true, every: 10_000,
  /** What the open tab needs; what the others showed stays, so that changing the tab shows it at once. */
  async load(cx) {
    const tab = tabOf(cx), need = (t, path) => (tab === t ? get(path, cx.signal) : tab === 'log' ? null : quiet(get(path, cx.signal)))
    const [grid, roles, l] = await Promise.all([need('grid', '/access/grid'), tab === 'log' ? quiet(get('/roles', cx.signal)) : need('helpers', '/roles'), tab === 'log' ? get('/roles/log', cx.signal) : null])
    const known = new Set(l?.log.map((a) => a.id))
    return { grid: grid ?? cx.data?.grid ?? null, roles: roles ?? cx.data?.roles ?? null, log: l ? [...l.log, ...(cx.state.older ?? []).filter((a) => !known.has(a.id))] : cx.data?.log ?? null }
  },
  view(cx) {
    const tab = tabOf(cx), { grid: g, roles, log } = cx.data, edits = tab === 'helpers' && (cx.sub[1] === 'new' || cx.sub[2] === 'all')
    const right = tab === 'grid' ? html`<p class="ackey">${TRI.map((k) => html`<span class=${`s-${k}`} key=${k}>${pic(PICS[k], 18)}${k === 'ask' ? 'Asks you first' : WORD[k]}</span>`)}</p>` : tab === 'helpers' && !edits ? helperButtons(cx) : ''
    const body = tab === 'grid' ? (g ? theGrid(cx) : waiting()) : tab === 'log' ? (log ? helperLog(cx) : waiting()) : !roles ? waiting() : edits ? editHelper(cx) : helpers(cx)
    return frame(cx, { title: 'Access', line: 'Who may do what, and who looks after the others while you are away.', body: html`<div class="act0">${views(TABS.map(([k, name, sub]) => ({ name, to: cx.href('access', { sub }), on: k === tab })), 'Part of Access')}<span class="tg">${right}</span></div>${body}` })
  },
}
