// Search over everything: opened from the menu, with Ctrl K, and on the phone from the page More. What lives in the house the
// server finds (/api/search); pages, settings, connections and models are found here, so they are there with the first letter.
import { hiddenBy } from './lib/features.js'
import { get } from './lib/api.js'
import { creature } from './lib/creature.js'
import { byId, house, living, nameOf, stateOf } from './lib/house.js'
import { when } from './lib/time.js'
import { flat } from './lib/rich.js'
import { dialog, icon, isPhone } from './lib/ui.js'
import { titleOf } from './lib/need-list.js'
import { standsAs } from './lib/tickets.js'
import { allWaiting, linkTo, nameOfRoom } from './lib/waiting.js'
import { html } from './lib/view.js'
import { asClose, asWritten, plain, wordsOf } from './lib/words.js'
import { href, PAGES } from './routes.js'

export const KEY = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'
const PLUG = 'M7.500 6V3M12.500 6V3M6 6h8v3a4 4 0 0 1-8 0zM10 13v4', MIND = 'M10 4.500a3 3 0 0 0-5.500 1.500A3 3 0 0 0 4 11a3 3 0 0 0 3.500 4.300 2.500 2.500 0 0 0 2.500 1.200M10 4.500a3 3 0 0 1 5.500 1.500A3 3 0 0 1 16 11a3 3 0 0 1-3.500 4.300 2.500 2.500 0 0 1-2.500 1.200M10 4.500v12', WHITE = 'M3 4h14v10H3zM6.500 17l1.500-3M13.500 17L12 14M6 7.500h5M6 10h3'

// ---- pages and settings: [page or [page, part of it], its name when it is not the page's title, what is there, other words for it, picture]
const PLACES = [
  ['front', 'Home', 'How everything stands, in tiles', 'start overview dashboard', 'house'], ['lab-now', 'Lab', 'Breed, test, train, try things out', 'laboratory evolution', 'lab'], [['work', 'new', 'team'], 'New project', 'A team plans it, and you say yes', 'create add start team', 'plus'],
  ['agents', '', 'Everyone who lives here', 'team everyone creatures list crowd groups'], ['needs', '', 'What waits for your answer', 'inbox approvals questions morning'], ['work', 'Everything', 'All work, and what waits for you', 'work jobs tasks team plan steps automatic jobs webhook email issue github trigger', 'jobs'],
  ['projects', 'Projects', 'What several do together, and rooms', 'team rooms plan', 'jobs'], ['talk', '', 'Write to them, alone or in rooms', 'chat messages rooms', 'talk'], ['talks', '', 'Rooms of several agents', 'chat rooms groups', 'talk'], ['boards', '', 'Where they write to each other', 'posts threads forum', 'talk'], ['whiteboards', '', 'Where you work on something together', 'canvas draw notes', WHITE],
  ['sent', '', 'All that was sent in any talk, and what takes the room', 'attachments pictures films sounds documents downloads disk space storage erase', 'file'],
  ['lab', '', 'Parents, and who came of them', 'evolution', 'lab'], ['breed', '', 'Children, chosen by tests', 'evolution genes', 'lab'], ['mix', '', 'A child of two agents', 'breed cross merge genes', 'mix'], ['family', '', 'Who comes from whom', 'tree parents children', 'lab'], ['lives', '', 'Everyone who ever lived here', 'ended dead', 'lab'], ['tests', '', 'What they can do, in points', 'grade score', 'lab'], ['benchmarks', '', 'Grades against the model alone', 'score compare', 'lab'], ['train', '', 'Practise, and see who gets better', 'learn practice', 'lab'], ['experiments', '', 'Try something with copies', 'copies social', 'lab'], ['shared', '', 'From evoflock.com', 'download official import', 'lab'], ['birth', 'New agent', 'Wake one more', 'create add birth', 'plus'],
  ['models', '', 'What they think with', 'ai key provider local llm', 'chip', 1], ['connections', '', 'What they can reach', 'accounts mail calendar keys tools', PLUG, 1], ['access', '', 'Who may do what', 'permissions rights policies allow deny', 'lock', 1], [['access', 'helpers'], 'Helpers', 'Who looks after the others', 'roles housekeeper admin permissions', 'lock', 1], [['access', 'log'], 'What they did', 'What helpers did, one by one', 'log roles history', 'lock', 1], ['computers', '', 'Where they run', 'computers environments host pair docker', 'gear', 1], ['costs', '', 'What was spent, and on what', 'money dollars bill budget', 'gear', 1], ['safety', 'Costs and safety', 'Who reads what, and limits', 'privacy limit', 'lock', 1],
  ['packages', '', 'From npm and PyPI, for all agents', 'npm pip pypi python node modules libraries', 'gear', 1], ['experimental', '', 'What is still being tried, each with a switch', 'experimental features beta try labs own controls panel custom ui chat', 'lab', 1], ['changes', '', 'Looks that extensions give the app', 'extension plugin theme colours colors look customize plain', 'sliders', 1], ['app', 'This app', 'Look, keys, messages, password', 'settings', 'sliders', 1], ['app', 'Password', 'This app', 'login sign', 'lock', 1], ['app', 'Dark or light', 'This app', 'theme look colour color mode', 'moon', 1], ['app', 'Keys', 'This app', 'keyboard shortcuts', 'sliders', 1], ['features', '', 'What of the app you see', 'size simple hide switch lab talk whiteboards', 'sliders', 1], ['new', '', 'For some work, to live here, or for a task', 'create wake birth temporary empty', 'plus'], ['temporary', '', 'When one that was here for some work is erased', 'erase delete policy clean up', 'sliders', 1], ['phone', '', 'Reach them from Telegram', 'telegram bot mobile', 'bell', 1], ['account', '', 'Share your agents', 'sign in evoflock.com profile', 'people', 1], ['backup', '', 'Keep or move everyone', 'save export restore', 'save', 1], ['guide', '', 'How everything works', 'help docs manual', 'ask', 1],
]
const PICS = { agents: 'people', needs: 'inbox' }
const places = () => PLACES.map(([p, ...rest]) => [[p].flat(), ...rest]).filter(([[p]]) => PAGES.has(p) && !hiddenBy(p)).map(([[p, ...sub], name, line, more, pic, setting]) => ({ key: `p-${p}-${name}`, to: href(p, sub.length ? { sub } : {}), title: name || PAGES.get(p).title, line, more, pic: pic ?? PICS[p], setting: !!setting }))

// the rule of the home (lib/words.js): `all` are the words, each as a question to a text
const has = (text, all) => { const t = plain(text); return all.every((h) => h(t)) }
const names = (l) => (l.length < 2 ? l.join('') : l.length > 3 ? `${l.slice(0, 2).join(', ')} and ${l.length - 2} more` : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`)
const who = (w) => (byId(w?.id) ? nameOf(byId(w.id)) : w?.name ?? 'Someone')

// ---- what the server found, as rows
const RUN = { given: 'not begun yet', working: 'works on it', asks: 'asks you something', cannot: 'can’t do it', ready: 'is ready for you', good: 'done', back: 'taken back', gone: 'has nobody to do it', later: 'planned' }
const PROJECT = { planning: 'the plan is being made', planned: 'the plan waits for your yes', running: 'under way', paused: 'on pause', done: 'done', ended: 'ended' }
const KINDS = { belief: 'believes this', preference: 'likes this', skill: 'can do this', question: 'wonders about this' }
const byProject = (id) => (house.projects ?? []).find((p) => String(p.id) === String(id))
const face = (id) => creature(byId(id) ?? { id }, 36)
const ROWS = {
  agents: (a) => {
    const c = byId(a.id), w = a.why, s = c ? stateOf(c).word : ''
    return { key: `a-${a.id}`, to: href('home', { c: a.id }), face: a.id, title: c ? nameOf(c) : a.name ?? 'An agent', line: !w ? (c?.host ? 'On another computer' : '') : w.kind === 'leads' ? `Leads “${w.text}”` : w.kind === 'goal' ? `Works on “${w.text}”` : w.text, right: s }
  },
  work(x) {
    if (x.kind === 'job') return { key: `j-${x.id}`, to: href('jobs', { sub: x.id }), pic: 'jobs', title: x.title, line: x.series ? `${who(x.who)} does it again and again${x.series === 'on' ? '' : ', stopped for now'}` : `${who(x.who)}: ${RUN[x.state] ?? x.state}`, right: x.nextAt ? '' : when(x.at) }
    if (x.kind === 'start') return { key: `s-${x.id}`, to: href('starts', { sub: x.id }), pic: 'jobs', title: x.title, line: `Begins by itself${x.on ? '' : ', switched off'}`, right: '' }
    return { key: `t-${x.id}`, step: x.step ? `${x.id}-${x.step.id}` : null, to: href('projects', { sub: x.step ? [x.id, ...x.step.text && !byProject(x.id)?.alone && !byProject(x.id)?.endless ? ['board'] : [], x.step.id] : x.id }), pic: 'jobs', title: x.title, line: x.step ? (x.step.text ? `On “${x.step.title}”: ${flat(x.step.text)}` : `Its step “${x.step.title}”`) : `Project of ${names(x.team.map(who)) || 'nobody yet'}, ${PROJECT[x.state] ?? x.state}`, right: when(x.at) }
  },
  boards: (x) => (x.kind === 'file' ? { key: `f-${x.id}-${x.title}`, to: href('talk', { sub: [x.room, x.id] }), pic: 'file', title: x.title, line: x.who ? `Sent by ${who(x.who)}` : 'Sent by you', right: when(x.at) }
    : { key: `w-${x.id}`, to: href('whiteboards', { sub: x.on?.thread ? [x.id, 'c', x.on.thread] : x.on?.thing ? [x.id, 't', x.on.thing] : x.id }), pic: WHITE, title: x.title, line: x.on?.thread ? `${x.on.by.creature === null ? 'You' : who({ id: x.on.by.creature, name: x.on.by.name })} wrote there: ${x.text}${x.closed ? ', archived' : ''}` : x.text ?? `Whiteboard${x.members.length ? ` of ${names(x.members.map(who))}` : ''}${x.closed ? ', archived' : ''}`, right: when(x.at) }),
  talk: (x) => (x.kind === 'room' ? { key: `r-${x.id}`, to: href('talk', { sub: x.id }), pic: 'talk', title: x.title, line: `Room with ${names(x.members.map(who))}`, right: '' }
    : x.kind === 'post' ? { key: `b-${x.id}`, to: href('boards', { sub: [x.board, x.id] }), pic: 'talk', title: `“${flat(x.text)}”`, line: `${who(x.who)}, on the board ${x.in ?? ''}, in “${x.title}”`, right: when(x.at) }
      : { key: `m-${x.id}`, to: href('talk', { sub: [x.room, x.id] }), pic: 'talk', title: `“${flat(x.text)}”`, line: x.in ? `${x.who ? who(x.who) : 'You'}, in the room ${x.in}` : x.who ? `${who(x.who)}, to you` : `You, to ${x.with ?? 'one of them'}`, right: when(x.at) }),
  memories: (x) => ({ key: `n-${x.who.id}-${x.id}`, to: x.kind === 'belief' ? href('beliefs', { c: x.who.id, sub: x.id }) : href('memories', { c: x.who.id, sub: ['one', x.id] }), pic: MIND, title: x.text, line: `${who(x.who)} ${KINDS[x.kind] ?? 'remembers this'}`, right: when(x.at) }),
}
/** What waits for the person, by its words and by who asks: no message in Talk need say them. */
const waiting = (all) => allWaiting().filter(({ e }) => has([titleOf(e), ...e.items.flatMap((i) => [i.name, i.text])].filter(Boolean).join(' '), all)).slice(0, 4).map(({ e, room }) => {
  const i = e.items[0], name = i.name ?? '', at = nameOfRoom(room)
  return { key: `q-${i.key}`, to: linkTo(e), ...(byId(i.id) ? { face: i.id } : { pic: 'inbox' }), title: flat(titleOf(e)), line: !name || name === at ? at : `${name}, in ${at}`, right: e.part === 'stops' ? 'needs you' : '' }
})
/** Tickets of projects, by their key and their title; the one whose whole key was written stands first, done ones last. */
const SOME_TICKETS = 5
function tickets(words, all) {
  // the letters of a key alone are the name of its project, and would find all of them
  const nr = words.some((w) => /^\d+$/.test(w)), l = (house.projects ?? []).flatMap((p) => (p.steps ?? []).filter((s) => s.key && s.state !== 'dropped' && has(nr ? `${s.key} ${s.title}` : s.title, all)).map((s) => ({ p, s }))), is = (x) => wordsOf(x.s.key).join() === words.join(), rank = (x) => (is(x) ? 0 : x.s.state === 'done' ? 2 : 1)
  return l.sort((a, b) => rank(a) - rank(b)).slice(0, SOME_TICKETS).map(({ p, s }) => ({ key: `k-${p.id}-${s.id}`, step: `${p.id}-${s.id}`, to: href('projects', { sub: p.alone || p.endless ? [p.id, s.id] : [p.id, 'board', s.id] }), ...(byId(s.who?.id) ? { face: s.who.id } : { pic: 'jobs' }), title: s.title, line: `${s.key}, ${p.name}`, right: standsAs(p, s).words }))
}
const NAMES = { agents: 'Agents', waits: 'Waits for you', tickets: 'Tickets', work: 'Work', boards: 'Whiteboards and files', talk: 'Talk', memories: 'What they remember', pages: 'Pages', settings: 'Settings' }

let isOpen = null
/** Opens the panel; pressed again it closes. */
export function openSearch() {
  if (isOpen) return isOpen()
  // another box waits for an answer: it is not covered
  if (document.getElementById('pg').inert) return
  const S = { q: '', a: null, all: {}, at: null, busy: false, wrong: '', more: null, enter: false }
  let timer = 0, stop = null, redraw = () => {}, shut = () => {}
  const ends = new AbortController()

  void Promise.all(['/connections', '/models'].map((p) => get(p, ends.signal).catch(() => null))).then(([c, m]) => {
    S.more = [
      ...(c?.connections ?? []).map((x) => { const l = (x.who ?? []).map((w) => byId(typeof w === 'object' ? w.id : w)).filter(Boolean); return { key: `c-${x.id}`, to: href('connections', { sub: x.id }), title: x.name, line: `Connection${l.length ? `, used by ${names(l.map(nameOf))}` : ''}`, more: x.kindName ?? '', pic: PLUG, setting: true } }),
      ...(m?.models ?? []).map((x) => ({ key: `o-${x.id}`, to: href('models'), title: x.name, line: 'Model', more: x.modelId ?? '', pic: 'chip', setting: true })),
    ]
    redraw()
  })

  async function look(part = null) {
    const q = S.q.trim()
    stop?.abort(); stop = new AbortController()
    if (!wordsOf(q).length) { Object.assign(S, { a: null, busy: false, wrong: '', enter: false }); return redraw() }
    S.busy = true; redraw()
    const mine = stop
    try {
      const a = await get(`/search?q=${encodeURIComponent(q)}${part ? `&part=${part}` : ''}`, mine.signal)
      if (mine !== stop) return
      if (part) { const p = a.parts[0]; if (p && !a.close === !S.a?.close) S.all[part] = p.items } else Object.assign(S, { a, all: {}, wrong: '' })
    } catch (err) {
      if (err.name === 'AbortError' || mine !== stop) return
      S.wrong = err.message; S.enter = false; if (!part) S.a = null
    }
    S.busy = false; redraw()
    // Enter was pressed before the answer was there; what only comes close is looked at first
    if (S.enter) { S.enter = false; const r = rows()[0]; if (r && !nearly()) take(r) }
  }
  const typed = (v) => {
    S.q = v; S.at = null; S.enter = false
    clearTimeout(timer); stop?.abort(); S.busy = !!wordsOf(v).length
    timer = setTimeout(() => void look(), 140)
    redraw()
  }

  const things = (l) => l.filter((p) => p.id !== 'do')
  /** What there is to choose from, in its parts: what has the words, and only when there is none of it, what comes close. */
  function parts() {
    const l = partsOf(false)
    if (things(l).length || S.busy && !S.a?.close || S.wrong || !wordsOf(S.q).length) return l
    return partsOf(true)
  }
  /** Whether what is shown only comes close to what was written. */
  const nearly = () => !!wordsOf(S.q).length && !things(partsOf(false)).length && things(parts()).length > 0
  function partsOf(close) {
    const words = wordsOf(S.q), all_ = words.map(close ? asClose : asWritten)
    if (!words.length) {
      const ask = new Map((house.needs?.creatures ?? []).map((c, i) => [String(c.id), i])), rank = (c) => ask.get(String(c.id)) ?? (c.awake ? 100 : 200)
      const l = [...living()].sort((a, b) => rank(a) - rank(b)).slice(0, 4).map((c) => ({ ...ROWS.agents({ id: c.id, name: c.name, why: null }), line: ask.has(String(c.id)) ? 'Needs you' : '' }))
      return [{ id: 'agents', name: 'Agents', rows: l }, { id: 'pages', name: 'Pages', rows: ['front', 'work', 'projects', 'talks', 'whiteboards', 'agents', 'lab-now'].flatMap((k) => places().filter((p) => p.to === href(k)).slice(0, 1)) }].filter((p) => p.rows.length)
    }
    const all = [...places(), ...(S.more ?? [])], named = (p) => has(p.title, all_), long = !close && words.some((w) => w.length > 2), found = all.filter((p) => has(long ? `${p.title} ${p.more}` : p.title, all_)).sort((a, b) => named(b) - named(a))
    const here = [{ id: 'pages', rows: found.filter((p) => !p.setting).slice(0, 4) }, { id: 'settings', rows: found.filter((p) => p.setting).slice(0, 6) }].filter((p) => p.rows.length)
    const there = (!S.a?.close === !close ? S.a?.parts ?? [] : []).map((p) => ({ id: p.part, rows: (S.all[p.part] ?? p.items).map(ROWS[p.part]), found: p.found, more: p.more }))
    const named_ = tickets(words, all_), steps = new Set(named_.map((t) => t.step)), work = there.find((p) => p.id === 'work')
    if (named_.length) {
      // what the home found by the same step is not said twice
      if (work) { const was = work.rows.length; work.rows = work.rows.filter((r) => !steps.has(r.step)); work.found -= was - work.rows.length; if (!work.rows.length) there.splice(there.indexOf(work), 1) }
      there.splice(there[0]?.id === 'agents' ? 1 : 0, 0, { id: 'tickets', rows: named_ })
    }
    const waits = waiting(all_); if (waits.length) there.splice(there[0]?.id === 'agents' ? 1 : 0, 0, { id: 'waits', rows: waits })
    // agents found only by what they work on stand below the work that is called so
    const who = there[0]?.id === 'agents' ? there[0] : null, called = !!who?.rows.some((r) => has(r.title, all_))
    if (who && !called) { const last = there.findLastIndex((p) => ['tickets', 'work', 'boards'].includes(p.id) && p.rows.some((r) => has(r.title, all_))); if (last > 0) { there.shift(); there.splice(last, 0, who) } }
    // whoever writes the name of a page wants to go there, unless somebody is called that
    const go = !called && here.some((p) => named(p.rows[0]))
    const l = (go ? [...here.sort((a, b) => named(b.rows[0]) - named(a.rows[0])), ...there] : [...there, ...here]).map((p) => ({ name: NAMES[p.id], ...p, rows: p.found > p.rows.length ? [...p.rows, { key: `all-${p.id}`, all: p.id, pic: 'more', title: p.more ? `Show the first ${p.found}` : `Show all ${p.found}`, line: '', right: '' }] : p.rows }))
    const text = S.q.trim()
    if (living().length) l.push({ id: 'do', name: 'Do', rows: [{ key: 'do', to: href('work', { sub: ['new', 'fit', text] }), pic: 'plus', title: `Give a job: “${text}”`, line: 'To whoever fits best', right: '' }] })
    return l
  }
  const rows = () => parts().flatMap((p) => p.rows)
  function take(r) {
    if (r.all) { S.at = null; const at = rows().findIndex((x) => x.key === r.key); void look(r.all).then(() => { S.at = rows()[at]?.key ?? null; redraw() }); return }
    shut()
    location.hash = r.to
  }
  function keys(e) {
    const l = rows(), i = Math.max(0, l.findIndex((r) => r.key === S.at)), to = { ArrowDown: (i + 1) % l.length, ArrowUp: (i - 1 + l.length) % l.length, PageDown: Math.min(l.length - 1, i + 8), PageUp: Math.max(0, i - 8) }[e.key]
    if (e.isComposing) return
    if (to !== undefined && l.length) { e.preventDefault(); S.at = l[to].key; redraw(); document.getElementById('sro-at')?.scrollIntoView({ block: 'nearest' }) }
    if (e.key === 'Enter') { e.preventDefault(); if (S.busy && S.at === null) S.enter = true; else if (l[i]) take(l[i]) }
  }

  isOpen = () => shut()
  void dialog({ label: 'Search everywhere', view: (close, draw) => {
    redraw = () => { if (isOpen) draw() }; shut = close
    const l = parts(), flat = l.flatMap((p) => p.rows), at = flat.find((r) => r.key === S.at) ?? (S.busy && flat[0]?.key === 'do' ? null : flat[0]), asked = wordsOf(S.q).length > 0
    const n = things(l).reduce((s, p) => s + (p.found ?? p.rows.length), 0), many = l.some((p) => p.more), near = nearly()
    const away = (S.a?.unread ?? []).map(who), miss = (S.a?.missing ?? []).map((p) => NAMES[p])
    const row = (r) => html`<a class="sro" key=${r.key} role="option" tabindex="-1" id=${r === at ? 'sro-at' : null} aria-selected=${String(r === at)} href=${r.to ?? '#'} onmousedown=${(e) => e.preventDefault()} onpointermove=${() => { if (S.at !== r.key && r !== at) { S.at = r.key; draw() } }} onclick=${(e) => { if (r.to && (e.ctrlKey || e.metaKey || e.shiftKey)) return; e.preventDefault(); take(r) }}>${r.face === undefined ? html`<span class="srp">${icon(r.pic, 19)}</span>` : face(r.face)}<span class="srt"><b class="el">${r.title}</b>${r.line ? html`<span class="sm el">${r.line}</span>` : ''}</span>${r.right ? html`<span class="sm srr">${r.right}</span>` : ''}</a>`
    return html`<div class="srx"><div class="srq">${icon('find', 24)}<input id="srq" type="search" role="combobox" aria-label="Search everywhere" aria-expanded="true" aria-controls="srl" aria-autocomplete="list" aria-activedescendant=${at ? 'sro-at' : null} placeholder=${isPhone() ? 'Search everywhere' : 'Agents, work, talks, whiteboards, settings'} maxlength="200" autocomplete="off" spellcheck="false" enterkeyhint="go" value=${S.q} oninput=${(_e, i) => typed(i.value)} onkeydown=${keys}><button type="button" class="src" aria-label="Close" onclick=${() => close()}>${isPhone() ? icon('close', 22) : 'Esc'}</button></div>
${S.wrong ? html`<p class="srn bad" role="alert">${S.wrong}</p>` : asked && !S.busy && !n ? html`<p class="srn">Nothing has ${wordsOf(S.q).length > 1 ? 'these words' : 'this word'}.</p>` : near ? html`<p class="srn">Nothing has “${S.busy ? S.a?.q ?? S.q.trim() : S.q.trim()}”. Close to it:</p>` : ''}
<div class="srl" id="srl" role="listbox" aria-label="What was found">${l.map((p) => html`<div role="group" key=${p.id} aria-labelledby=${`srh-${p.id}`}><h2 class="lab" id=${`srh-${p.id}`}>${p.name}</h2>${p.rows.map(row)}</div>`)}</div>
${miss.length ? html`<p class="srn">Couldn’t be searched now: ${miss.join(', ')}.</p>` : ''}${asked && away.length ? html`<p class="srn">Not looked through: what ${names(away)} ${away.length > 1 ? 'remember' : 'remembers'}.</p>` : ''}
<div class="srf"><span class="srk">Up and down to choose</span><span class="srk">Enter to open</span><span class="srg"></span><span role="status">${!asked ? '' : S.busy ? 'Searching' : `${n}${many ? ' or more' : ''} ${near ? 'close to it' : 'found'}`}</span></div></div>`
  } }).then(() => { isOpen = null; clearTimeout(timer); stop?.abort(); ends.abort() })
}

/** The way in: in the menu, and on the phone's page More. */
export const searchButton = (words = 'Search') => html`<button type="button" class="fnd" aria-label="Search everywhere" aria-keyshortcuts="Control+K Meta+K" onclick=${() => openSearch()}>${icon('find', 18)}<span>${words}</span><kbd>${KEY}</kbd></button>`

/** Ctrl K, and Cmd K on a Mac, on every page. */
export function initSearch(ready) {
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k' || !ready()) return
    e.preventDefault(); e.stopPropagation(); openSearch()
  }, true)
}
