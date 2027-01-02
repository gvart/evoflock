// Everything (#/work), and the work of one agent (#/work/in/<its room>): what is for you, then each active project as a card (project-card.js; the finished ones on a press), the jobs of today as lines, and folded below them what
// begins by itself, what comes later and what is done; and the form for something new. A press opens it: jobs.js, projects.js, starts.js.
import { get, of } from '../lib/api.js'
import { menuFor } from '../lib/menu.js'
import { usd } from '../lib/jar.js'
import { chat, roomOf } from '../lib/chat.js'
import { has } from '../lib/features.js'
import { byId, house, nameOf, refresh, takeProjects } from '../lib/house.js'
import { allWaiting, halted, MANY } from '../lib/waiting.js'
import { face as faceOf, titleOf } from '../lib/need-list.js'
import { inPlace, placeOf } from '../lib/places.js'
import { ago, clock, dayKey } from '../lib/time.js'
import { hill, live, seg, segs } from '../lib/parts.js'
import { did, icon, isPhone, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { chosen, form, spreads } from './jobs-form.js'
import { able, copy, face, remove, short } from './jobs-parts.js'
import { farSays } from '../lib/work-card.js'
import { aboutWaits, linkTo, nameOfRoom, others } from './talk-waiting.js'
import { appMark } from './talk-parts.js'
import { projectCard } from './project-card.js'
import { FITS, foldJobs, partsOf, rowsOf, WORDS } from './work-rows.js'

const PICS = { w: 'ask', r: 'eye', g: 'jobs', p: 'day', d: 'check' }
/** So many rows at first where there are very many. */
const SOME = 60

const whoIs = (w, size) => (w === FITS ? html`<span class="wku">${icon('people', 20)}</span>` : w ? face(w, size, { awake: true }) : html`<span class="wku">${icon('smile', 22)}</span>`)
const namesOf = (r) => r.who.map((w) => (w ? w.name ?? `Agent ${w.id}` : 'You')).join(', ')
function row(cx, r) {
  const names = namesOf(r)
  return html`<li key=${r.key}><a class="wkr" data-cx=${r.job ? 'job' : null} data-id=${r.job?.id} href=${cx.href(...r.to)}><span class=${`wks ${r.s}`}>${icon(PICS[r.s])}<span class="vh">${WORDS[r.s]}: </span></span><span class="wkt"><span class="el">${r.title}</span>${r.fresh ? html`<span class="nwd" role="img" aria-label="new"></span>` : ''}</span><span class="wkf" title=${names}>${r.who.slice(0, 3).map((w) => whoIs(w, 32))}${r.who.length > 3 ? html`<span class="sm">+${r.who.length - 3}</span>` : ''}<span class="vh">${names}</span></span><span class=${`wkh el${'wr'.includes(r.s) ? ` ${r.s}` : ''}`}>${r.how}</span><span class="wkw sm el">${r.when}</span><span class="wkc sm">${r.cost}</span></a></li>`
}
const menuOf = (r) => ({ 'data-cx': r.job ? 'job' : null, 'data-id': r.job?.id })
/** One thing that is for you, as a card with the one who waits. */
function forYou(cx, r) {
  const m = menuOf(r)
  return html`<li key=${r.key}><a class=${`wyc ${r.s}`} data-cx=${m['data-cx']} data-id=${m['data-id']} href=${cx.href(...r.to)}><span class="wyf">${whoIs(r.who[0] ?? null, 64)}${icon(r.s === 'w' ? 'ask' : 'eye', 24)}</span><b>${r.how}</b><span class="wyt">${r.title}</span><span class="sm">${[namesOf(r), r.when].filter(Boolean).join(', ')}</span></a></li>`
}
/** What is asked in a chat and is no work: it is answered there. */
const HOW_ = { stops: 'Your answer', calm: 'When you can', look: 'Look at it', know: 'Good to know' }
const asked = ({ e, room }) => html`<li key=${`e${e.key}`}><a class=${`wyc ${e.part === 'stops' ? 'w' : 'r'}`} href=${linkTo(e)}><span class="wyf">${e.items[0].id === null ? appMark(54) : faceOf(e.items[0], 64)}${icon(e.part === 'look' ? 'eye' : 'ask', 24)}</span><b>${e.items[0].kind === 'failed' ? 'Can’t work' : HOW_[e.part]}</b><span class="wyt">${titleOf(e)}</span><span class="sm">${[nameOfRoom(room), e.at ? ago(e.at) : ''].filter(Boolean).join(', ')}</span></a></li>`
const OVER = ['done', 'ended'], LOOP = 'M4 9a6.500 6.500 0 0 1 11.500-2.500L17 8M17 4v4h-4M16 11a6.500 6.500 0 0 1-11.500 2.500L3 12M3 16v-4h4', SOME_CARDS = 5
/** So many projects are cards; the rest are lines below them. */
const CARDS = 6, PIECES = 12
/** How far a job is, drawn: a piece for each part it counts, or for each tenth where there are many. */
function far(r) {
  const g = r.far ?? r.job?.run?.progress
  if ((r.s !== 'g' && !r.far) || !g?.of) return ''
  const n = Math.min(g.of, PIECES), done = Math.floor((g.done / g.of) * n)
  return segs(Array.from({ length: n }, (_, i) => (i < done ? 'ok' : i === done && !g.still ? 'go' : '')))
}
/** One job, or a project that has no card, as a line. */
function line(cx, r) {
  const m = menuOf(r), awake = r.s === 'g' && r.who.some((w) => byId(w?.id)?.awake)
  return html`<li key=${r.key}><a class="wjl" data-cx=${m['data-cx']} data-id=${m['data-id']} href=${cx.href(...r.to)}><span class="wjf">${r.who.slice(0, 3).map((w) => whoIs(w, 24))}</span><b class="el">${namesOf(r)}</b><span class="wjt el">${r.title}</span><span class="wjh">${far(r)}<span class="el" title=${r.how}>${r.how}</span></span><span class="wjw sm el">${r.when}</span><span class="wje">${r.s === 'd' ? html`<i class="ok">${icon('check', 16, 2.4)}</i><span class="vh">Done</span>` : awake ? live(html`<span class="vh">at work now</span>`) : ''}</span></a></li>`
}
const whole = (r) => /^whole/.test(r.key), ofIt = (r) => /^p\d/.test(r.group ?? '')
/** Beside each other as many as fit, each as high as it is, with no holes below the short ones. */
function columns(l) {
  const n = isPhone() ? 1 : Math.max(1, Math.min(l.length, 3, Math.floor((innerWidth - 330) / 320)))
  return Array.from({ length: n }, (_, i) => l.filter((_x, j) => j % n === i))
}
/** What is ready to be looked at since this morning: it stands above, and counts as done. */
const rowsToday = (d, isNow) => rowsOf({ jobs: d.jobs.filter((j) => j.came && j.state === 'ready') }).filter((r) => r.s === 'r' && isNow(r))
/** The page in its parts: which projects are cards, and what stands as a line. Of the projects it shows the active ones, or with `over` the finished ones. */
function sorted(d, p, over) {
  const waiting = d.projects?.waiting ?? [], waits = (x) => waiting.filter((w) => w.project === x.id), rank = (x) => (waits(x).length ? 0 : x.state === 'paused' ? 2 : 1), isOver = (x) => OVER.includes(x.state) && !waits(x).length, all = d.projects?.projects ?? []
  const active = all.filter((x) => !isOver(x)).sort((a, b) => rank(a) - rank(b) || b.id - a.id), past = all.filter(isOver).sort((a, b) => b.endedAt - a.endedAt), seen = over && past.length ? past : active
  const cards = seen.slice(0, CARDS), rest = new Set(seen.slice(CARDS).map((x) => `${seen === past ? 'p' : 'whole'}${x.id}`)), shown = new Set(cards.map((x) => `p${x.id}`)), today = dayKey(Date.now())
  const single = (r) => !whole(r), now_ = (r) => r.at && dayKey(r.at) === today
  // what begins today says so by its hour alone
  const soon = p.later.filter((r) => single(r) && r.job?.nextAt && dayKey(r.job.nextAt) === today).map((r) => ({ ...r, how: r.job.nextAt < Date.now() - 60_000 ? 'Was to begin, and has not yet' : 'Begins later today' })), isNow = (r) => r.job && now_(r), done = p.done.filter(isNow).map((r) => ({ ...r, how: [r.how, r.cost].filter(Boolean).join(', ') })), left = p.done.filter((r) => r.job && !isNow(r))
  return { cards: cards.map((x) => [x, waits(x)]), active: active.length, past: past.length, fresh: past.some((x) => x.fresh > 0), over: seen === past, more: [...p.way, ...p.later, ...p.self, ...p.done].filter((r) => rest.has(r.key)), you: p.you.filter((r) => !(ofIt(r) && shown.has(r.group))),
    jobs: foldJobs([...p.way.filter(single), ...soon, ...done], d.starts, rowsToday(d, now_)), self: p.self.filter(single), later: p.later.filter((r) => single(r) && !soon.some((x) => x.key === r.key)), done: left }
}
/** The projects: the active ones, and on a press those that are over. */
function projects(cx, p) {
  const to = (over) => () => cx.set({ over }), views = p.past ? seg([{ name: `Active ${p.active}`, on: !p.over, onclick: to(false) }, { name: html`<span>Finished ${p.past}${p.fresh ? html` <span class="nwd" role="img" aria-label="new"></span>` : ''}</span>`, on: p.over, onclick: to(true) }], 'Which projects') : ''
  return html`<section aria-label="Projects"><div class="wph"><h2>Projects${views ? '' : html` <small>${p.active}</small>`}</h2>${views}</div>${p.cards.length ? html`<div class="wpj">${columns(p.cards).map((l, i) => html`<ul key=${i}>${l.map(([x, w]) => projectCard(cx, x, w))}</ul>`)}</div>` : html`<p class="sm">No project is active just now.</p>`}${p.more.length ? html`<ul class="wjs" aria-label="More projects">${p.more.map((r) => line(cx, r))}</ul>` : ''}</section>`
}
/** Several that stopped, as after a restart of the computer: one trouble and one press, so that it does not hide what is asked of you. */
const halt = (l) => { const names = l.map((x) => x.e.items[0].name); return html`<li key="halt"><button type="button" class="wyc w" onclick=${() => did(() => Promise.all(l.map((x) => of(x.e.items[0].id).post('/command', { do: 'wake-now' }))), 'Trying to start them again.').then((ok) => ok && refresh())}><span class="wyf">${faceOf(l[0].e.items[0], 64)}${icon('undo', 24)}</span><b>Start them again</b><span class="wyt">${names.length} agents have stopped</span><span class="sm">${names.slice(0, 2).join(', ')} and ${names.length - 2} more</span></button></li>` }
/** Of one agent: the projects of several that it is part of, each with what it does there now. */
const PART = { asks: 'asks you', shown: 'shows you', stuck: 'is stuck', working: 'at work' }
function partIn(cx, its) {
  const l = (cx.data.projects?.projects ?? []).filter((p) => !p.alone && !OVER.includes(p.state) && p.team.some((w) => String(w.id) === String(its.id)))
  if (!l.length) return ''
  const doing = (p) => { if (p.state === 'planned' && String(p.lead?.id) === String(its.id)) return ['Its plan', 'waits for your yes', true]; const mine = p.steps.filter((x) => String(x.who?.id) === String(its.id)), now = ['asks', 'shown', 'stuck', 'working'].map((k) => mine.find((x) => x.state === k)).find(Boolean), next = mine.find((x) => x.state === 'ready'); return now ? [now.title, PART[now.state], now.state !== 'working'] : next ? [next.title, 'next', false] : [String(p.lead?.id) === String(its.id) ? 'Is in charge' : 'Has nothing there right now', '', false] }
  return html`<section aria-label="In projects"><h2>In projects <small>${l.length}</small></h2><ul class="wjs">${l.map((p) => { const [what, how, need] = doing(p); return html`<li key=${p.id}><a class="wjl inp" href=${cx.href('projects', { sub: p.id })}><span class="wjf">${p.team.slice(0, 3).map((w) => whoIs(w, 24))}</span><span class="wjt el">${p.name}</span><span class="wjh"><span class="el">${what}${how ? html`, <span class=${need ? 'ned' : null}>${how}</span>` : ''}</span></span><span class="wjw sm el">${farSays(p)}</span></a></li>` })}</ul></section>`
}
/** How much waits on the cards of these projects, counted as the menu counts it. */
const inCards = (cards, its) => { const ids = new Set(cards.map(([x]) => String(x.id))); return has('talk') && chat.loaded && house.needs && !its ? allWaiting().filter(({ e }) => ids.has(String(e.items[0].wait?.project?.id))).length : cards.reduce((n, [, w]) => n + w.length, 0) }
function list(cx, d, parts, asks, its) {
  const s = cx.state, older = s.older ?? cx.data.older ?? 0, p = sorted(d, parts, s.over), any = p.active + p.past > 0, down = asks.filter((x) => halted(x.e)), many = down.length >= MANY, all = [...(many ? [halt(down)] : []), ...asks.filter((x) => x.e.part === 'stops' && !(many && halted(x.e))).map(asked), ...p.you.map((r) => forYou(cx, r)), ...asks.filter((x) => x.e.part !== 'stops').map(asked)], few = s.cards ? all : all.slice(0, SOME_CARDS)
  const folds = [['self', 'By themselves', LOOP], ['later', 'Not started', 'day'], ['done', 'Finished jobs', 'check']].filter(([k]) => p[k].length || (k === 'done' && older)), open = folds.find(([k]) => k === s.open), l = open ? p[open[0]] : [], some = s.more ? l : l.slice(0, SOME)
  // the number is the one of the menu and of Home: what stands on the card of a project is among it, a finished job to look at is not
  const ready = p.you.reduce((n, r) => n + (r.s === 'r' ? r.n ?? 1 : 0), 0), jobs = p.jobs.reduce((n, r) => n + (r.n ?? 1), 0), below = inCards(p.cards, its), n = all.length - p.you.filter((r) => r.s === 'r').length + below
  const where = [below ? (below === n ? (n === 1 ? 'It stands in its project below.' : 'They stand in their projects below.') : `${below} of them in the projects below.`) : '', ready && n ? `${ready === 1 ? 'One finished job is' : `${ready} finished jobs are`} ready to look at.` : ''].filter(Boolean).join(' ')
  return html`${all.length || below ? html`<section aria-label="Waits for you"><h2>${n ? 'Waits for you' : 'Ready to look at'} <small>${n || ready}</small></h2>${where ? html`<p class="sm">${where}</p>` : ''}${few.length ? html`<ul class="wy">${few}</ul>` : ''}${few.length < all.length ? html`<button type="button" class="tx" onclick=${() => cx.set({ cards: true })}>Show all ${all.length}</button>` : ''}</section>` : ''}
${any ? projects(cx, p) : ''}
${p.jobs.length ? html`<section aria-label="Jobs today"><h2>Jobs today <small>${jobs}</small></h2><ul class="wjs">${p.jobs.map((r) => line(cx, r))}</ul></section>` : any ? '' : html`<p class="sm">${its ? `${nameOf(its)} has no job of its own just now.` : 'Nobody works on anything just now.'}</p>`}${its ? partIn(cx, its) : ''}
${folds.length ? html`<section class="wf"><div>${folds.map(([k, name, pic]) => html`<button type="button" aria-expanded=${String(s.open === k)} onclick=${() => cx.set({ open: s.open === k ? null : k, more: false })}>${icon(pic, 20)}<span class="el">${name}</span><span class="sm">${p[k].length + (k === 'done' && !its ? older : 0) || ''}</span></button>`)}</div>
${open ? html`<ul aria-label=${open[1]}>${some.map((r) => row(cx, r))}</ul>${some.length < l.length ? html`<button type="button" class="tx" onclick=${() => cx.set({ more: true })}>Show all ${l.length}</button>` : open[0] === 'done' && older ? html`<button type="button" class="tx" aria-disabled=${s.bringing ? 'true' : null} onclick=${() => bring(cx)}>${s.bringing ? 'Bringing them' : its ? 'Look through older ones' : `Show older, ${older} more`}</button>` : ''}` : ''}</section>` : ''}`
}

/** What everyone used today, asked for once a minute: it is counted anew each time. */
let costs = { at: 0, usd: 0 }
async function spentToday(signal) {
  if (Date.now() - costs.at > 60_000) {
    const now = get('/costs', signal).then((c) => { costs = { at: Date.now(), usd: (c.models ?? []).reduce((n, m) => n + (m.today ?? 0), 0) } })
    // the page does not wait for a newer sum: it has it when it asks the next time
    if (costs.at) now.catch(() => {}); else await now
  }
  return costs.usd
}
/** While nothing was ever asked: what this page is for, in three steps, so that half of it isn't empty. */
const HOW = html`<ol class="wkhow" aria-label="How work goes">${[['ask', 'You say what you need', 'One sentence is enough.'], ['jobs', 'An agent does it', 'You can leave, it goes on without you.'], ['check', 'The result waits here', 'Look at it when you like.']].map(([pic, t, l], i) => html`<li class="k-card"><span class="wkhn">${icon(pic, 22)}<span class="k-num">${i + 1}</span></span><b>${t}</b><span class="sm">${l}</span></li>`)}</ol>`
/** The page's list has the newest finished jobs; the ones before them are brought on a press and stay while the page is open. */
const withOld = (cx) => { const d = cx.data, had = cx.state.old; if (!d || !had?.length) return d; const has_ = new Set(d.jobs.map((j) => j.id)); return { ...d, jobs: [...d.jobs, ...had.filter((j) => !has_.has(j.id))] } }
async function bring(cx) {
  const s = cx.state, over = withOld(cx).jobs.filter((j) => j.group === 'done').map((j) => j.id)
  if (s.bringing || !over.length) return
  cx.set({ bringing: true })
  const r = await get(`/jobs?before=${Math.min(...over)}`, cx.signal).catch((err) => { if (err.name !== 'AbortError') say('They could not be brought.', { bad: true }); return null })
  cx.set({ bringing: false, more: true, ...(r ? { old: [...(s.old ?? []), ...r.jobs], older: r.older } : {}) })
}
const orNull = (p) => p.catch((err) => { if (err.name === 'AbortError' || err.status === 401) throw err; return null })

export default {
  css: true, every: 5000,
  async load(cx) {
    const [l, projects, starts, spent] = await Promise.all([orNull(get('/jobs', cx.signal)), orNull(get('/team-projects', cx.signal)), orNull(get('/starts', cx.signal)), orNull(spentToday(cx.signal))])
    takeProjects(projects)
    // with neither there is no page: what is wrong is said in place of it
    if (!l && !projects) await get('/jobs', cx.signal)
    // once shown, a list stays while it can't be asked for anew
    const had = cx.data
    return { jobs: l?.jobs ?? had?.jobs ?? [], older: l?.older ?? had?.older ?? 0, projects: projects ?? had?.projects ?? null, starts: starts?.starts ?? null, spent, missing: [!l && !had?.jobs?.length && 'jobs', !projects && !had?.projects && 'projects', !starts && 'automatic jobs'].filter(Boolean) }
  },
  enter(cx) {
    chosen(cx); cx.draw()
    menuFor('job', (e) => { const j = withOld(cx)?.jobs?.find((x) => String(x.id) === e.dataset.id); return j && { title: short(j.text, 30), items: [{ icon: 'next', text: 'Open', key: 'o', do: () => cx.go('jobs', { sub: j.id }) }, { icon: 'talk', text: 'Talk about it', key: 't', do: () => cx.talkTo({ creature: j.who.id, about: short(j.text, 60) }) }, { icon: 'copy', text: 'Copy what you asked', key: 'c', do: () => copy(j.text) }, ...(j.group === 'done' ? ['-', { icon: 'trash', text: 'Take it off the list', bad: true, do: async () => { if (await remove(cx, j)) cx.state.old = cx.state.old?.filter((x) => x.id !== j.id) } }] : [])] } })
    if (cx.sub[0] === 'new' && !isPhone()) cx.el.querySelector('#jq')?.focus()
  },
  turn(cx) { chosen(cx); cx.el.scrollTop = 0; cx.state.over = false; cx.draw(); void cx.reload() },
  title: (cx) => (cx.sub[0] === 'in' ? 'Work' : 'Everything'),
  tools: (cx) => (cx.sub[0] === 'in' ? '' : html`${cx.data?.spent ? html`<a class="wks_" href=${cx.href('costs')}>${usd(Math.round(cx.data.spent * 100) / 100)} today</a>` : ''}${has('team') && able().length > 1 && cx.sub[0] !== 'new' ? html`<a class="btn pri end" href=${cx.href('work', { sub: ['new', 'team'] })}>New project</a>` : ''}`),
  view(cx) {
    const room = cx.sub[0] === 'in' ? cx.sub[1] : null, its = room === null ? null : placeOf(room)?.creature ?? null, d = room === null ? withOld(cx) : inPlace(withOld(cx), room), p = partsOf(d), asks = room === null && has('talk') ? others(p.you) : [], h1 = html`<h1 class="vh">Work</h1>`
    if (room !== null && !its) return html`<div class="none"><h1>No work of its own</h1><p>${roomOf(room) ? 'Work belongs to an agent or to a project. Here they only talk.' : 'There is no such place any more. What was said there is kept.'}</p><a class="btn pri" href=${roomOf(room) && has('talk') ? cx.href('talk', { sub: room }) : cx.href('work')}>${roomOf(room) && has('talk') ? 'Go to their talk' : 'See everything'}</a></div>`
    const can = its ? able().some((c) => c.id === its.id) : able().length > 0, any = p.any || asks.length > 0
    const lost = [...(house.loaded && !house.needs ? ['things that wait for you'] : []), ...d.missing]
    if (!can && !any) return html`<div class="none">${hill(4)}<h1>Work</h1><p>${its ? `${nameOf(its)} can’t take a job now.` : house.creatures.some((c) => c.alive) ? 'Nobody here can take a job now.' : 'Nobody lives here yet who could take a job.'}</p>${its ? '' : html`<a class="btn pri" href=${cx.href('birth')}>Wake one</a>`}</div>`
    const box = can ? form(cx, !p.any, its?.id ?? null) : '', new_ = cx.sub[0] === 'new' || (!its && spreads())
    // the box stands at the foot as in Talk; over it, while there is nothing yet or a job is being written with a team, there is room
    return html`<div class="mainx jbp wk">${h1}${any && !new_ ? '' : box}
${lost.length ? html`<p class="sm" role="status">The ${lost.join(', ').replace(/, ([^,]*)$/, ' and $1')} can’t be shown just now.</p>` : ''}${any ? list(cx, d, p, asks, its) : its ? html`${partIn(cx, its)}${HOW}` : HOW}${room === null && has('talk') ? aboutWaits(cx.state, cx.draw) : ''}${any && !new_ && box ? html`<div class="wkf_">${box}</div>` : ''}</div>`
  },
}
