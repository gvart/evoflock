// One project, #/projects/3: a job for a team; #/projects/3/<step> with that step chosen. All of them: #/projects (projects-list.js). First the plan, which waits for a yes; then who is at which step, what is there already, and
// what the team wants to know.
import { del, get, patch, post } from '../lib/api.js'
import { askPlaces, byId, house, nameOf, takeProjects } from '../lib/house.js'
import { creature } from '../lib/creature.js'
import { pc, spend, took } from '../lib/jar.js'
import { ago, date, long, when } from '../lib/time.js'
import { chip, whose } from '../lib/parts.js'
import { rich } from '../lib/rich.js'
import { ask, dialog, did, icon, isPhone, pick } from '../lib/ui.js'
import { chooseHere, stripCard, stripsNow } from '../lib/extension-strip.js'
import { inPage, markOf, screensAt, wantsJobs } from './xs.js'
import { sign } from './connections-brands.js'
import { html } from '../lib/view.js'
import { roomOf } from '../lib/chat.js'
import { placeOf } from '../lib/places.js'
import { listOf } from './projects-list.js'
import { pauses, projectTop } from './project-card.js'
import { isTeam, teamBoard, teamSide } from './projects-team.js'
import { board as ticketBoard } from './project-board.js'
import { overview } from './project-overview.js'
import { endlessFirst, endlessGoes, endlessPlanning, endlessSub, endlessWants } from './projects-endless.js'
import { able, beginsWhen, halts, and, change, copy, face, files, filesOf, KINDS_OF, limitPicks, nameIn, paidBy, short, soon } from './jobs-parts.js'

const YOU = 'you', OVER = ['done', 'ended'], BEFORE = ['planning', 'planned']
export const at = (p, more = '') => `/team-projects/${p.id}${more}`
const lane = (s) => String(s.who?.id ?? YOU)
export const here = (p) => p.steps.filter((s) => s.state !== 'dropped')
export const who = (x, w) => (x ? face(x, w, { awake: true }) : html`<span class="jyo" aria-hidden="true" style=${`width:${w}px;height:${Math.round(w * 0.92)}px`}>${icon('smile', Math.round(w * 0.7))}</span>`)

/** In which column each step stands: after all it rests on, and one below another in nobody's lane. */
function columns(steps) {
  const col = new Map(), used = new Set(), left = [...steps]
  while (left.length) {
    const i = Math.max(0, left.findIndex((s) => s.after.every((n) => col.has(n) || !steps.some((x) => x.n === n)))), [s] = left.splice(i, 1)
    let c = Math.max(-1, ...s.after.map((n) => col.get(n) ?? -1)) + 1
    while (used.has(`${lane(s)} ${c}`)) c++
    used.add(`${lane(s)} ${c}`); col.set(s.n, c)
  }
  return col
}
/** What a step says under its title. */
function says(p, s) {
  const on = here(p).filter((x) => s.after.includes(x.n)), whom = [...new Set(on.filter((x) => lane(x) !== lane(s)).map((x) => (x.who ? nameIn(x.who) : 'you')))]
  const after = !on.length ? 'First' : whom.length ? `After ${and(whom)}` : 'After its last step'
  if (BEFORE.includes(p.state)) return `${after}${s.minutes ? `, ${long(s.minutes * 60_000)}` : ''}`
  if (s.lab) return `Waits for the Lab: ${and(s.lab)}`
  if (s.aside) return 'Put aside for now'
  if (s.still) return 'Stands still for a day'
  if (s.station && ['ready', 'working'].includes(s.state)) return s.station === 'check' ? 'Is being checked' : 'Is being sent out'
  return { waits: after, ready: s.who ? 'Begins soon' : 'Waits for you', working: s.progress?.of ? `${s.progress.done} of ${s.progress.of}` : 'Working on it', asks: 'Asks you', shown: 'Shows you', stuck: 'Is stuck', done: 'Done' }[s.state] ?? ''
}
const kind = (p, s) => (BEFORE.includes(p.state) ? 'nx' : s.state === 'done' ? 'dn' : s.state === 'working' ? 'wk' : ['asks', 'shown', 'stuck'].includes(s.state) || s.still || (s.state === 'ready' && !s.who) ? 'nd' : s.state === 'waits' ? 'wa' : 'nx')
const mark = (k) => (k === 'dn' ? html`<i class="ok">${icon('check', 13, 3.4)}</i>` : k === 'wk' ? html`<i class="go"></i>` : k === 'nd' ? html`<i class="nd">${icon('warn', 18)}</i>` : '')

/** Who does what: lanes where there is room for them, else one below the other. */
function board(cx, p, side) {
  const steps = here(p), col = columns(steps), n = Math.max(...col.values()) + 1, sel = selected(cx, p)
  const room = Math.min(innerWidth - 80, 1600) - (side ? 294 : 0) - 48 - 162, press = (s) => cx.set({ sel: s.id, form: null })
  if (isPhone() || room / n < 158) return html`<ol class="lnl">${steps.sort((a, b) => col.get(a.n) - col.get(b.n) || a.n - b.n).map((s) => { const k = kind(p, s); return html`<li key=${s.id}><button type="button" class=${`tkm ${k}`} aria-pressed=${String(sel?.id === s.id)} onclick=${() => press(s)}>${who(s.who, 38)}<span><span class="ti">${mark(k)}<b>${s.title}</b></span><span class="ts">${nameIn(s.who)}: ${says(p, s)}</span></span></button></li>` })}</ol>`
  const lanes = new Map()
  for (const s of steps) lanes.set(lane(s), [...(lanes.get(lane(s)) ?? []), s])
  return html`<div class="lns">${[...lanes].map(([id, l]) => html`<div class="lnr" key=${id} role="group" aria-label=${nameIn(l[0].who)}><span class="lnw">${who(l[0].who, 46)}<span><b class="el">${nameIn(l[0].who)}</b>${p.lead && String(p.lead.id) === id ? html`<small>in charge</small>` : ''}</span></span><div class="lnt2">${l.sort((a, b) => col.get(a.n) - col.get(b.n)).map((s) => { const k = kind(p, s); return html`<button type="button" key=${s.id} class=${`tkt ${k}`} aria-pressed=${String(sel?.id === s.id)} style=${`left:${(col.get(s.n) / n) * 100}%;width:calc(${100 / n}% - 10px)`} onclick=${() => press(s)}><span class="ti">${mark(k)}<b>${s.title}</b></span><span class="ts">${says(p, s)}</span></button>` })}</div></div>`)}</div>`
}
/** What one agent does alone: its steps, one below the other, with all there is to say of the chosen one in its place. */
function stepList(cx, p) {
  const steps = here(p), sel = selected(cx, p)
  return html`<ol class="sls">${steps.map((s, i) => { const k = kind(p, s), on = sel?.id === s.id, sub_ = s.state === 'done' ? `Done ${when(s.handedAt ?? s.since)}` : s.state === 'waits' && !s.lab && !s.aside ? (s.minutes ? `Takes about ${long(s.minutes * 60_000)}` : 'Not begun') : says(p, s); return html`<li key=${s.id} class=${`${k}${on ? ' on' : ''}`}><button type="button" class="slb" aria-pressed=${String(on)} onclick=${() => cx.set({ sel: s.id, form: null })}><span class="sln">${k === 'dn' ? html`${icon('check', 15, 3)}<span class="vh">Done: </span>` : i + 1}</span><span><b>${s.title}</b><span class="ts">${sub_}</span></span></button>${on ? stepBox(cx, p, s, true) : ''}</li>` })}</ol>`
}
function selected(cx, p) {
  const l = here(p), s = l.find((x) => x.id === cx.state.sel)
  return s ?? (BEFORE.includes(p.state) ? null : l.find((x) => kind(p, x) === 'nd') ?? l.find((x) => x.state === 'working') ?? l.find((x) => x.state === 'ready') ?? l.find((x) => x.state !== 'done') ?? l.at(-1)) ?? null
}

// ---- one step
const stepPut = (cx, p, s, body, words) => change(cx, (b) => patch(at(p, `/steps/${s.id}`), b), { body, words })
export const people = (p) => [...p.team.map((x) => ({ value: x.id, label: nameIn(x) })), { value: YOU, label: 'You' }, ...able().filter((c) => !c.onTask && !p.team.some((x) => x.id === c.id)).map((c) => ({ value: c.id, label: `${nameOf(c)}, new in the team` }))]
export const idOr = (v) => (v === YOU ? null : Number(v))
/** The words of a step, and what it rests on. */
function stepForm(cx, p, s) {
  const f = cx.state.form, set = (o) => cx.set({ form: { ...f, ...o } }), others = here(p).filter((x) => x.id !== s?.id), free = !s || s.state === 'waits' || (s.state === 'ready' && p.state !== 'running')
  const save = async (e) => {
    e.preventDefault()
    if (!f.title.trim()) return
    const body = { title: f.title.trim(), about: f.about.trim(), ...(free ? { after: f.after } : {}), ...(s ? {} : { who: idOr(f.who) }) }
    const r = s ? await stepPut(cx, p, s, body) : await change(cx, (b) => post(at(p, '/steps'), b), { body })
    if (r) cx.set({ form: null, ...(s ? {} : { sel: r.project.steps.at(-1).id }) })
  }
  return html`<form class="jed" key="form" onsubmit=${save}><label for="st">${s ? 'What is done in this step' : 'What is done in the new step'}</label><input id="st" class="fd" maxlength="120" value=${f.title} oninput=${(_e, t) => set({ title: t.value })}><label for="sa">What matters in it</label><textarea id="sa" class="fd" maxlength="2000" value=${f.about} oninput=${(_e, t) => set({ about: t.value })}></textarea>${s ? '' : html`<div><span class="jlb">Who does it</span>${pick({ value: f.who, label: 'Who does it', options: people(p), onchange: (v) => set({ who: v }) })}</div>`}
${free && others.length ? html`<fieldset><legend>It begins after</legend>${others.map((x) => html`<label class="jck"><input type="checkbox" ?checked=${f.after.includes(x.n)} onchange=${(_e, t) => set({ after: t.checked ? [...f.after, x.n] : f.after.filter((n) => n !== x.n) })}>${x.title}</label>`)}</fieldset>` : ''}
<div class="tg"><button type="submit" class="btn pri" ?disabled=${!f.title.trim()}>${s ? 'Keep it' : 'Add it'}</button><button type="button" class="btn" onclick=${() => cx.set({ form: null })}>Never mind</button></div></form>`
}
const openForm = (cx, form) => { cx.set({ form }); cx.el.querySelector('#st')?.focus() }
const newStep = (cx, p) => openForm(cx, { id: 0, title: '', about: '', who: p.lead?.id ?? YOU, after: here(p).slice(-1).map((s) => s.n) })
const adds = (cx, p) => (cx.state.form?.id === 0 ? stepForm(cx, p, null) : html`<button type="button" class="tx" onclick=${() => newStep(cx, p)}>Add a step</button>`)

/** The helpers it started since it woke, while it is at this step. They are nobody to write to, so they are only counted. */
const helpersOf = (s) => { const c = s.state === 'working' && byId(s.who?.id), n = c?.awake ? c.helpers ?? 0 : 0; return n ? html`<p class="hlp"><span>${icon('people', 16)}${n} temporary ${n === 1 ? 'helper' : 'helpers'}</span>${n === 1 ? 'It does' : 'They do'} a part of the work for ${nameIn(s.who)}, and ${n === 1 ? 'is' : 'are'} gone after it.</p>` : '' }
function sentence(p, s) {
  const n = nameIn(s.who)
  if (BEFORE.includes(p.state)) return s.about || (s.minutes ? `Takes about ${long(s.minutes * 60_000)}.` : '')
  if (s.state === 'working') return s.progress?.text ? `${s.progress.text.trim().replace(/[.,;]+$/, '')}, ${when(s.progress.at)}.` : `${n} is on it${s.worked > 60_000 ? `, ${long(s.worked)} so far` : ''}.`
  if (s.state === 'done') return s.result ? '' : `${s.who ? `${n} is` : 'You are'} done with it.`
  if (s.lab) return `${n} trains ${and(s.lab)} in the Lab, and goes on by itself when the result is there.`
  if (s.aside) return `${n} put it aside: “${s.aside}”`
  if (s.state === 'waits') return `Begins ${says(p, s).replace(/^A/, 'a').replace(/^First$/, 'at the start')}.`
  if (s.state === 'ready') return s.who ? `${n} takes it up when it is awake and free.` : 'It is your turn.'
  return s.state === 'stuck' ? s.said ?? '' : s.state === 'shown' ? 'It waits for your yes.' : s.question?.text ?? ''
}
// what the agents of a plan have to have, as their files say: a missing extension first, with the way to connect it
export function needsBox(p) {
  const rows = (p.needs ?? []).flatMap(({ who, lack }) => { const n = who.name ?? 'An agent'; return [
    ...lack.connections.filter((c) => c.has === false).map((c) => ({ no: true, text: html`<b>${n}</b> needs ${c.name}, and may not use this extension yet.`, kind: c })),
    ...(lack.memory?.has ? [{ no: true, text: html`<b>${n}</b> needs ${lack.memory.needs} GB of memory, and may use ${lack.memory.has}. Give it more on its page, under Memory.` }] : []),
    ...(lack.programs.length ? [{ text: html`<b>${n}</b> uses ${lack.programs.length === 1 ? 'the program' : 'the programs'} ${and(lack.programs)} on its computer.` }] : []),
    ...(lack.references.length ? [{ text: html`<b>${n}</b> wants from you: ${lack.references.join('; ')}.` }] : [])] })
  if (!rows.length) return ''
  return html`<div class="jnd"><p class="sm">Before it starts</p><ul>${rows.sort((a, b) => (b.no ? 1 : 0) - (a.no ? 1 : 0)).map((r) => html`<li class=${r.no ? 'no' : ''}>${icon(r.no ? 'warn' : 'check', 18)}<span>${r.text}</span>${r.kind ? html`<a class="btn" href=${`#/connections/new/${r.kind.kind}`}>Connect ${r.kind.name}</a>` : ''}</li>`)}</ul></div>`
}
// an agent that comes only for this step: whoever does the step checks what it made
const comesFor = (s, p) => (s.calls ? html`<p class="hlp cmf"><span>${icon('people', 16)}${s.calls.name ?? 'An agent'} comes for this step</span>${s.who ? `${nameIn(s.who)} checks` : 'You check'} what it makes${s.tries > 1 ? `, and sent it back ${s.tries === 2 ? 'once' : `${s.tries - 1} times`}` : ''}.${p?.files?.length ? html` <span class="cmt">${s.takes?.length ? `Of your files it gets ${and(s.takes.map((f) => f.name))}.` : 'It gets none of your files.'}</span>` : ''}</p>` : '')
function stepBox(cx, p, s, inside = false) {
  if (!s) return ''
  if (cx.state.form?.id === s.id) return stepForm(cx, p, s)
  const open = !OVER.includes(p.state) && s.state !== 'done', plan = BEFORE.includes(p.state), said = sentence(p, s), part = s.progress?.files?.length || s.files.length || s.result
  return html`<section class=${`jsp${inside ? ' in' : ''}`} aria-live="polite" aria-label="The step you chose">${inside ? '' : who(s.who, 46)}<div class="jsx">${inside ? '' : html`<b>${s.title}</b>`}${said ? html`<p>${said}</p>` : ''}${!plan && s.about ? html`<p class="sm">${s.about}</p>` : ''}${comesFor(s, p)}${helpersOf(s)}${s.said && s.state !== 'stuck' && open && !plan ? html`<p>You wanted: “${s.said}”</p>` : ''}</div>
${part ? html`<button type="button" class="tx" onclick=${() => look(cx, p, s)}>${s.state === 'done' ? 'See it' : 'See it so far'}</button>` : ''}
${open && s.aside ? html`<button type="button" class="btn" onclick=${() => stepPut(cx, p, s, { on: true })}>Go on with it</button>` : ''}
${open && s.state !== 'shown' ? pick({ value: s.who?.id ?? YOU, label: 'Who does it', options: people(p), onchange: (v) => stepPut(cx, p, s, { who: idOr(v) }) }) : ''}
${open && ['waits', 'ready', 'working'].includes(s.state) ? html`<button type="button" class="tx" onclick=${() => openForm(cx, { id: s.id, title: s.title, about: s.about, after: s.after })}>Change it</button>` : ''}
${open && ['waits', 'ready', 'stuck'].includes(s.state) ? html`<button type="button" class="tx" onclick=${() => leaveOut(cx, p, s)}>Leave it out</button>` : ''}
${!plan && byId(s.who?.id)?.alive ? html`<button type="button" class="btn" onclick=${() => cx.talkTo({ creature: s.who.id, about: s.title })}>Say something about it</button>` : ''}</section>`
}
async function leaveOut(cx, p, s) {
  if (!BEFORE.includes(p.state) && !await ask({ title: 'Leave this step out?', text: `“${s.title}” is not done then. What waited for it goes on without it.`, yes: 'Leave it out', no: 'Keep it' })) return
  if (await change(cx, () => del(at(p, `/steps/${s.id}`)), { words: `“${short(s.title, 40)}” is left out.` })) cx.set({ sel: null })
}

// ---- what is there already
const share = (s) => html`<b>${s.title}</b>${s.result ? html`<div class="jres">${rich(s.result)}</div>` : s.progress?.text ? html`<div class="jres">${rich(s.progress.text)}</div>` : ''}${files(s.files.length ? s.files : s.progress?.files ?? [])}<small>${nameIn(s.who)}${s.state === 'done' ? '' : ', not finished'}${s.made ? `, mark ${s.made}` : ''}</small>`
export const something = (s) => s.result || s.files.length || s.progress?.text || s.progress?.files?.length
export function look(cx, p, one) {
  const l = one ? [one] : here(p)
  void dialog({ label: one ? one.title : 'What is there so far', wide: true, view: (close) => html`<div class="jbp"><h2 class="dlh">${one ? one.title : `${p.name}, ${p.done} of ${p.of} steps`}</h2><div class=${`spd${one ? ' one' : ''}`}>${l.map((s) => (something(s) ? html`<div>${share(s)}</div>` : html`<div class="e"><span>${s.title}<br>${nameIn(s.who)}, ${says(p, s).replace(/^[A-Z]/, (x) => x.toLowerCase())}</span></div>`))}</div><div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close()}>Close</button></div></div>` })
}
const ready = (p) => {
  const t = p.time
  if (p.state === 'done') return `Ready since ${when(p.endedAt)}`
  if (p.state === 'ended') return `Ended ${when(p.endedAt)}`
  // a time holds only for what the team does: what is the person's own takes as long as they take
  const yours = (p.steps ?? []).filter((x) => !x.who && !['done', 'dropped'].includes(x.state)).length
  if (t?.ready && yours) return `The team is through with its part about ${soon(t.ready.about)}. ${yours === 1 ? 'One piece is' : `${yours} are`} yours, so it is done when you are`
  if (t?.ready) return `Ready about ${soon(t.ready.about)}`
  return t?.away?.length ? `${and(t.away.map((id) => nameOf(byId(id))))} can’t work now, so nobody knows when` : ''
}
const waits = (p) => (p.time?.waits ? `It needs you ${p.time.waits === 1 ? 'once' : `${p.time.waits} times`} on the way.` : '')
const USED = { money: 'spent', plan: 'week', time: 'hours' }
/** In what it is counted: by who is in it now, and by what was used so far. */
export const kindsOf = (p) => { const l = paidBy(p.team.map((x) => x.id)), was = Object.keys(USED).filter((k) => p[USED[k]] > 0); return new Set(p.team.some((x) => byId(x.id)?.pays) ? [...l, ...was] : was.length ? was : l) }
const usedUp = (p) => Object.keys(USED).some((k) => p[KINDS_OF[k]] !== null && p[KINDS_OF[k]] <= p[USED[k]])
export const purse = (cx, p, id) => limitPicks(kindsOf(p), (k) => p[KINDS_OF[k]], (k) => (BEFORE.includes(p.state) ? 0 : p[USED[k]]), (k, v) => change(cx, (b) => patch(at(p), b), { body: { most: p.most, mostWeek: p.mostWeek, mostHours: p.mostHours, [KINDS_OF[k]]: v } }), id)
const PARTS = 5
/** What is there already, each part by its name to open it, and what the project may use. */
function gets(cx, p) {
  const l = here(p).filter(something), open = !OVER.includes(p.state), used_ = took({ usd: p.spent, week: p.week, hours: p.hours })
  return html`<aside class="jgt"><section class="pjk"><h2 class="lab">${open ? 'What is there' : 'What you got'}</h2>${l.length ? html`<ul class="pjl_">${l.slice(-PARTS).reverse().map((s) => html`<li key=${s.id}><button type="button" aria-label=${`Open “${s.title}”, ${s.state === 'done' ? 'done' : 'not finished'}`} onclick=${() => look(cx, p, s)}>${s.state === 'done' ? html`<i class="ok">${icon('check', 14, 3)}</i>` : html`<i class="go"></i>`}<span><b>${s.title}</b><span class="sm">${nameIn(s.who)}${s.state === 'done' ? `, ${when(s.handedAt ?? s.since)}` : ', not finished'}</span></span></button></li>`)}</ul><button type="button" class="tx" onclick=${() => look(cx, p)}>Look inside${p.fresh ? `, ${p.fresh} new` : ''}</button>` : html`<p class="sm">Nothing yet. Each finished part stands here, to open.</p>`}</section>
<section class="pjk"><h2 class="lab">${open ? 'What it may use' : 'What it used'}</h2><p class="sm">${used_ ? `Used ${used_}` : 'Nothing used yet'}${open ? '' : '.'}</p>${open ? html`<div class="jmp">${purse(cx, p)}</div>` : ''}${p.hours > 0 ? html`<p class="sm">Where a model has no price, the time awake is counted.</p>` : ''}${open && p.alone ? html`<p class="sm">${nameIn(p.lead)} goes on until this is done, with short rests. It stops in its hours for sleep, and when its energy or its money is used up.</p>` : ''}</section>${open && checkedPick(cx, p) ? html`<section class="pjk"><h2 class="lab">What needs your yes</h2><div class="tg">${checkedPick(cx, p)}</div></section>` : ''}</aside>`
}

// ---- what waits for the person
const typed = (cx, k) => cx.state.words?.[k] ?? ''
const type = (cx, k) => (_e, t) => cx.set({ words: { ...cx.state.words, [k]: t.value } })
export function field(cx, w, { label, go, send, must = true, more = '' }) {
  const k = `${w.kind}${w.id}`, id = `w${k}`
  return html`<form class="jwf" onsubmit=${async (e) => { e.preventDefault(); const text = typed(cx, k).trim(); if (must && !text) return; if (await send(text)) cx.set({ words: { ...cx.state.words, [k]: '' }, no: null }) }}><label class="vh" for=${id}>${label}</label><input id=${id} class="fd" maxlength="1000" placeholder=${label} value=${typed(cx, k)} oninput=${type(cx, k)}><button type="submit" class="btn pri" ?disabled=${must && !typed(cx, k).trim()}>${go}</button>${more}</form>`
}
/** Cards are for a few: past three, one line says how many more wait, and a press shows them all. */
const WANTS = 3
const wantsFew = (cx, p, w) => (w.length <= WANTS + 1 || cx.state.allWants ? w.map((x) => wants(cx, p, x)) : html`${w.slice(0, WANTS).map((x) => wants(cx, p, x))}<p class="sm">${w.length - WANTS} more wait for you in this project. <button type="button" class="tx" onclick=${() => cx.set({ allWants: true })}>Show all ${w.length}</button></p>`)
export function wants(cx, p, w) {
  const its = p.endless && w.kind === 'still' && !w.step ? endlessWants(cx, p, w) : null
  if (its) return its
  const s = w.step && p.steps.find((x) => x.id === w.step.id), x = { id: w.creature, name: nameOf(byId(w.creature)) || 'Somebody' }, n = x.name, yes = (b, words) => change(cx, (v) => post(`/asks/${w.id}?seen=${w.plan ?? w.at}`, v), { body: b, words })
  const box = (say, inside, more = '') => html`<section class="askb" key=${`${w.kind}${w.id}`}>${w.kind === 'yours' || !w.creature ? whose({ name: 'You', from: ago(w.at), right: chip('Needs you', 'need') }) : whose({ sign: face(x, 24, { awake: true }), name: n, from: ago(w.at), right: chip('Needs you', 'need') })}<div class="jsx"><p class="jas">${say}</p>${more}</div>${inside}</section>`
  if (w.kind === 'question') { const answer = (text) => change(cx, (b) => post(at(p, `/steps/${s.id}/answer?seen=${w.at}`), b), { body: { text }, words: `${n} goes on with it.` }); return box(`${n} asks: ${s.question?.text ?? w.text}`, html`${w.options.length ? html`<div class="tg">${w.options.map((o, i) => html`<button type="button" class=${`btn${i ? '' : ' pri'}`} onclick=${() => answer(o)}>${o}</button>`)}</div>` : ''}${field(cx, w, { label: w.options.length ? 'Or in your own words' : 'Your answer', go: 'Answer', send: answer })}`, html`<p class="sm">About “${s.title}”</p>`) }
  if (w.kind === 'result') return box(`${n} shows you “${s.title}”`, cx.state.no === w.id ? field(cx, w, { label: 'What should be different?', go: 'Send it back', send: (why) => yes({ yes: false, why }, `${n} does it again.`), more: html`<button type="button" class="btn" onclick=${() => cx.set({ no: null })}>Never mind</button>` }) : html`<div class="tg"><button type="button" class="btn pri" onclick=${() => yes({ yes: true }, 'Good. It goes on.')}>Good</button><button type="button" class="btn" onclick=${() => { cx.set({ no: w.id }); cx.el.querySelector('.jwf input')?.focus() }}>Change something</button></div>`, html`${s.result ? html`<div class="jres">${rich(s.result)}</div>` : ''}${files(s.files)}`)
  if (w.kind === 'stuck') return box(`${n} is stuck with “${s.title}”${s.said ? `: ${s.said}` : ''}`, field(cx, w, { label: 'What should it do?', go: 'Tell it', send: (text) => stepPut(cx, p, s, { words: text }, 'It tries again.') }), html`<p class="sm">Or give it to somebody else, under “Who does it”.</p>`)
  if (w.kind === 'yours') return box(`Your turn: ${s.title}`, field(cx, w, { label: 'What came of it, if they need to know', go: 'It is done', must: false, send: (text) => change(cx, (b) => post(at(p, `/steps/${s.id}/done`), b), { body: { text }, words: 'Thank you. It goes on.' }) }), s.about ? html`<p class="sm">${s.about}</p>` : '')
  if (w.kind === 'money') return box(p.endless ? w.text : 'What it may use is used up. Everybody waits.', html`<div class="tg">${purse(cx, p)}<button type="button" class="btn pri" ?disabled=${usedUp(p)} onclick=${() => change(cx, (b) => post(at(p, '/go'), b), { words: 'It goes on.' })}>Go on</button></div>`)
  if (w.kind === 'still') return box(s ? `Nothing came of “${s.title}” for a day` : `${n} has not made a plan for a day`, html`<button type="button" class="btn" onclick=${() => cx.talkTo({ creature: w.creature, about: s?.title ?? p.name })}>Write to ${n}</button>`, html`<p class="sm">${s ? 'You can also give it to somebody else, under “Who does it”.' : 'Put somebody else in charge, or write the steps yourself.'}</p>`)
  return ''
}

// ---- before the start
/** Whether a ticket that somebody other than its builder checked still waits for a yes: only where the team has somebody who checks. */
const checkedPick = (cx, p) => (p.roles.some((r) => r.role === 'checker') || p.checkedOk ? html`<label>What somebody else checked ${pick({ value: p.checkedOk ? 'done' : 'shown', label: 'What somebody else checked', options: [{ value: 'shown', label: 'waits for your yes' }, { value: 'done', label: 'is done without your yes' }], onchange: (v) => change(cx, (b) => patch(at(p), b), { body: { checkedOk: v === 'done' }, words: v === 'done' ? 'From now on what somebody else checked is done without your yes.' : 'You are asked about each result again.' }) })}</label>` : '')
export const leads = (cx, p) => pick({ value: p.lead?.id ?? YOU, label: 'In charge', options: [...p.team.map((x) => ({ value: x.id, label: nameIn(x) })), { value: YOU, label: 'You' }], onchange: (v) => change(cx, (b) => patch(at(p), b), { body: { lead: idOr(v) } }) })
function planning(cx, p) {
  const c = byId(p.lead?.id), n = nameIn(p.lead)
  return html`<section class="jwt" role="status">${creature(c, 132, { awake: !halts(c) })}<h2>${n} makes the plan</h2><p>${beginsWhen(c, n, 'makes the plan')}</p><p>Nothing else starts before you have seen it. You can leave this page: Work shows a line when the plan is there.</p></section>
<div class="tg jst"><label>In charge ${leads(cx, p)}</label><button type="button" class="btn" onclick=${() => cx.talkTo({ creature: p.lead.id, about: short(p.name, 60) })}>Write to ${n}</button>${cx.state.form ? '' : html`<button type="button" class="tx" onclick=${() => newStep(cx, p)}>Write the steps yourself</button>`}</div>${cx.state.form ? adds(cx, p) : ''}`
}
async function start(cx, p, b) {
  // a project is not held to what the lab may use in a day: its own limit is what counts
  // a plan has no price, so there is no jar to take it from
  const kinds = kindsOf(p), priced = kinds.has('money')
  const go = !priced ? !kinds.has('plan') || await ask({ title: 'Start the team?', text: `It costs nothing more than your subscription. ${p.mostWeek === null ? 'It uses as much of it as it takes.' : `When it has used ${pc(p.mostWeek)} of the subscription’s week, everybody waits for you.`}`, yes: 'Start the team', no: 'Not yet' })
    : await spend(b, { about: p.time?.cost ?? p.most, upTo: p.time?.cost == null, go: 'Start the team', jar: { limit: null, left: null } })
  if (go) await change(cx, (v) => post(at(p, '/start'), v), { body: { plan: p.plan }, words: 'The team begins.' })
}
function planned(cx, p, w) {
  const n = nameIn(p.lead), plan = w.find((x) => x.kind === 'plan')
  if (!p.of) return html`<div class="jpl"><div><h2>Which steps does it take?</h2><p class="sm">Each step is done by one of the team, or by you. They start when you say so.</p></div>${adds(cx, p)}</div>`
  return html`<section class="jpl"><div class="jph">${who(p.lead, 46)}<div><h2>${p.lead ? `${n} would do it like this` : 'Your plan'}</h2><p class="sm">Press a step to change it or to give it to somebody else.</p></div></div>
<div class="lnb">${board(cx, p, false)}</div>${stepBox(cx, p, selected(cx, p))}
<div class="tg jmr">${adds(cx, p)}${plan ? html`<button type="button" class="tx" aria-expanded=${String(cx.state.no === plan.id)} onclick=${() => cx.set({ no: cx.state.no === plan.id ? null : plan.id })}>Ask for another plan</button>` : ''}<label>In charge ${leads(cx, p)}</label><label>Shows you ${pick({ value: p.show, label: 'Shows you', options: [{ value: 'each', label: 'every finished step' }, { value: 'end', label: 'only the end' }], onchange: (v) => change(cx, (b) => patch(at(p), b), { body: { show: v } }) })}</label>${checkedPick(cx, p)}</div>
${plan && cx.state.no === plan.id ? field(cx, plan, { label: 'What should be different?', go: 'Ask again', send: (why) => change(cx, (v) => post(`/asks/${plan.id}?seen=${plan.plan}`, v), { body: { yes: false, why }, words: `${n} makes another plan.` }) }) : ''}
${needsBox(p)}<div class="jgo"><div><p class="sm">You get</p><p class="jgw">${p.gives ?? short(p.name, 60)}</p><p class="sm">${[ready(p), waits(p)].filter(Boolean).join('. ').replace('..', '.')}</p></div><label>May use ${purse(cx, p)}</label><button type="button" class="btn pri big" onclick=${(_e, b) => start(cx, p, b)}>Start the team</button></div></section>`
}

// ---- while it runs, and after
function result(p) {
  const l = here(p), end = l.filter((s) => s.state === 'done' && something(s) && !l.some((x) => x.after.includes(s.n)))
  return end.length ? html`<div class="ppr">${whose({ sign: who(end[0].who, 22), name: and([...new Set(l.map((s) => (s.who ? nameIn(s.who) : 'you')))]), from: 'made it', right: p.state === 'done' ? chip('Done', 'ok') : '' })}<h2>${p.gives ?? p.name}</h2>${end.map((s) => html`<div key=${s.id}>${end.length > 1 ? html`<b>${s.title}</b>` : ''}${s.result ? html`<div class="jtx" tabindex="0" role="region" aria-label=${s.title}>${rich(s.result)}</div>` : ''}${files(s.files)}</div>`)}</div>${end.some((s) => s.result) ? html`<div class="tg jun"><button type="button" class="tx" onclick=${() => copy(end.map((s) => s.result).filter(Boolean).join('\n\n'))}>Copy</button></div>` : ''}` : ''
}
const WHAT = { 'handed over': 'A new agent took over the work', began: (n) => `${n} made a project of what you asked`, made: 'You made the project', planned: (n) => `${n} made a plan`, due: 'A day that cannot move is close', 'comes back': (n) => `${n} said that it comes back`, once: (n) => `${n} said that it is done once`, round: 'Its next round began', 'brought back': 'You brought it back to the board', skipped: (n) => `${n} left a round out`, cost: (n) => `${n} noted what it costs you`, 'waits outside': (n) => `${n} waits for somebody outside`, named: (n) => `${n} gave it a short name`, 'no plan': 'You asked for another plan', started: 'You started it', paused: 'You paused it', money: 'What it may use was used up', 'goes on': 'It went on', ended: 'You ended it', changed: 'You changed it', added: (n) => `${n} added a ticket`, dropped: (n) => `${n} left a ticket out`, gave: (n) => `${n} passed it on`, took: (n) => `${n} took it up`, 'put aside': (n) => `${n} put it aside`, 'takes up': 'You wanted it done now', 'waits for the lab': (n) => `${n} waits for the Lab`, lab: 'The Lab has the result', 'handed in': (n) => `${n} handed it in`, left: (n) => `${n} put it down`, asked: (n) => `${n} asked you`, answered: 'You answered', stuck: (n) => `${n} is stuck`, back: (n) => `${n} sent it back`, did: 'You did your ticket', yes: 'You said yes', done: 'All is done', 'let go': (n) => `${n} had no ticket left and is out of the team`, gone: 'Somebody of the team is not there any more', 'looks later': (n) => `${n} looks at it again later`, 'looks again': (n) => `${n} looks how it did`, 'helped yes': 'It helped', 'helped no': 'It didn’t help', 'helped unclear': 'Nobody can say if it helped', reported: (n) => `${n} sent its report`, 'new week': 'A new week began, and it went on', 'to check': 'It went to a check', queue: 'More waited for a check than those who check could take', 'checked is done': 'You let what somebody else checked be done without your yes', 'checked is shown': 'You want to see what the team checked before it is done', 'no check': (n) => `Nobody but ${n} could check it, so it went on without a check`, checked: (n) => `${n} checked it and let it pass`, 'not passed': (n) => `${n} checked it and sent it back`, 'to send out': 'It went on to be sent out', 'sent out': (n) => `${n} sent it out`, 'not sent out': (n) => `${n} could not send it out`, 'taken back': (n) => `${n} took it back`, role: (n) => `${n} said who does what`, decided: (n) => `${n} decided without asking you`, page: (n) => `${n} wrote down how it works`, 'came in': 'Something came in from outside', comment: (n) => `${n} wrote on it`, overview: (n) => `${n} arranged the Overview`, 'overview back': (n) => `${n} put the Overview back`, 'overview for all': (n) => `${n} made this Overview the layout of all projects`, 'overview for all off': (n) => `${n} gave all projects Evoflock’s layout again`, 'overview asks': (n) => `${n} suggested how the Overview could look`, 'overview no': (n) => `${n} said no to a new Overview`, held: 'It still answers after going out', 'does not answer': 'It stopped answering after going out', down: 'It stopped answering', 'answers again': 'It answers again' }
/** One line of what happened, in words. */
export const happened = (p, x) => { const f = WHAT[x.what] ?? x.what, n = x.by ? nameIn(x.by) : x.app ? 'The app' : 'You'; return typeof f === 'function' ? f(n) : f }
export function log(cx, p) {
  const l = cx.data.log
  return html`<div class="jlg"><button type="button" class="tx" aria-expanded=${String(!!cx.state.log)} onclick=${() => { cx.set({ log: !cx.state.log }); if (cx.state.log) void cx.reload() }}>What happened</button>${cx.state.log && l ? html`<ol>${l.map((x) => { const f = WHAT[x.what] ?? x.what, s = p.steps.find((y) => y.n === x.step), n = x.by ? nameIn(x.by) : x.app ? 'The app' : 'You'; return html`<li><small>${when(x.at)}</small><span>${typeof f === 'function' ? f(n) : f}${s ? `: ${s.title}` : ''}${x.words && x.words !== s?.title ? html`<i>“${x.words}”</i>` : ''}</span></li>` })}</ol>` : ''}</div>`
}
function running(cx, p, w) {
  const over = OVER.includes(p.state)
  // a team that runs it by itself: every ticket by where it is, and beside it the team, where you are asked, and the week
  if (isTeam(p)) return html`${wantsFew(cx, p, w)}<div class="jrn tm"><div class="jrm">${over ? result(p) : ''}${teamBoard(p, cx.state.sel ? selected(cx, p) : null, (s) => cx.set({ sel: s.id, form: null }))}${cx.state.sel ? stepBox(cx, p, selected(cx, p)) : ''}${over ? '' : html`<div class="tg jmr">${adds(cx, p)}</div>`}${gets(cx, p)}${log(cx, p)}</div><div class="tsa">${teamSide(cx, p, !over)}</div></div>`
  return html`${wantsFew(cx, p, w)}<div class=${`jrn${p.alone ? ' solo' : ''}`}><div class="jrm">${over ? result(p) : ''}${p.alone ? stepList(cx, p) : html`${isPhone() ? html`<h2 class="lnh">Who does what</h2>` : ''}<div class="lnb">${board(cx, p, true)}</div>${stepBox(cx, p, selected(cx, p))}`}${over ? '' : html`<div class="tg jmr">${adds(cx, p)}</div>`}${log(cx, p)}</div>${gets(cx, p)}</div>`
}
function sub(p) {
  if (p.endless) return endlessSub(p)
  const lead = p.alone ? `${nameIn(p.lead)} does it` : p.lead ? `${nameIn(p.lead)} is in charge` : 'You are in charge'
  if (p.state === 'planning') return `${lead}. The plan comes first.`
  if (p.state === 'planned') return `${lead}. It has not started.`
  if (p.state === 'done') return `It is done, since ${when(p.endedAt)}.`
  if (p.state === 'ended') return `You ended it on ${date(p.endedAt)}.`
  const steps = `${p.done} of ${p.of} steps are done`
  return p.state === 'paused' ? `On pause. ${steps}. Nobody works on it.` : `${lead}. ${steps}. ${ready(p) ? `${ready(p)}.` : ''}`
}
/** One more thing for this team: a step at its end. */
function askBox(cx, p) {
  const s = cx.state, f = (s.more ??= { q: '', who: p.lead?.id ?? p.team[0]?.id ?? YOU }), l = [...p.team.map((x) => ({ value: x.id, label: nameIn(x) })), { value: YOU, label: 'You' }]
  const go = async (e) => {
    e.preventDefault()
    const text = f.q.trim()
    if (!text) return
    const r = await change(cx, (b) => post(at(p, '/steps'), b), { body: { title: short(text, 116), about: text.length > 116 ? text : '', who: idOr(f.who), after: [] }, words: `${f.who === YOU ? 'You have' : `${nameOf(byId(f.who)) || 'It'} has`} it on the list.` })
    if (r) { s.more = null; cx.set({ sel: r.project.steps.at(-1).id }) }
  }
  return html`<div class="wkf_"><form class="pjb" onsubmit=${go}><label class="vh" for="pjq">What should they do?</label><input id="pjq" maxlength="2000" autocomplete="off" placeholder="What should they do?" value=${f.q} oninput=${(_e, i) => { f.q = i.value; cx.draw() }}>${f.q.trim() ? pick({ value: f.who, label: 'Who does this', options: l, onchange: (v) => { f.who = v === YOU ? v : Number(v); cx.draw() } }) : ''}<button type="submit" class="btn pri" ?disabled=${!f.q.trim()}>Give it</button></form></div>`
}
async function end(cx, p) {
  if (await ask({ title: 'End this project?', text: 'Nobody goes on with it, and it can’t be started again. What is there already stays.', yes: 'End it', no: 'Keep it', red: true })) await change(cx, (b) => post(at(p, '/end'), b), { words: 'It is over.' })
}
/** What the connections of the person show for this project: asked beside the page, once a minute. */
export function strip(cx, p) {
  const again = () => cx.draw(), h = stripsNow(p.id, p.page?.repo ?? null, again)
  return stripCard(h.strips, { sign, tab: cx.state.tab, pick: (tab) => cx.set({ tab }), choices: h.choices, choose: (s, name, value) => void did(() => chooseHere(p.id, s, name, value, again), 'Chosen for this project.') })
}
/** What extensions add to every project's page: their screens of the app's own lists, filled with this project's team. */
function added(cx, p) {
  const of = { agents: [p.lead, ...(p.team ?? [])].filter(Boolean).map((w) => w.id), project: p.id }
  return screensAt('project').map((s) => html`<div class="xsh" key=${`xs${s.id}`}><h2>${s.name}</h2>${markOf(cx, s)}</div>${inPage(cx, s, { jobs: cx.data.addedJobs }, of)}`)
}
function one(cx, p) {
  const w = cx.data.waiting
  // the head of its place says its name and has its talk
  const talks = p.startedAt && !OVER.includes(p.state), placed = !!placeOf(p.room)
  const back = p.alone || !placed ? html`<a class="tx pjb_" href=${p.alone && roomOf(p.room) ? cx.href('work', { sub: ['in', p.room] }) : cx.href('work')}>${icon('back', 18)}${p.alone && roomOf(p.room) ? `Work of ${nameIn(p.lead)}` : 'Work'}</a>` : ''
  const talk = talks && p.alone && byId(p.lead.id)?.alive ? html`<button type="button" class="btn" onclick=${() => cx.talkTo({ creature: p.lead.id, about: short(p.name, 60) })}>Talk about it</button>` : ''
  const acts = OVER.includes(p.state) ? '' : html`${pauses(cx, p, p.state === 'paused' ? 'btn pri' : 'btn')}${talk}<button type="button" class="btn" onclick=${() => end(cx, p)}>End it</button>`
  const asked = p.about && short(p.about, 60) !== p.name ? html`<p class="jab">You asked: “${p.about}”</p>` : '', given = OVER.includes(p.state) ? files(p.files) : filesOf(p.files, (l) => change(cx, (b) => patch(at(p), b), { body: { files: l.map((f) => f.id) } }))
  const more = asked || given ? html`<div class="pjf_">${asked}${given}</div>` : ''
  return html`<div class="mainx jbp" key=${`p${p.id}`}>${projectTop(cx, p, w, { back, line: sub(p), hidden: placed && !p.alone, acts, more })}
${p.state === 'planning' ? html`${w.map((x) => wants(cx, p, x))}${p.endless ? endlessPlanning(cx, p) : planning(cx, p)}` : p.endless ? (p.state === 'planned' ? endlessFirst(cx, p, w) : endlessGoes(cx, p, w)) : p.state === 'planned' ? planned(cx, p, w) : running(cx, p, w)}${!p.endless && !p.alone && ['running', 'paused'].includes(p.state) ? askBox(cx, p) : ''}${OVER.includes(p.state) ? '' : strip(cx, p)}${added(cx, p)}</div>`
}

/** What is open of a project: its Overview, its board, or the plan with its settings. A project of one agent alone, one without
 *  an end, and one that has not begun have only the plan. */
export const boarded = (p) => !!p && !p.alone && !p.endless
export function partOf(cx, p) {
  const x = cx.sub[1]
  if (!boarded(p) || x === 'plan' || /^\d+$/.test(x ?? '')) return 'plan'
  // one that is over opens on what came of it
  return x === 'board' ? 'board' : p.startedAt && !OVER.includes(p.state) ? 'overview' : 'plan'
}
const idOf = (cx) => (/^\d+$/.test(cx.sub[0] ?? '') ? Number(cx.sub[0]) : null)
/** Finished parts are marked as new for as long as the page is open. */
const seen = (cx) => { const p = cx.data?.project; if (p?.fresh) void post(at(p, '/seen')).catch(() => {}) }

export default {
  css: true, every: 5000, title: (cx) => (idOf(cx) === null ? 'Projects' : `${cx.sub[1] === 'board' ? 'Board, ' : cx.sub[1] === 'plan' ? 'Plan, ' : ''}${cx.data?.project?.name ?? 'A project'}`),
  async load(cx) {
    const id = idOf(cx)
    if (id === null) { const r = await get('/team-projects', cx.signal); takeProjects(r); return { id, all: r.projects } }
    try {
      const [d, l, j] = await Promise.all([get(`/team-projects/${id}`, cx.signal), cx.state.log || cx.state.lately ? get(`/team-projects/${id}/log`, cx.signal) : null, wantsJobs(screensAt('project')) ? get('/jobs', cx.signal).catch(() => null) : null])
      // the menu and the head of its place say the same at once
      const p = d.project, was = house.projects?.find((x) => x.id === p?.id), of = (x) => [x?.name, x?.state, x?.done, x?.of].join('|')
      if (p && !p.alone && of(p) !== of(was)) void askPlaces()
      return { id, ...d, log: l?.log ?? null, addedJobs: j?.jobs ?? null }
    } catch (err) { if (err.status === 404) return { id, project: null }; throw err }
  },
  enter(cx) { if (Number(cx.sub[1])) cx.set({ sel: Number(cx.sub[1]) }) },
  turn(cx) { seen(cx); Object.assign(cx.state, { sel: Number(cx.sub[1]) || null, form: null, words: {}, no: null, log: false, arr: null, edit: null, note: '', cols: null }); cx.el.scrollTop = 0; void cx.reload().then(cx.stand) },
  leave: seen,
  view(cx) {
    const d = cx.data, id = idOf(cx)
    if (d.id !== id) return html`<h1 class="vh">Projects</h1><div class="wt"><div class="sk" style="height:34px;width:320px"></div><div class="sk" style="height:220px"></div></div>`
    if (id === null) return listOf(cx, d.all)
    const p = d.project, part = p ? partOf(cx, p) : null
    if (part === 'overview' || part === 'board') {
      // what happened is asked for once the Overview shows it
      if (part === 'overview' && !d.log && !cx.state.lately && p.overview.panels.flat().some((x) => x.kind === 'lately')) { cx.state.lately = true; void cx.reload() }
      return html`<div class=${`mainx jbp ${part === 'board' ? 'pbd_' : 'pov_'}`} key=${`${part}${p.id}`}>${part === 'board' ? ticketBoard(cx, p, d.waiting) : overview(cx, p, d.waiting)}</div>`
    }
    return p ? one(cx, p) : html`<div class="none"><h1>There is no such project</h1><p>The address may be from another house.</p><a class="btn pri" href=${cx.href('work')}>See all work</a></div>`
  },
}
