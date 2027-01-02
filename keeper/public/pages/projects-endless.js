// A project without an end, #/projects/3: an agent looks after something from now on. It tries one thing after another, keeps
// what helped, and reports once a week. First the list of what it would try, which waits for a yes; then what it tries now,
// what comes next and what came of the rest.
import { del, patch, post } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, nameOf } from '../lib/house.js'
import { pc, usd } from '../lib/jar.js'
import { menuFor, openCx } from '../lib/menu.js'
import { bar, chip, num, whose } from '../lib/parts.js'
import { rich } from '../lib/rich.js'
import { ago, date, DAY, midnight, weekday, when } from '../lib/time.js'
import { ask, dialog, icon, pick } from '../lib/ui.js'
import { isTeam, teamSide, workOf } from './projects-team.js'
import { html } from '../lib/view.js'
import { rests } from '../lib/work-card.js'
import { able, beginsWhen, halts, change, files, KINDS_OF, nameIn, rhythmPicks, short, soon, zoneHere } from './jobs-parts.js'
import { at, field, here, kindsOf, leads, log, look, needsBox, purse, something, wants, who } from './projects.js'

const OVER = ['done', 'ended']
const isLead = (p, s) => s.who && p.lead && s.who.id === p.lead.id
/** What is at work or needs somebody; the rest of what is open waits for its turn. */
const busy = (s) => s.lab || !['waits', 'done'].includes(s.state)
/** "Mon", or "18 Dec" when that is longer ago or further away than a week. */
const shortDay = (ms) => (Math.abs(midnight(ms) - midnight(Date.now())) < 7 * DAY ? weekday(ms).slice(0, 3) : date(ms))

export function endlessSub(p) {
  const n = p.lead ? nameIn(p.lead) : 'Nobody', looks = `${n} looks after it`
  if (p.state === 'planning') return `${looks}. The list of what to try comes first.`
  if (p.state === 'planned') return `${looks}. It has not started.`
  if (OVER.includes(p.state)) return `You ended it on ${date(p.endedAt)}.`
  if (p.state === 'paused') return p.why === 'money' ? `What it may use this week is used up. It goes on by itself ${soon(p.endless.reportAt)}.` : 'On pause. Nobody works on it.'
  return `${looks}, since ${date(p.startedAt)}.`
}

// ---- what is to be tried
/** The page that is drawn, for the menu of an idea. */
let shown = null
function ideaMenu(cx, p) {
  shown = { cx, p }
  menuFor('idea', (e) => {
    const { cx, p } = shown, s = p.steps.find((x) => String(x.id) === e.dataset.id)
    if (!s) return null
    const first = here(p).find((x) => !busy(x) && x.state !== 'done') === s, others = p.team.filter((x) => x.id !== s.who?.id), put = (body, words) => change(cx, (b) => patch(at(p, `/steps/${s.id}`), b), { body, words })
    return { title: short(s.title, 40), items: [
      ...(s.aside ? [{ icon: 'up', text: 'Go on with it', key: 'g', do: () => put({ on: true }) }] : []),
      ...(first ? [] : [{ icon: 'up', text: 'Try this first', key: 't', do: () => put({ first: true }) }]),
      { icon: 'pen', text: 'Change it', key: 'c', do: () => openForm(cx, s) },
      ...others.slice(0, 5).map((x) => ({ icon: 'people', text: `Give it to ${nameIn(x)}`, do: () => put({ who: x.id }, `${nameIn(x)} has it.`) })),
      { icon: 'close', text: 'Leave it out', key: 'l', bad: true, do: () => change(cx, () => del(at(p, `/steps/${s.id}`)), { words: `“${short(s.title, 40)}” is left out.` }) }] }
  })
}
const openForm = (cx, s) => { cx.set({ form: s ? { id: s.id, title: s.title, hope: s.hope ?? '', about: s.about } : { id: 0, title: '', hope: '', about: '' } }); cx.el.querySelector('#it')?.focus() }
function ideaForm(cx, p) {
  const f = cx.state.form, set = (o) => cx.set({ form: { ...f, ...o } })
  const save = async (e) => {
    e.preventDefault()
    if (!f.title.trim()) return
    const body = { title: f.title.trim(), hope: f.hope.trim(), about: f.about.trim() }
    if (await change(cx, (b) => (f.id ? patch(at(p, `/steps/${f.id}`), b) : post(at(p, '/steps'), b)), { body, words: f.id ? '' : 'It is tried next.' })) cx.set({ form: null })
  }
  return html`<form class="jed" key="form" onsubmit=${save}><label for="it">What should be tried?</label><input id="it" class="fd" maxlength="120" value=${f.title} oninput=${(_e, t) => set({ title: t.value })}><label for="ih">What should get better by it?</label><input id="ih" class="fd" maxlength="300" value=${f.hope} oninput=${(_e, t) => set({ hope: t.value })}><label for="ia">What else matters</label><textarea id="ia" class="fd" maxlength="2000" value=${f.about} oninput=${(_e, t) => set({ about: t.value })}></textarea><div class="tg"><button type="submit" class="btn pri" ?disabled=${!f.title.trim()}>${f.id ? 'Keep it' : 'Add it'}</button><button type="button" class="btn" onclick=${() => cx.set({ form: null })}>Never mind</button></div></form>`
}
const adds = (cx, p) => (cx.state.form?.id === 0 ? ideaForm(cx, p) : html`<div><button type="button" class="btn" onclick=${() => openForm(cx, null)}>${icon('plus', 16)}Add an idea</button></div>`)
function ideas(cx, p, l) {
  ideaMenu(cx, p)
  const over = OVER.includes(p.state)
  return html`<ol class="nel">${l.map((s, i) => (cx.state.form?.id === s.id ? html`<li key=${s.id} class="ned">${ideaForm(cx, p)}</li>` : html`<li key=${s.id} data-cx=${over ? null : 'idea'} data-id=${s.id}><span class="nen">${i + 1}</span><span class="net"><b>${s.title}${s.key ? html` <small class="k-mono cpy">${s.key}</small>` : ''}</b>${s.aside || s.hope || s.about ? html`<span class="sm">${s.aside ? `Put aside: ${short(s.aside, 200)}` : s.hope || short(s.about, 160)}</span>` : ''}</span>${s.yours ? chip('Your idea') : ''}${isLead(p, s) ? '' : html`<span class="sm">${nameIn(s.who)}</span>`}${over ? '' : html`<button type="button" class="nem" aria-haspopup="menu" aria-label=${`What to do with “${s.title}”`} onclick=${(_e, b) => { const r = b.getBoundingClientRect(); openCx(b, r.right, r.bottom + 6) }}>${icon('more', 18)}</button>`}</li>`))}</ol>`
}

// ---- before the start
export function endlessPlanning(cx, p) {
  const c = byId(p.lead?.id), n = nameIn(p.lead)
  return html`<section class="jwt" role="status">${creature(c, 132, { awake: !halts(c) })}<h2>${n} looks how things are</h2><p>${beginsWhen(c, n, 'does this')}</p><p>Then it writes down what it would try first. Nothing begins before you have seen that list.</p></section>
<div class="tg jst"><button type="button" class="btn" onclick=${() => cx.talkTo({ creature: p.lead.id, about: short(p.name, 60) })}>Write to ${n}</button>${cx.state.form ? '' : html`<button type="button" class="tx" onclick=${() => openForm(cx, null)}>Write the list yourself</button>`}</div>${cx.state.form ? ideaForm(cx, p) : ''}`
}
const setRhythm = (cx, p) => (o) => change(cx, (b) => patch(at(p), b), { body: { rhythm: { ...p.endless.rhythm, zone: zoneHere(), ...o } } })
/** How fast a team that was handed it goes through its list, such as how often a channel posts. */
const pacePick = (cx, p) => { const now = String(p.endless.rhythm.out ?? ''), l = ['1', '2', '3', '5', '7', '14']; return html`<label>Begins ${pick({ value: now, label: 'Begins', options: [...l, ...(now && !l.includes(now) ? [now] : [])].map((value) => ({ value, label: value === '1' ? 'one new thing a week' : value === '7' ? 'one new thing a day' : `up to ${value} new things a week` })).concat({ value: '', label: 'the next as soon as one is done' }), onchange: (v) => setRhythm(cx, p)({ out: v ? Number(v) : null }) })}</label>` }
const settings = (cx, p) => html`${rhythmPicks(p.endless.rhythm, setRhythm(cx, p))}${p.handsOff ? pacePick(cx, p) : ''}<label>May use each week ${purse(cx, p)}</label>${p.team.length > 1 ? html`<label>In charge ${leads(cx, p)}</label>` : ''}<label>Shows you ${pick({ value: p.show, label: 'Shows you', options: [{ value: 'end', label: 'the weekly report' }, { value: 'each', label: 'every result first' }], onchange: (v) => change(cx, (b) => patch(at(p), b), { body: { show: v } }) })}</label>`
export function endlessFirst(cx, p, w) {
  const l = here(p), n = nameIn(p.lead), plan = w.find((x) => x.kind === 'plan')
  return html`<section class="jpl"><div class="jph">${who(p.lead, 46)}<div><h2>${plan ? `${n} would try this first` : 'This is tried first'}</h2><p class="sm">It takes one at a time, looks whether it helped, and adds what it learns.</p></div></div>
${ideas(cx, p, l)}${adds(cx, p)}${needsBox(p)}<div class="tg jst">${settings(cx, p)}</div>
<div class="tg"><button type="button" class="btn pri" ?disabled=${!l.length || !p.lead} onclick=${() => change(cx, (b) => post(at(p, '/start'), b), { body: { plan: p.plan }, words: `${n} begins.` })}>Begin</button>${plan ? html`<button type="button" class="btn" aria-expanded=${String(cx.state.no === plan.id)} onclick=${() => cx.set({ no: cx.state.no === plan.id ? null : plan.id })}>Ask for another list</button>` : ''}</div>
${plan && cx.state.no === plan.id ? field(cx, plan, { label: 'What should be different?', go: 'Ask again', send: (why) => change(cx, (v) => post(`/asks/${plan.id}?seen=${plan.plan}`, v), { body: { yes: false, why }, words: `${n} writes another list.` }) }) : ''}</section>`
}

// ---- what needs the person, and no other project has
export function endlessWants(cx, p, w) {
  const box = (say, more, inside) => html`<section class="askb" key=${w.id}>${whose({ sign: p.lead ? who(p.lead, 24) : '', name: p.lead ? nameIn(p.lead) : 'Nobody', from: ago(w.at), right: chip('Needs you', 'need') })}<div class="jsx"><p class="jas">${say}</p><p class="sm">${more}</p></div>${inside}</section>`
  if (w.id.startsWith('n')) {
    const l = able().filter((c) => !c.onTask), give = (id) => { const x = Number(id); return change(cx, (b) => patch(at(p), b), { body: { team: [...new Set([...p.team.map((t) => t.id), x])], lead: x }, words: `${nameOf(byId(x))} looks after it now.` }) }
    return box('Nobody looks after this now', 'Whoever did is not there any more. All that was tried and learned is kept for the next one.', pick({ value: '', label: 'Who looks after it', options: [{ value: '', label: 'Choose somebody' }, ...l.map((c) => ({ value: c.id, label: nameOf(c) }))], onchange: (v) => v && give(v) }))
  }
  if (!w.id.startsWith('r')) return null
  const n = nameIn(p.lead)
  return box(`${n} has not written its report for a day`, 'You can ask what keeps it.', html`<button type="button" class="btn" onclick=${() => cx.talkTo({ creature: w.creature, about: short(p.name, 60) })}>Write to ${n}</button>`)
}

// ---- while it goes on
const HELPED = { yes: ['Helped', 'ok'], no: ['Didn’t help', ''], unclear: ['Not clear', ''] }
const came = (s) => (s.helped ? chip(...HELPED[s.helped]) : s.lookAt ? chip(s.lookAt <= Date.now() ? 'Looks again soon' : `Look again ${shortDay(s.lookAt)}`, 'on') : '')
const said = (s) => { const g = s.progress; return [s.hope, s.lab ? `Waits for the Lab: ${s.lab.join(', ')}` : s.state === 'ready' ? 'Goes on with it soon' : g?.of ? `${g.done} of ${g.of} done, ${when(g.at)}` : g?.text ? `${short(g.text, 120)}, ${when(g.at)}` : ''].filter(Boolean) }
function nowBox(cx, p, l) {
  if (OVER.includes(p.state)) return ''
  if (!l.length) return html`<section class="nnw idle"><h2 class="lab">Now</h2><div class="nnb">${p.lead ? who(p.lead, 40) : ''}<span class="net"><b>${rests(p)}</b><span class="sm">${p.state === 'running' && p.lead ? 'It wakes by itself, takes the next one from the list, and rests again.' : ''}</span></span></div></section>`
  return html`<section class="nnw"><h2 class="lab">Now</h2>${l.map((s) => html`<div class="nnb" key=${s.id}>${who(s.who, 40)}<span class="net"><b>${s.title}${s.key ? html` <small class="k-mono cpy">${s.key}</small>` : ''}</b>${said(s).map((x) => html`<span class="sm">${x}</span>`)}</span>${something(s) ? html`<button type="button" class="btn" onclick=${() => look(cx, p, s)}>See it so far</button>` : ''}</div>`)}</section>`
}
function one(cx, p, s) {
  void dialog({ label: s.title, wide: true, view: (close) => html`<div class="jbp nex"><h2 class="dlh">${s.title}${s.key ? html` <small class="k-mono cpy">${s.key}</small>` : ''}</h2>${s.hope ? html`<p class="sm">Hoped for: ${s.hope}</p>` : ''}<div class="tg">${came(s)}</div>${s.learned ? html`<p>${s.learned}</p>` : ''}${s.result ? html`<h3 class="lab">What was done</h3><div>${rich(s.result)}</div>` : ''}${files(s.files)}<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close()}>Close</button></div></div>` })
}
const FEW = 8
function tried(cx, p, l) {
  const all = cx.state.all || l.length <= FEW + 2
  return html`<section class="pjk"><h2 class="neh">What was tried <span>${p.endless.tried}</span></h2>${l.length ? html`<ul class="nel">${(all ? l : l.slice(0, FEW)).map((s) => html`<li key=${s.id}><button type="button" class="net nep" onclick=${() => one(cx, p, s)}><b>${s.title}</b><span class="sm">${s.learned || (s.result ? short(s.result, 160) : s.hope ?? '')}</span></button><span class="sm nea">${shortDay(s.handedAt ?? s.since)}</span>${came(s)}</li>`)}</ul>${all ? '' : html`<button type="button" class="tx" onclick=${() => cx.set({ all: true })}>Show ${l.length - FEW} more</button>`}` : html`<p class="sm nee">Nothing yet. What helped and what didn’t is kept here.</p>`}</section>`
}
const USED = { money: ['spent', (v) => usd(Math.round(v * 100) / 100 || v), '', ''], plan: ['week', pc, ' of the plan’s week', ''], time: ['hours', (v) => String(Math.round(v * 10) / 10), ' hours awake', ''] }
function used(p) {
  const l = ['money', 'plan', 'time'].filter((k) => kindsOf(p).has(k)).map((k) => { const [f, say, what] = USED[k], most = p[KINDS_OF[k]]; return { part: most ? p[f] / most : null, says: `${p[f] > 0 ? say(p[f]) : 'Nothing'}${p[f] > 0 ? what : ''} used${most === null ? '' : `, of ${say(most)}`}` } })
  return l.map((x) => html`${x.part === null ? '' : bar(x.part)}<p class="sm">${x.says}</p>`)
}
function reports(p) {
  const l = p.endless.reports.filter((r) => r.text !== null)
  void dialog({ label: 'All reports', wide: true, view: (close) => html`<div class="jbp nex"><h2 class="dlh">Reports</h2>${l.map((r) => html`<article key=${r.id}><h3>${date(r.from)} to ${date(r.at)}</h3><p class="sm">${r.tried} tried, ${r.helped} helped</p><div>${rich(r.text)}</div>${files(r.files)}${workOf(null, p, r.work)}</article>`)}<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close()}>Close</button></div></div>` })
}
function side(cx, p) {
  const e = p.endless, r = e.reports.find((x) => x.text !== null), over = OVER.includes(p.state), before = e.reports[0]
  return html`<aside class="nea2"><section class="pjk"><h2 class="lab">${over ? 'In all' : 'This week'}</h2><div class="k-nums">${over ? num('Tried', e.tried, `${e.helped} of them helped`) : [['Tried', 'tried'], ['Helped', 'helped']].map(([name, k]) => num(name, e.now[k], before ? `${before[k]} the week before` : 'its first week', before && e.now[k] > before[k] ? 'ok' : ''))}</div>${over ? '' : html`<div class="neu">${used(p)}</div><div class="nec">${settings(cx, p)}</div>`}</section>
${r ? html`<section class="ner"><p class="neq"><span class="lab">Report</span><span class="sm">${when(r.writtenAt)}</span></p><div class="nex1">${rich(r.text)}</div><button type="button" class="tx" onclick=${() => reports(p)}>${e.reports.filter((x) => x.text !== null).length > 1 ? 'Read all reports' : 'Read it'}</button></section>` : over ? '' : html`<p class="sm">The first report comes ${soon(e.reportAt)}.</p>`}${isTeam(p) ? teamSide(cx, p, !over) : ''}</aside>`
}
export function endlessGoes(cx, p, w) {
  const l = here(p), open = l.filter((s) => s.state !== 'done'), over = OVER.includes(p.state), next = open.filter((s) => over || !busy(s)), asked = new Set(w.map((x) => x.step?.id))
  return html`${w.map((x) => wants(cx, p, x))}<div class="jrn ne"><div class="jrm">${nowBox(cx, p, open.filter((s) => busy(s) && !asked.has(s.id)))}
${over && !next.length ? '' : html`<section class="pjk"><h2 class="neh">${over ? 'Not tried any more' : 'To try next'} <span>${next.length}</span></h2>${next.length ? ideas(cx, p, next) : html`<p class="sm nee">The list is empty. ${p.lead ? `${nameIn(p.lead)} adds what is worth trying the next time it wakes.` : ''}</p>`}${over ? '' : adds(cx, p)}</section>`}
${tried(cx, p, l.filter((s) => s.state === 'done'))}${log(cx, p)}</div>${side(cx, p)}</div>`
}
