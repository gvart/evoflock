// The board of a project, #/projects/3/board: every ticket in the column of what it is now, moved by dragging or from a list;
// #/projects/3/board/<id of a step>: one ticket with what it is about, what is there of it and what was written on it;
// #/projects/3/board/new: a new one. A ticket is a step of the project, so what the team does moves it too.
import { get, patch, post } from '../lib/api.js'
import { fileUrl, roomOf, typed } from '../lib/chat.js'
import { byId } from '../lib/house.js'
import { has } from '../lib/features.js'
import { sort } from '../lib/media.js'
import { chip, live, segs, whose } from '../lib/parts.js'
import { rich } from '../lib/rich.js'
import { handedTicket } from '../lib/ticket-cards.js'
import { ago, date, weekday, when } from '../lib/time.js'
import { icon, isPhone, pick, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { change, copy, files, nameIn, short } from './jobs-parts.js'
import { sign } from './connections-brands.js'
import { stripsNow } from '../lib/extension-strip.js'
import { at, here, idOr, people, something, wants, who } from './projects.js'
import { fileView } from './project-file.js'

const YOU = 'you', OVER = ['done', 'ended'], BEFORE = ['planning', 'planned']
export const boardTo = (cx, p, ...more) => cx.href('projects', { sub: [p.id, 'board', ...more] })
const HOW_SOON = [{ value: 'high', label: 'Soon' }, { value: 'normal', label: 'As it comes' }, { value: 'low', label: 'Later' }]
/** How soon it is wanted, in a word and a sign: nothing for as it comes. */
/** A day as people say it: "Friday, 6 Mar". */
const dayOf = (on) => { const ms = Date.parse(`${on}T12:00:00`); return `${weekday(ms)}, ${date(ms)}` }
/** How close the day is that a ticket has to be done by: [words, tone]; null where it has none or is done. The tone is told in words too. */
export const dueSays = (s) => {
  if (!s.due || ['done', 'dropped'].includes(s.state)) return null
  const n = s.due.left
  return n < 0 ? [`${-n} ${n === -1 ? 'day' : 'days'} late`, 'bad'] : n === 0 ? ['Today', 'need'] : n <= 3 ? [`${n} ${n === 1 ? 'day' : 'days'} left`, 'need'] : [`By ${date(Date.parse(`${s.due.on}T12:00:00`))}`, '']
}
// a ticket that comes back: how often, in words, and the choices a person has
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const nth = (n) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`
export const againSays = (a) => (a.every === 'week' ? `Every ${DAYS[a.on]}` : a.every === 'month' ? `Every month, on the ${nth(a.on)}` : a.on === 1 ? 'The day after it was done' : `${a.on} days after it was done`)
const againOptions = (a) => {
  const o = [{ value: '', label: 'No, it is done once' }, ...[1, 2, 3, 4, 5, 6, 0].map((d) => ({ value: `week:${d}`, label: `Every ${DAYS[d]}` })), { value: 'month:1', label: 'Every month, on the 1st' }, { value: 'month:15', label: 'Every month, on the 15th' }]
  if (a && !o.some((x) => x.value === `${a.every}:${a.on}`)) o.push({ value: `${a.every}:${a.on}`, label: againSays(a) })
  return o
}
/** The person's own money, with the project's sign: $1,200 or CHF 80.50. */
export const coins = (p, n) => { const c = p.money?.coin ?? '$', t = Number(n).toLocaleString('en', { maximumFractionDigits: 2 }); return c.length > 1 ? `${c} ${t}` : `${c}${t}` }
const costMark = (p, s) => (s.cost && !s.cost.paid ? html`<span class="pbp el">${coins(p, s.cost.amount)} to pay</span>` : '')
const againMark = (s) => (!s.again ? '' : s.again.late ? html`<span class="pbp du need">Due again</span>` : s.state === 'done' && s.again.next ? html`<span class="pbp el">Comes back ${dayOf(s.again.next)}</span>` : html`<span class="pbp el">Round ${s.again.round}</span>`)
const dueMark = (s) => { const d = dueSays(s); return d ? html`<span class=${`pbp du ${d[1]}`}>${d[0]}</span>` : '' }
export const soonMark = (s) => (s.priority === 'high' ? html`<span class="pbp hi">${icon('up', 13, 2.2)}Soon</span>` : s.priority === 'low' ? html`<span class="pbp">Later</span>` : '')
const kindIn = (p, s) => p.columns.find((c) => c.id === s.column)?.kind ?? 'todo'
/** Whether it waits for the person. One that is stuck goes to whoever is in charge, and to the person only where nobody is. */
const needs = (p, s) => ['asks', 'shown'].includes(s.state) || (s.state === 'stuck' && (s.up || !p.lead)) || (s.state === 'ready' && !s.who && !s.station)
/** What is true of a ticket now, at the right of its first line. */
function nowOf(p, s) {
  if (s.state === 'done') return html`<span class="pbtm">${when(s.handedAt ?? s.since)}</span>`
  if (needs(p, s)) return chip(s.state === 'asks' ? 'Asks you' : s.state === 'shown' ? 'Shows you' : s.state === 'stuck' ? 'Stuck' : 'Your turn', 'need')
  if (s.state === 'working' && p.state === 'running') return live(s.station === 'check' ? 'Checks it' : s.station === 'out' ? 'Sends it' : 'Works')
  return ''
}
/** Why it does not move, in two or three words beside its key: '' when it moves, or needs the person. */
function restsAs(p, s) {
  if (s.unchecked && s.state === 'done') return 'Nobody else checked it'
  if (s.state === 'done' || needs(p, s)) return ''
  if (s.state === 'stuck') return `Stuck, ${p.lead ? nameIn(p.lead) : 'whoever is in charge'} sees to it`
  if (s.fromFile) return 'From a file'
  if (s.aside) return s.outside ? 'Waits outside' : 'Put aside'
  if (s.lab) return 'Waits for the Lab'
  if (s.rounds > 0 && !s.station && s.state !== 'waits') return s.rounds === 1 ? 'Sent back' : `Sent back ${s.rounds} times`
  if (s.state === 'ready' && !s.station && s.said && s.result) return 'Came back'
  if (s.state === 'waits') { const l = here(p).filter((x) => s.after.includes(x.n) && x.state !== 'done'); if (l.length) return `After ${l[0].key}${l.length > 1 ? ` and ${l.length - 1} more` : ''}` }
  // ready, and whoever does it is at something else: said, so that a ticket that stands still has a reason
  if (s.busyWith && s.who) return s.busyWith.project ? `${nameIn(s.who)} is busy in ${short(s.busyWith.project, 28)}` : `${nameIn(s.who)} is at “${short(s.busyWith.title, 28)}”`
  return ''
}
/** How it stands, drawn: its parts when it counts them, else its newest picture. */
function drawn(s) {
  const g = s.progress, pic = [...(s.files.length ? s.files : g?.files ?? [])].reverse().find((f) => sort(f) === 'pic')
  if (s.state === 'working' && g?.of > 1 && g.of <= 24) return html`<div class="pbg">${segs(Array.from({ length: g.of }, (_, i) => (i < g.done ? 'ok' : i === g.done ? 'go' : '')), `${g.done} of ${g.of} done`)}<span class="sm" aria-hidden="true">${g.done} of ${g.of}</span></div>`
  return pic ? html`<img class="pbi" src=${fileUrl(pic.id)} alt="" loading="lazy">` : ''
}
/** One ticket on the board: whose it is, what it is, how it stands, and its key. The whole card opens it. */
/** The mark of a ticket that belongs to nobody yet: it came from a file. */
const nobody = html`<span class="pbnb" aria-hidden="true">${icon('file', 13)}</span>`
export function ticketCard(cx, p, s, { drag = null } = {}) {
  const n = s.comments.length, rests = restsAs(p, s)
  return html`<li key=${s.id} class=${`pbc${needs(p, s) ? ' nd' : ''}`} draggable=${drag ? 'true' : null} ondragstart=${drag ? (e, el) => drag.start(e, s, el) : null} ondragend=${drag ? () => drag.end() : null}>
<a href=${boardTo(cx, p, s.id)} draggable="false" onkeydown=${drag ? (e, el) => drag.key(e, s, el) : null} aria-keyshortcuts=${drag ? 'Shift+ArrowLeft Shift+ArrowRight' : null} aria-label=${`${s.key}, ${s.title}, ${s.fromFile ? 'nobody yet' : s.who ? nameIn(s.who) : 'you'}`}>${whose({ sign: s.fromFile ? nobody : who(s.who, 22), name: s.fromFile ? 'Nobody yet' : s.who ? nameIn(s.who) : 'You', right: nowOf(p, s) })}<b class="pbn">${s.title}</b>${drawn(s)}
<span class="pbk"><span class="k-mono">${s.key}</span>${soonMark(s)}${dueMark(s)}${againMark(s)}${costMark(p, s)}${rests ? html`<span class="pbp el">${rests}</span>` : ''}<span class="gap"></span>${n ? html`<span class="pbm">${icon('talk', 14)}${n}<span class="vh"> ${n === 1 ? 'comment' : 'comments'}</span></span>` : ''}</span></a></li>`
}

// ---- moving
const putStep = (cx, p, s, body, words) => change(cx, (b) => patch(at(p, `/steps/${s.id}`), b), { body, words })
// one that waited for others and is dragged into work begins without them: that is said, as it is the person's choice
// what was moved last stays in sight in its new column, also where that column shows only its first ones
const move = (cx, p, s, column) => (column === s.column ? null : (cx.state.moved = s.id, putStep)(cx, p, s, { column }, (v) => saysMoved(v.project, s.id, s.state === 'waits' && s.after.length > 0)))
function saysMoved(p, id, waited = false) {
  const s = p.steps.find((x) => x.id === id), c = p.columns.find((x) => x.id === s?.column)
  return s && c ? (c.kind === 'doing' && s.who && ['ready', 'working'].includes(s.state) ? `${nameIn(s.who)} begins with “${short(s.title, 40)}” now${waited ? ', without waiting for what it rested on' : ''}.` : `“${short(s.title, 40)}” is in ${c.name}.`) : ''
}
function dragging(cx, p) {
  const st = cx.state
  return {
    start: (e, s, el) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', s.key); st.drag = s.id; el.classList.add('dr') },
    end: () => { st.drag = null; cx.el.querySelectorAll('.pbl.ov, .pbc.dr').forEach((x) => x.classList.remove('ov', 'dr')) },
    over: (e, el) => { if (st.drag == null) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; el.classList.add('ov') },
    out: (e, el) => { if (!el.contains(e.relatedTarget)) el.classList.remove('ov') },
    // by keyboard, on the board itself: Shift with an arrow takes the ticket in focus one column on or back, and the focus stays on it
    key: (e, s, el) => {
      if (!e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
      e.preventDefault()
      const to = p.columns[p.columns.findIndex((c) => c.id === s.column) + (e.key === 'ArrowRight' ? 1 : -1)], link = el.getAttribute('href')
      if (to) void Promise.resolve(move(cx, p, s, to.id)).then(() => requestAnimationFrame(() => [...cx.el.querySelectorAll('.pbc > a')].find((a) => a.getAttribute('href') === link)?.focus()))
    },
    drop: (e, el, c) => { e.preventDefault(); el.classList.remove('ov'); const s = p.steps.find((x) => x.id === st.drag); st.drag = null; if (s) void move(cx, p, s, c.id) },
  }
}

// ---- tickets that live elsewhere: what a connected Linear or Jira names for this project, to read. Changing one happens there
const flat = (v) => (typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim().slice(0, 140) : '')
const safe = (v) => { try { const u = new URL(String(v)); return u.protocol === 'https:' && !u.username && !u.password ? u.href : null } catch { return null } }
/** What such a ticket is, from what its service calls its state: Linear names the kind of a state, all else is read from the name. */
export function kindElsewhere(x) {
  const k = flat(x.kind).toLowerCase(), s = flat(x.state).toLowerCase()
  if (['completed', 'canceled', 'cancelled', 'duplicate'].includes(k) || /\b(done|closed|complete|completed|resolved|shipped|released|cancell?ed)\b/.test(s)) return 'done'
  if (/\b(review|qa|test|testing|verify)\b/.test(s)) return 'review'
  if (k === 'started' || /\b(progress|doing|started|development|working)\b/.test(s)) return 'doing'
  return 'todo'
}
const LATER = { todo: ['todo'], doing: ['doing', 'todo'], review: ['review', 'doing', 'todo'], done: ['done'] }
/** {column id: [{key, title, state, owner, link, icon, from}]} of the tickets the project's connections name, and which connections still want a choice. */
export function elsewhere(cx, p) {
  const h = stripsNow(p.id, p.page?.repo ?? null, () => cx.draw()), by = {}, needs = []
  for (const s of h.strips ?? []) {
    const part = s.parts?.find((x) => x.show === 'board' && Array.isArray(x.items))
    if (s.needs?.length && ['linear', 'jira'].includes(s.extension)) needs.push(s)
    if (!part || !['linear', 'jira'].includes(s.extension)) continue
    for (const x of part.items) {
      const title = flat(x.title) || flat(x.name); if (!title) continue
      const kind = kindElsewhere(x), col = LATER[kind].map((k) => p.columns.find((c) => c.kind === k)).find(Boolean) ?? p.columns[0]
      ;(by[col.id] ??= []).push({ key: `${s.connection.id}-${flat(x.id) || title}`, id: flat(x.id), title, state: flat(x.state), owner: flat(x.owner), link: safe(x.link), icon: s.connection.icon, from: s.name })
    }
  }
  return { by, needs }
}
/** One of them on the board: the service's logo in place of a face, its state in the service's own word, and the way there. */
const elsewhereCard = (x) => { const inner = html`${whose({ sign: sign(x.icon, 22), name: x.owner || x.from, right: x.owner ? html`<span class="pbtm">${x.from}</span>` : '' })}<b class="pbn">${x.title}</b><span class="pbk">${/^[A-Z][A-Z0-9]*-\d+$/.test(x.id) ? html`<span class="k-mono">${x.id}</span>` : ''}${x.state ? html`<span class="pbp el">${x.state}</span>` : ''}<span class="gap"></span>${x.link ? icon('open', 14) : ''}</span>`
  return html`<li key=${x.key} class="pbc pbo">${x.link ? html`<a href=${x.link} target="_blank" rel="noopener noreferrer" aria-label=${`${x.title}, in ${x.from}${x.state ? `, ${x.state}` : ''}. Opens ${x.from}`}>${inner}</a>` : html`<div>${inner}</div>`}</li>` }

// ---- the board
const inOrder = (l) => [...l].sort((a, b) => (a.priority === 'high' ? 0 : a.priority === 'low' ? 2 : 1) - (b.priority === 'high' ? 0 : b.priority === 'low' ? 2 : 1) || a.n - b.n)
const DONE_SHOWN = 6, ELSEWHERE_SHOWN = 12, MANY_SHOWN = 12, FIND_FROM = 12
/** Those of one column: what is done the newest first, all else what is wanted soon first. */
export const inColumn = (p, c) => { const l = here(p).filter((s) => s.column === c.id); return c.kind === 'done' ? l.sort((a, b) => (b.handedAt ?? b.since) - (a.handedAt ?? a.since)) : inOrder(l) }
function filtered(cx, p, l) {
  const f = cx.state.of ?? 'all'
  const of = f === 'all' ? l : l.filter((s) => (f === YOU ? !s.who : String(s.who?.id) === String(f))), q = (cx.state.q ?? '').trim().toLowerCase()
  // a whole key means that one ticket, not every key that begins like it (HARB-31, not HARB-310)
  if (q && here(p).some((s) => s.key.toLowerCase() === q)) return of.filter((s) => s.key.toLowerCase() === q)
  return q ? of.filter((s) => found(p, s).includes(q)) : of
}
/** What a search reads of a ticket: its key, title and who, what is written in it and came of it, and what its card says of it in words
 *  ("stuck", "due again", "comes back", "to pay"), so that a board of months can be asked for those. */
const found = (p, s) => [s.key, s.title, s.who ? nameIn(s.who) : 'you', s.about, s.result ?? '', s.state === 'stuck' ? 'stuck' : '', s.state === 'asks' ? 'asks you' : '', s.state === 'shown' ? 'shows you' : '', restsAs(p, s) ?? '',
  s.again ? `comes back round ${s.again.round}${s.again.late ? ' due again' : ''}` : '', s.cost ? (s.cost.paid ? 'paid' : 'to pay') : '', dueSays(s)?.[0] ?? '', s.outside ? `waits outside ${s.outside.who}` : ''].join(' ').toLowerCase()
/** Every ticket of the project as a CSV on the person's computer, those that were put away too. */
async function saveFile(cx, p) {
  try { const r = await get(at(p, '/tickets.csv')), a = document.createElement('a'), url = URL.createObjectURL(new Blob([r.csv], { type: 'text/csv;charset=utf-8' })); a.href = url; a.download = r.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 10_000); say(`${r.tickets} ${r.tickets === 1 ? 'ticket is' : 'tickets are'} in ${r.name}.`) }
  catch { say('The file could not be made. Try once more.', { bad: true }) }
}
/** Between its rounds a ticket that comes back rests: one line under what is to do, with its day. */
const resting = (cx, p) => {
  const l = filtered(cx, p, here(p).filter((s) => s.again && s.state === 'done' && s.again.next)).sort((a, b) => a.again.next.localeCompare(b.again.next))
  return l.length ? html`<div class="pbrs"><h3>Come back <span>${l.length}</span></h3><ul>${l.slice(0, 5).map((s) => html`<li><a href=${boardTo(cx, p, s.id)}><span class="k-mono">${s.key}</span><span class="t">${s.title}</span><span class="d">${dayOf(s.again.next)}</span></a></li>`)}</ul>${l.length > 5 ? html`<p class="pbe">and ${l.length - 5} more, later</p>` : ''}</div>` : ''
}
function boardView(cx, p) {
  const open = !OVER.includes(p.state), d = open && !isPhone() ? dragging(cx, p) : null, phone = isPhone(), all = here(p)
  const ext = open ? elsewhere(cx, p) : { by: {}, needs: [] }, others = (c) => ((cx.state.of ?? 'all') === 'all' ? ext.by[c.id] ?? [] : [])
  const shown = phone ? p.columns.filter((c) => c.id === (cx.state.col ?? firstFull(p))) : p.columns, whoOf = [{ value: 'all', label: 'Everybody' }, ...p.team.map((x) => ({ value: x.id, label: nameIn(x) })), { value: YOU, label: 'You' }]
  const head = html`<div class="pbh"><h1 class="vh">Board of ${p.name}</h1><p class="sm">${all.length ? `${all.filter((s) => s.state === 'done').length + (p.away ?? 0)} of ${all.length + (p.away ?? 0)} done${!open ? ', the project is over' : p.state === 'paused' ? (p.why === 'money' ? ', on pause: what it may use is used up' : ', on pause: nothing begins until it goes on') : BEFORE.includes(p.state) ? ', not begun yet' : ''}` : 'No tickets yet'}</p><span class="gap"></span>${all.length > FIND_FROM || cx.state.q ? html`<label class="pbq"><span class="vh">Find a ticket on the board</span><input class="fd" type="search" placeholder="Find a ticket" value=${cx.state.q ?? ''} oninput=${(_e, i) => { cx.state.q = i.value; cx.draw() }}></label>` : ''}${all.length ? html`<label>Of ${pick({ value: cx.state.of ?? 'all', label: 'Whose tickets', options: whoOf, onchange: (v) => cx.set({ of: v }) })}</label>` : ''}${open ? html`<a class="btn end" href=${boardTo(cx, p, 'columns')}>Columns</a><a class="btn pri end" href=${boardTo(cx, p, 'new')}>${icon('plus', 16)}New ticket</a>` : ''}</div>`
  const choose = ext.needs.length ? html`<p class="pbw_ sm">${ext.needs.map((s) => s.name).join(' and ')} can show ${ext.needs.length === 1 ? 'its' : 'their'} tickets on this board. <a href=${cx.href('projects', { sub: p.id })}>Choose on the Overview which of ${ext.needs.length === 1 ? 'its' : 'their'} projects belongs here</a>.</p>` : ''
  if (!all.length && !Object.keys(ext.by).length) return html`${head}${choose}<div class="none"><h2>Every piece of work stands here as a ticket</h2><p>Write the first one, give it to one of the team or to yourself, and move it as it goes on.</p>${open ? html`<a class="btn pri" href=${boardTo(cx, p, 'new')}>Write the first ticket</a>` : ''}</div>`
  return html`${head}${choose}${phone ? html`<div class="pbs" role="group" aria-label="Column">${p.columns.map((c) => html`<button type="button" class="ch" aria-pressed=${String(shown[0]?.id === c.id)} onclick=${() => cx.set({ col: c.id })}>${c.name} <span>${inColumn(p, c).length + others(c).length}</span></button>`)}</div>` : ''}
<div class="pbb" style=${`--n:${shown.length}`}>${shown.map((c) => { const l = filtered(cx, p, inColumn(p, c)), o = (cx.state.q ?? '').trim() ? [] : others(c), cap = c.kind === 'done' ? DONE_SHOWN : MANY_SHOWN, whole = c.kind === 'done' ? cx.state.allDone : cx.state.allOf?.[c.id], more = !whole && !(cx.state.q ?? '').trim() && l.length > cap, list = more ? [...l.slice(0, cap), ...l.slice(cap).filter((s) => s.id === cx.state.moved)] : l
    return html`<section key=${c.id} class="pbl" aria-label=${`${c.name}, ${l.length + o.length}`} ondragover=${d ? (e, el) => d.over(e, el) : null} ondragleave=${d ? (e, el) => d.out(e, el) : null} ondrop=${d ? (e, el) => d.drop(e, el, c) : null}><h2>${c.name} <span>${l.length + o.length}</span></h2>
${l.length || o.length ? html`<ol>${list.map((s) => ticketCard(cx, p, s, { drag: d }))}${o.slice(0, ELSEWHERE_SHOWN).map(elsewhereCard)}</ol>${o.length > ELSEWHERE_SHOWN ? html`<p class="pbe">and ${o.length - ELSEWHERE_SHOWN} more in ${o[0].from}</p>` : ''}` : html`<p class="pbe">${(cx.state.q ?? '').trim() ? 'None found' : c.kind === 'todo' ? 'Nothing waits' : c.kind === 'done' ? 'Nothing done yet' : 'Nothing here now'}</p>`}${more ? html`<button type="button" class="tx" onclick=${() => cx.set(c.kind === 'done' ? { allDone: true } : { allOf: { ...(cx.state.allOf ?? {}), [c.id]: true } })}>${l.length - list.length} more</button>` : ''}${c.id === p.columns.find((x) => x.kind === 'todo')?.id ? resting(cx, p) : ''}${c.kind === 'done' && p.away && c.id === p.columns.findLast((x) => x.kind === 'done').id ? html`<a class="pbol" href=${boardTo(cx, p, 'older')}>${p.away} older ${p.away === 1 ? 'one is' : 'ones are'} put away</a>` : ''}</section>` })}</div>${d ? html`<p class="pbe pbh">With a ticket in focus, Shift and ← or → moves it one column.</p>` : ''}<p class="pbsv"><a class="tx" href=${boardTo(cx, p, 'file')}>Bring tickets in from a file</a>, or <button type="button" class="tx" onclick=${() => saveFile(cx, p)}>save these as a file</button> for a spreadsheet</p>`
}
const firstFull = (p) => (p.columns.find((c) => c.kind !== 'done' && c.kind !== 'todo' && inColumn(p, c).length) ?? p.columns.find((c) => inColumn(p, c).length) ?? p.columns[0]).id

// ---- one ticket
const STATE = { waits: 'Waits for what comes before it', ready: 'Can begin', working: 'Being worked on', asks: 'Asks you', shown: 'Waits for your yes', stuck: 'Is stuck', done: 'Done', dropped: 'Left out' }
/** What a ticket says as plain text, to take elsewhere. */
export const asText = (p, s) => [`${s.key} ${s.title}`, `${p.name}, ${p.columns.find((c) => c.id === s.column)?.name ?? ''}, ${s.who ? nameIn(s.who) : 'you'}`, s.about, s.result ? `Result:\n${s.result}` : '', ...s.comments.map((c) => `${c.who ? nameIn(c.who) : 'You'}: ${c.text}`)].filter(Boolean).join('\n\n')
const linkOf = (cx, p, s) => `${location.origin}${location.pathname}${boardTo(cx, p, s.id)}`
function shareBox(cx, p, s) {
  const room = has('talk') && roomOf(p.room)
  const inChat = () => { typed(p.room, `${s.key} “${s.title}”`); location.hash = cx.href('talk', { sub: p.room }) }
  return html`<div class="pbx" role="group" aria-label="Share this ticket">${room ? html`<button type="button" class="btn xs" onclick=${inChat}>${icon('talk', 15)}Into the project’s chat</button>` : ''}<button type="button" class="btn xs" onclick=${() => copy(asText(p, s))}>${icon('copy', 15)}Copy as text</button><button type="button" class="btn xs" onclick=${() => copy(linkOf(cx, p, s))}>Copy its link</button></div>`
}
function comments(cx, p, s) {
  const st = cx.state, text = st.note ?? ''
  const send = async (e) => {
    e.preventDefault()
    const t = text.trim()
    if (!t) return
    if (await change(cx, (b) => post(at(p, `/steps/${s.id}/comments`), b), { body: { text: t } })) cx.set({ note: '' })
  }
  const doer = s.who && !OVER.includes(p.state) && s.state !== 'done' ? nameIn(s.who) : null
  return html`<section class="pbq" aria-label="Comments"><h2>Comments${s.comments.length ? html` <span>${s.comments.length}</span>` : ''}</h2>
${s.comments.length ? html`<ol>${s.comments.map((c) => html`<li key=${c.id}>${who(c.who, 28)}<div><p class="pbw"><b>${c.who ? nameIn(c.who) : 'You'}</b><span>${ago(c.at)}</span></p><div class=${c.who ? 'pbv k-vo' : 'pbv'}>${rich(c.text)}</div></div></li>`)}</ol>` : html`<p class="sm">Nothing is written on it yet. ${doer ? `${doer} reads what you write here, and takes it into the work.` : 'What you and the team write here stays with the ticket.'}</p>`}
<form class="pbf" onsubmit=${send}><label class="vh" for="pbn">Write on this ticket</label><textarea id="pbn" class="fd" rows="2" maxlength="2000" placeholder=${doer ? `Write to ${doer} about it` : 'Write on this ticket'} value=${text} oninput=${(_e, t) => { st.note = t.value; cx.draw() }} onkeydown=${(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send(e) }}></textarea><button type="submit" class="btn pri" ?disabled=${!text.trim()}>Write it</button></form></section>`
}
/** Why a ticket does not move: put aside, sent back from a check, or stuck, in the words that were given, and the way on. */
function why(cx, p, s, put) {
  const box = (head, words, more = '') => html`<div class="pby"><p><b>${head}</b>${words ? html` <span class="cpy">“${words}”</span>` : ''}</p>${more}</div>`
  // said also when it is done: a ticket must not look checked when only its builder could have
  if (s.unchecked) return box(`Nobody else checked it. ${s.builtBy ? nameIn(s.builtBy) : 'Whoever did it'} did it, and nobody else in the team checks.`, '')
  if (s.state === 'done' || OVER.includes(p.state)) return ''
  if (s.fromFile) return html`<div class="pby"><p><b>It came from a file and belongs to nobody yet.</b> Nobody works on it. Take it up and ${s.who ? `${nameIn(s.who)} has` : 'you have'} it, or choose somebody else under “Who does it” first.</p><button type="button" class="btn xs" onclick=${() => put({ on: true }, `“${short(s.title, 40)}” is taken up.`)}>Take it up</button></div>`
  if (s.aside) return box(`${s.who ? nameIn(s.who) : 'Somebody'} put it aside for now.`, s.aside, html`<button type="button" class="btn xs" onclick=${() => put({ on: true }, `“${short(s.title, 40)}” goes on.`)}>Go on with it</button>`)
  if (s.lab) return box('It waits for a result from the Lab, and goes on by itself then.', '')
  if (s.state === 'stuck' && p.lead && !s.up) return box(`It is stuck. ${nameIn(p.lead)} is in charge, and sees to it.`, s.said)
  if (s.rounds > 0 && !s.station && s.said) return box(s.rounds === 1 ? 'A check sent it back.' : `A check sent it back ${s.rounds} times.`, s.said)
  if (s.state === 'ready' && !s.station && s.said && s.result) return box('It came back, to be done differently.', s.said)
  return ''
}
function ticketView(cx, p, s, w) {
  const open = !OVER.includes(p.state) && s.state !== 'done', col = p.columns.find((c) => c.id === s.column), mine = w.filter((x) => x.step?.id === s.id && x.kind !== 'plan')
  const f = cx.state.edit, put = (body, words) => putStep(cx, p, s, body, words)
  const save = async (e) => { e.preventDefault(); if (f.title.trim() && await put({ title: f.title.trim(), about: f.about.trim() })) cx.set({ edit: null }) }
  // the day it has to be done by: shown where it has one, and one quiet line offers it where it has none
  const day = cx.state.day, ds = dueSays(s)
  const saveDay = async (e) => { e.preventDefault(); if (day.on && await put({ due: day.on, dueWhy: day.why.trim() || null })) cx.set({ day: null }) }
  const dayForm = () => html`<form class="pbdy" onsubmit=${saveDay}><label for="pbdo">The day</label><input id="pbdo" type="date" value=${day.on} oninput=${(e) => { day.on = e.target.value }} required><label for="pbdw">Why it cannot move</label><input id="pbdw" maxlength="120" value=${day.why} placeholder="The hall is free only until then" oninput=${(e) => { day.why = e.target.value }}><div class="tg"><button class="btn xs pri">Keep it</button>${s.due ? html`<button type="button" class="btn xs" onclick=${async () => { if (await put({ due: null })) cx.set({ day: null }) }}>No day</button>` : ''}<button type="button" class="btn xs qt" onclick=${() => cx.set({ day: null })}>Never mind</button></div></form>`
  const setDay = () => cx.set({ day: { on: s.due?.on ?? '', why: s.due?.why ?? '' } })
  const can = open && ['waits', 'ready', 'working'].includes(s.state), g = s.progress
  const what = f ? html`<form class="pbu" onsubmit=${save}><label for="pbti">What is to do</label><input id="pbti" class="fd" maxlength="120" value=${f.title} oninput=${(_e, t) => { f.title = t.value; cx.draw() }}><label for="pbab">What matters in it</label><textarea id="pbab" class="fd" rows="6" maxlength="2000" value=${f.about} oninput=${(_e, t) => { f.about = t.value }}></textarea><div class="tg"><button type="submit" class="btn pri" ?disabled=${!f.title.trim()}>Keep it</button><button type="button" class="btn qt" onclick=${() => cx.set({ edit: null })}>Never mind</button></div></form>`
    : html`<h1>${s.title}</h1>${s.about ? html`<div class="pbd">${rich(s.about)}</div>` : html`<p class="sm">Nothing is written about it yet.</p>`}${can ? html`<div><button type="button" class="tx" onclick=${() => cx.set({ edit: { title: s.title, about: s.about } })}>${s.about ? 'Change the words' : 'Say what matters in it'}</button></div>` : ''}`
  // what it costs its person: shown where it costs something, one quiet line offers it where it does not; it can be said of a done one too
  const cost = cx.state.cost, live_ = !OVER.includes(p.state) && !p.endless
  const saveCost = async (e) => { e.preventDefault(); const n = Number(String(cost.n).replace(',', '.')); if (n > 0 && await put({ cost: n })) cx.set({ cost: null }) }
  const costForm = () => html`<form class="pbdy" onsubmit=${saveCost}><label for="pbco">What it costs you</label><input id="pbco" inputmode="decimal" maxlength="12" value=${cost.n} placeholder="1200" oninput=${(e) => { cost.n = e.target.value }} required><div class="tg"><button class="btn xs pri">Keep it</button>${s.cost ? html`<button type="button" class="btn xs" onclick=${async () => { if (await put({ cost: null })) cx.set({ cost: null }) }}>It costs nothing</button>` : ''}<button type="button" class="btn xs qt" onclick=${() => cx.set({ cost: null })}>Never mind</button></div></form>`
  const a = s.again, setAgain = (v) => { const [every, on] = v.split(':'); return put({ again: v ? { every, on: Number(on) } : null }) }
  const rounds = a?.past.length ? html`<section class="pbr"><h2>Rounds before this one</h2><ol class="pbro">${a.past.map((r) => html`<li><b>Round ${r.round}</b><span class="sm">${when(r.at)}${r.by ? `, ${r.by}` : ''}</span>${r.result ? html`<div class="pbd">${rich(r.result)}</div>` : ''}</li>`)}</ol></section>` : ''
  const there = something(s) ? html`<section class="pbr"><h2>${s.state === 'done' ? 'What came of it' : 'What is there so far'}</h2>${s.result ? html`<div class="pbd">${rich(s.result)}</div>` : g?.text ? html`<div class="pbd">${rich(g.text)}</div>` : ''}${files(s.files.length ? s.files : g?.files ?? [])}</section>` : ''
  const fact = (name, value) => html`<div><dt>${name}</dt><dd>${value}</dd></div>`
  const back = async () => { if (await put({ away: false }, `${s.key} is on the board again.`)) { cx.state.one = null; cx.state.older = null } }
  return html`<div class="pbo"><a class="btn bk qt" href=${boardTo(cx, p, ...(s.away ? ['older'] : []))}>${s.away ? 'Put away' : 'Board'}</a>${s.away ? html`<div class="pbaw" role="note"><p><b>Put away ${when(s.away)}.</b> It is kept as it was and is no longer on the board.</p>${OVER.includes(p.state) ? '' : html`<button type="button" class="btn xs" onclick=${back}>Bring it back</button>`}</div>` : ''}${mine.map((x) => wants(cx, p, x))}
<div class="pbz"><article class="k-up"><div class="k-in">${whose({ sign: s.fromFile ? nobody : who(s.who, 22), name: s.fromFile ? 'Nobody yet' : s.who ? nameIn(s.who) : 'You', from: `${s.key}, ${p.name}`, right: nowOf(p, s) || (restsAs(p, s) ? chip(restsAs(p, s)) : '') })}${what}${g?.of > 1 && s.state === 'working' ? html`<div class="pbg">${segs(Array.from({ length: Math.min(g.of, 40) }, (_, i) => (i < g.done ? 'ok' : i === g.done ? 'go' : '')), `${g.done} of ${g.of} done`)}<span class="sm" aria-hidden="true">${g.done} of ${g.of} done, ${when(g.at)}</span></div>` : ''}${why(cx, p, s, put)}${there}${rounds}${comments(cx, p, s)}</div></article>
<aside class="k-card" aria-label="About this ticket"><dl class="pba">${fact('Where it stands', open && p.columns.length ? pick({ value: s.column, label: 'Column', options: p.columns.map((c) => ({ value: c.id, label: c.name })), onchange: (v) => move(cx, p, s, v) }) : col?.name ?? '')}
${fact('Who does it', open && s.state !== 'shown' ? pick({ value: s.who?.id ?? YOU, label: 'Who does it', options: people(p), onchange: (v) => put({ who: idOr(v) }) }) : s.who ? nameIn(s.who) : 'You')}
${fact('How soon', open ? pick({ value: s.priority ?? 'normal', label: 'How soon', options: HOW_SOON, onchange: (v) => put({ priority: v }) }) : HOW_SOON.find((x) => x.value === (s.priority ?? 'normal')).label)}
${day ? fact('Has to be by', dayForm()) : s.due ? fact('Has to be by', html`<b>${dayOf(s.due.on)}</b>${ds ? html` ${chip(ds[0], ds[1])}` : ''}${s.due.why ? html`<span class="pbdw">It cannot move: ${s.due.why}</span>` : ''}${can ? html`<button type="button" class="tx" onclick=${setDay}>Change the day</button>` : ''}`) : ''}
${!OVER.includes(p.state) && !p.endless && (a || cx.state.again) ? fact('Comes back', html`${pick({ value: a ? `${a.every}:${a.on}` : '', label: 'Comes back', options: againOptions(a), onchange: setAgain })}${a ? html`<span class="pbdw">${a.late ? html`Round ${a.round} is still open, and its next day is here. ${chip('Due again', 'need')} Done now counts once. <button type="button" class="btn xs" onclick=${() => put({ skip: true }, `Round ${a.round} is left out.`)}>Skip round ${a.round}</button>` : s.state === 'done' ? `Round ${a.round} is done. Round ${a.round + 1} begins ${a.next ? dayOf(a.next) : 'then'}.` : `This is round ${a.round}.${a.next ? ` The next begins ${dayOf(a.next)}.` : ''}`}</span>` : ''}`) : a ? fact('Comes back', againSays(a)) : ''}
${cost ? fact('Costs you', costForm()) : s.cost ? fact('Costs you', html`<b>${coins(p, s.cost.amount)}</b> ${chip(s.cost.paid ? 'Paid' : 'Promised', s.cost.paid ? 'ok' : '')}<span class="pbdw">Your own money. Evoflock only keeps count.</span>${live_ ? html`<span class="tg"><button type="button" class="btn xs" onclick=${() => put({ paid: !s.cost.paid })}>${s.cost.paid ? 'Not paid yet' : 'It is paid'}</button><button type="button" class="tx" onclick=${() => cx.set({ cost: { n: String(s.cost.amount) } })}>Change it</button></span>` : ''}`) : ''}
${s.outside ? html`${fact('Waits for', html`<b>${s.outside.who}</b>`)}${fact('Asked', when(s.outside.asked))}${s.outside.look ? fact('Looks again', html`${when(s.outside.look)}<span class="pbdw">${s.who ? nameIn(s.who) : 'You'} ${s.who ? 'is woken then' : 'look then'}</span>`) : ''}` : ''}
${fact('Now', s.fromFile ? 'Rests as it came from a file' : s.outside ? 'Waits for somebody outside' : s.aside ? 'Put aside for now' : s.lab ? 'Waits for the Lab' : s.station && ['ready', 'working'].includes(s.state) ? (s.station === 'check' ? 'Is being checked' : 'Is being sent out') : STATE[s.state] ?? '')}${s.after.length ? fact('Comes after', here(p).filter((x) => s.after.includes(x.n)).map((x) => html`<a class="pbaf" href=${boardTo(cx, p, x.id)}>${x.key}<span>${x.title}</span></a>`)) : ''}${fact(s.state === 'done' ? 'Done' : 'Like this since', when(s.state === 'done' ? s.handedAt ?? s.since : s.since))}</dl>
${can && !s.due && !day ? html`<button type="button" class="tx pbda" onclick=${setDay}>Give it a day it has to be by</button>` : ''}${live_ && !s.cost && !cost ? html`<button type="button" class="tx pbda" onclick=${() => cx.set({ cost: { n: '' } })}>Say what it costs you</button>` : ''}${can && !a && !cx.state.again && !p.endless ? html`<button type="button" class="tx pbda" onclick=${() => cx.set({ again: true })}>Let it come back</button>` : ''}${shareBox(cx, p, s)}${byId(s.who?.id)?.alive ? html`<button type="button" class="btn xs" onclick=${() => cx.talkTo({ creature: s.who.id, about: `${s.key} ${s.title}` })}>Talk with ${nameIn(s.who)} about it</button>` : ''}</aside></div></div>`
}

// ---- a new ticket
function newView(cx, p) {
  const said = handedTicket(p.id)
  if (said) cx.state.fresh = null
  const f = (cx.state.fresh ??= { title: '', about: '', who: p.lead?.id ?? YOU, priority: 'normal', now: false, ...said }), set = (o) => { Object.assign(f, o); cx.draw() }
  const doing = p.columns.find((c) => c.kind === 'doing'), run = p.state === 'running'
  const add = async (e) => {
    e.preventDefault()
    if (!f.title.trim()) return
    const r = await change(cx, (b) => post(at(p, '/steps'), b), { body: { title: f.title.trim(), about: f.about.trim(), who: idOr(f.who), after: [], priority: f.priority, ...(f.now && doing ? { column: doing.id } : {}), ...(f.due ? { due: f.due } : {}), ...(f.again ? { again: { every: f.again.split(':')[0], on: Number(f.again.split(':')[1]) } } : {}), ...(Number(String(f.cost ?? '').replace(',', '.')) > 0 ? { cost: Number(String(f.cost).replace(',', '.')) } : {}) }, words: (v) => `${v.project.steps.at(-1).key} is on the board.` })
    if (r) { cx.state.fresh = null; location.hash = f.back ?? boardTo(cx, p) }
  }
  const away = f.back ?? boardTo(cx, p), leave = () => { if (f.back) cx.state.fresh = null }
  return html`<div class="pbo"><a class="btn bk qt" href=${away} onclick=${leave}>${f.back ? 'Talk' : 'Board'}</a><form class="k-card pbu new" onsubmit=${add}><h1>New ticket</h1>
<label for="pbti">What is to do</label><input id="pbti" class="fd" maxlength="120" autocomplete="off" value=${f.title} oninput=${(_e, t) => set({ title: t.value })}>
<label for="pbab">What matters in it</label><textarea id="pbab" class="fd" rows="5" maxlength="2000" placeholder="What it is for, what must be true when it is done" value=${f.about} oninput=${(_e, t) => { f.about = t.value }}></textarea>
<div class="pby"><label>Who does it ${pick({ value: f.who, label: 'Who does it', options: people(p), onchange: (v) => set({ who: v === YOU ? v : Number(v) }) })}</label><label>How soon ${pick({ value: f.priority, label: 'How soon', options: HOW_SOON, onchange: (v) => set({ priority: v }) })}</label></div>
${doing && f.who !== YOU ? html`<label class="jck"><input type="checkbox" ?checked=${f.now} onchange=${(_e, t) => set({ now: t.checked })}>${run ? `Begin now: ${nameIn(p.team.find((x) => x.id === f.who) ?? { id: f.who, name: null })} is woken for it` : `Put it into ${doing.name}, to begin when the project starts`}</label>` : ''}
${p.endless ? '' : f.more ? html`<div class="pby pbmo" role="group" aria-label="More about it"><label for="pbnd">Has to be by<input id="pbnd" class="fd" type="date" value=${f.due ?? ''} oninput=${(e) => { f.due = e.target.value }}></label><label>Comes back ${pick({ value: f.again ?? '', label: 'Comes back', options: againOptions(null), onchange: (v) => set({ again: v }) })}</label><label for="pbnc">Costs you<input id="pbnc" class="fd" inputmode="decimal" maxlength="12" placeholder="Nothing" value=${f.cost ?? ''} oninput=${(e) => { f.cost = e.target.value }}></label></div>` : html`<div><button type="button" class="tx" aria-expanded="false" onclick=${() => set({ more: true })}>More</button><span class="sm"> a day, coming back, what it costs you</span></div>`}
<div class="tg"><button type="submit" class="btn pri" ?disabled=${!f.title.trim()}>Add it</button><a class="btn qt" href=${away} onclick=${leave}>Never mind</a></div></form></div>`
}

// ---- its columns
const KINDS = [{ value: 'todo', label: 'Waits to begin' }, { value: 'doing', label: 'Is worked on' }, { value: 'review', label: 'Is looked at' }, { value: 'out', label: 'Goes out' }, { value: 'done', label: 'Is done' }]
const MAX_COLUMNS = 8, MIN_COLUMNS = 3
/** The columns of this board: renamed, added, taken away and put in order. A ticket stands in the column of what it is now, so
 *  each column says of which kind it is, and they go from what waits to what is done. */
function columnsView(cx, p) {
  const l = (cx.state.cols ??= p.columns.map((c) => ({ ...c }))), draw = () => cx.draw(), same = JSON.stringify(l) === JSON.stringify(p.columns), named = l.every((c) => c.name.trim())
  const swap = (i, j) => { if (j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; draw() }
  const done = () => { cx.state.cols = null; location.hash = boardTo(cx, p) }
  const keep = async (e) => { e.preventDefault(); if (await change(cx, (b) => patch(at(p), b), { body: { columns: l.map((c) => ({ id: c.id, name: c.name.trim(), kind: c.kind })) }, words: 'The board has these columns now.' })) done() }
  const usual = async () => { if (await change(cx, (b) => patch(at(p), b), { body: { columns: null }, words: 'The board has Evoflock’s columns again.' })) done() }
  const b = (name, pic, go, off) => html`<button type="button" class="rnd" aria-label=${name} data-tip=${name} ?disabled=${off} onclick=${go}>${pic}</button>`
  return html`<div class="pbo"><a class="btn bk qt" href=${boardTo(cx, p)} onclick=${() => { cx.state.cols = null }}>Board</a><form class="k-card pbu new" onsubmit=${keep}><h1>Columns of this board</h1><p class="sm">A ticket stands in the column of what it is now, and moves on by the work. So each column says what is true of the tickets in it, and the columns go from what waits to what is done. Two columns can be of one kind, such as “Script” and “Voice and cut”: then you and whoever is in charge say in which a ticket stands.</p>
<ol class="pbj">${l.map((c, i) => html`<li key=${c.id ?? `n${c.n}`}><label class="vh" for=${`pbc${i}`}>Name of column ${i + 1}</label><input id=${`pbc${i}`} class="fd" maxlength="30" autocomplete="off" value=${c.name} oninput=${(_e, t) => { c.name = t.value; draw() }}>${pick({ value: c.kind, label: `What is true of tickets in column ${i + 1}`, options: KINDS, onchange: (v) => { c.kind = v; draw() } })}<span class="pbjb">${b(`Column ${i + 1}: earlier`, html`<span class="flp">${icon('next', 16)}</span>`, () => swap(i, i - 1), i === 0)}${b(`Column ${i + 1}: later`, icon('next', 16), () => swap(i, i + 1), i === l.length - 1)}${b(`Column ${i + 1}: take away`, icon('close', 16), () => { l.splice(i, 1); draw() }, l.length <= MIN_COLUMNS)}</span></li>`)}</ol>
${l.length < MAX_COLUMNS ? html`<div><button type="button" class="tx" onclick=${() => { const at_ = Math.max(1, l.findLastIndex((c) => c.kind === 'doing') + 1); l.splice(at_, 0, { n: Date.now(), name: '', kind: 'doing' }); draw(); cx.el.querySelector(`#pbc${at_}`)?.focus() }}>Add a column</button></div>` : ''}
<div class="tg"><button type="submit" class="btn pri" ?disabled=${same || !named}>Keep them</button><a class="btn qt" href=${boardTo(cx, p)} onclick=${() => { cx.state.cols = null }}>Never mind</a><span class="gap"></span>${p.ownColumns ? html`<button type="button" class="btn" onclick=${usual}>Back to Evoflock’s columns</button>` : ''}</div></form></div>`
}

/** What is open of the board, by the address. */
/** The tickets that were put away from the board: single lines, the newest first, with a search. Each opens as before. */
function olderView(cx, p) {
  const o = (cx.state.older ??= { q: '', for: null, list: null, total: 0 })
  const ask = async () => { const q = o.q.trim(); o.for = q; try { const r = await get(`${at(p, '/away')}${q ? `?q=${encodeURIComponent(q)}` : ''}`); if (o.for === q) { o.list = r.steps; o.total = r.total } } catch { if (o.for === q) { o.list = []; o.total = 0 } } cx.draw() }
  if (o.for !== o.q.trim()) void ask()
  return html`<div class="pbo"><a class="btn bk qt" href=${boardTo(cx, p)}>Board</a><section class="k-card pbov"><h1>Put away</h1><p class="sm">Done for more than 45 days. They keep their numbers, are found and counted as before, and open from here. On a ticket, “Bring it back” puts it on the board again.</p>
<label class="pbq"><span class="vh">Find among them</span><input class="fd" type="search" placeholder="Find among them" value=${o.q} oninput=${(_e, i) => { o.q = i.value; cx.draw() }}></label>
${o.list === null ? html`<p class="sm" role="status">Fetching them.</p>` : o.list.length ? html`<ol class="pbov_">${o.list.map((s) => html`<li><a href=${boardTo(cx, p, s.id)}><span class="k-mono">${s.key}</span><span class="t">${s.title}</span><span class="d">${s.who ? nameIn(s.who) : 'You'}, ${s.state === 'dropped' ? 'left out' : 'done'} ${when(s.since)}</span></a></li>`)}</ol>${o.total > o.list.length ? html`<p class="sm">The newest ${o.list.length} of ${o.total}. Find the others by a word or their number.</p>` : ''}` : html`<p class="sm">${o.q.trim() ? 'None of them has these words.' : 'Nothing is put away.'}</p>`}</section></div>`
}
export function board(cx, p, w) {
  const x = cx.sub[2]
  if (x === 'older') return olderView(cx, p)
  if (x === 'file') return fileView(cx, p, { boardTo, saveFile })
  let s = /^\d+$/.test(x ?? '') ? here(p).find((t) => t.id === Number(x)) : null
  // one that was put away is not among what the page was sent: it is fetched when it is opened
  if (!s && /^\d+$/.test(x ?? '') && p.away) {
    const one = (cx.state.one ??= {})
    if (one.id !== Number(x)) { one.id = Number(x); one.step = undefined; void get(at(p, `/steps/${x}`)).then((r) => { if (one.id === Number(x)) one.step = r.step }, () => { if (one.id === Number(x)) one.step = null }).then(() => cx.draw()) }
    if (one.step === undefined) return html`<div class="pbo"><p class="sm" role="status">Fetching it.</p></div>`
    s = one.step
  }
  if (x === 'new' && !OVER.includes(p.state)) return newView(cx, p)
  if (x === 'columns' && !OVER.includes(p.state)) return columnsView(cx, p)
  if (x && !['new', 'columns'].includes(x) && !s) return html`<div class="none"><h1>There is no such ticket</h1><p>It may have been left out of the project.</p><a class="btn pri" href=${boardTo(cx, p)}>See the board</a></div>`
  return s ? ticketView(cx, p, s, w) : boardView(cx, p)
}
