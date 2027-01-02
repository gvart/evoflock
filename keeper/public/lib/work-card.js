// A project as a card in the conversation it began in: how far it is, what is done just now, and the way to all of it. An agent
// makes one of a big request (kind 'did' with `project`), and the card follows it until it is over.
import { href } from '../routes.js'
import { get } from './api.js'
import { changed } from './chat.js'
import { creature } from './creature.js'
import { live, num, says as voice, segs, steps, whose } from './drawn.js'
import { byId, nameOf } from './house.js'
import { pc, usd } from './jar.js'
import { chip } from './parts.js'
import { rich } from './rich.js'
import { clock, date, DAY, dayKey, long, midnight, weekday, when } from './time.js'
import { html } from './view.js'

const OVER = ['done', 'ended'], EVERY = 6000
/** id -> {p: the project, or null when it is gone, at: when it was asked for, busy} */
const known = new Map()
async function ask(id) {
  const k = known.get(id) ?? {}
  if (k.busy) return
  known.set(id, { ...k, busy: true })
  let p = k.p
  try { p = (await get(`/team-projects/${id}`)).project } catch (err) { if (err.status === 404) p = null }
  known.set(id, { p, at: Date.now(), busy: false })
  if (JSON.stringify(p) !== JSON.stringify(k.p)) changed()
  // for as long as it is to be seen somewhere and can still change
  if (p !== null && !OVER.includes(p?.state)) setTimeout(() => { if (document.querySelector(`[data-work="${id}"]`)) void ask(id) }, EVERY)
}

/** The step it is at: what needs the person first, then what is worked on, then what comes next. */
export function stepNow(p) {
  const l = p.steps.filter((s) => s.state !== 'dropped'), by = (...states) => l.find((s) => states.includes(s.state))
  // of one without an end nothing is at work until it is taken from the list
  return by('asks', 'shown', 'stuck') ?? by('working') ?? by('ready') ?? (p.endless ? l.find((s) => s.lab) : l.find((s) => s.state === 'waits' && !s.aside) ?? by('waits')) ?? null
}
/** "3 of 5 steps", or "12 tried, 7 helped" of one without an end. */
/** What the pieces of a project are called: tickets where it has a board, steps where one agent works alone or it has no end. */
export const unitOf = (p) => (!p.alone && !p.endless ? (p.of === 1 ? 'ticket' : 'tickets') : p.of === 1 ? 'step' : 'steps')
export const farSays = (p) => (p.endless ? `${p.endless.tried} tried, ${p.endless.helped} helped` : `${p.done} of ${p.of} ${unitOf(p)}`)
/** "today at 09:00", "tomorrow at 09:00", "on Monday at 09:00" */
const next = (ms) => { const d = Math.round((midnight(ms) - midnight(Date.now())) / DAY); return `${d < 1 ? 'today' : d === 1 ? 'tomorrow' : d < 7 ? `on ${weekday(ms)}` : `on ${date(ms)}`} at ${clock(ms)}` }
/** Of one without an end that does nothing now: when it goes on. */
export function rests(p) {
  const e = p.endless
  if (!p.lead) return 'Nobody looks after it now'
  if (p.state === 'paused') return p.why === 'money' ? `Its week is used up, it goes on ${next(e.reportAt)}` : 'On pause'
  return e.turnAt > Date.now() ? `Rests, and goes on ${next(e.turnAt)}` : 'Goes on soon'
}
function far(p, s) {
  if (!s) return ''
  const g = s.progress, on = g?.of ? `${g.done} of ${g.of}` : ''
  if (s.lab) return 'Waits for a result of the Lab'
  if (s.aside) return 'Put aside for now'
  if (s.state === 'working') return g ? [on || g.text, when(g.at)].filter(Boolean).join(', ') : 'Works on it'
  return s.state === 'ready' ? (s.who ? 'Begins soon' : 'It is your turn') : ''
}
function says(p) {
  const now = stepNow(p)
  if (p.state === 'done') return ['Done', 'ok', p.gives ?? 'All of it is done', `${p.endedAt - p.startedAt > 60_000 ? `Took ${long(p.endedAt - p.startedAt)}, done` : 'Done'} ${dayKey(p.endedAt) === dayKey(Date.now()) ? `at ${clock(p.endedAt)}` : `on ${date(p.endedAt)}`}`]
  if (p.state === 'ended') return ['Ended', '', 'You ended it', when(p.endedAt)]
  if (p.endless && !now && ['running', 'paused'].includes(p.state)) return [p.state === 'paused' ? 'On pause' : 'Going on', p.state === 'paused' ? '' : 'acc', rests(p), '']
  if (p.state === 'paused') return ['On pause', '', now?.title ?? '', p.why === 'money' ? 'What it may use is used up' : 'Goes on when you say so']
  if (p.endless && p.state === 'planning') return ['Begins', 'acc', 'It looks how things are', 'Then it writes down what it would try']
  if (p.endless && p.state === 'planned') return ['Waits for your yes', 'warn', 'What it would try first', p.steps[0]?.title ?? '']
  if (p.state !== 'running') return ['Planned', '', 'It has not begun yet', '']
  const [word, tone] = { asks: ['Asks you', 'warn'], shown: ['Ready to look at', 'warn'], stuck: ['Is stuck', 'warn'] }[now?.state] ?? ['Going on', 'acc']
  return [word, tone, now?.title ?? '', now?.state === 'shown' ? p.gives ?? '' : now?.state === 'asks' ? now.question?.text ?? '' : far(p, now)]
}

/** The weekly report of a project without an end, as its agent sent it into the talk. */
export function reportCard(m) {
  const k = known.get(m.did.project)
  if (!k) void ask(m.did.project)
  const p = k?.p, r = p?.endless?.reports.find((x) => x.id === m.did.report), [first, ...rest] = m.text.split('\n\n'), name = first.replaceAll('*', '').replace(/^Weekly report: /, '')
  const use = r ? [[r.spent, usd, 'used'], [r.week, pc, 'of the plan’s week'], [r.hours, (v) => `${Math.round(v * 10) / 10}`, 'hours awake']].filter(([v]) => v > 0) : []
  const lead = p?.lead
  return html`<article class="k-up rpc" aria-label=${`Weekly report: ${name}`}><div class="k-in">${whose({ sign: lead ? creature(byId(lead.id) ?? { id: lead.id }, 22) : '', name: lead ? nameIn(lead) : 'Weekly report', from: lead ? 'weekly report' : '' })}<h3>${p?.name ?? name}</h3>${r ? html`<div class="k-nums">${num('Tried', r.tried, `${r.helped} helped`, r.helped ? 'ok' : '')}${use.map(([v, say, w]) => num('Used', say(v), w === 'used' ? 'this week' : w))}</div>` : ''}<div class="sf">${rich(rest.join('\n\n'))}</div>${k?.p === null ? '' : html`<div class="k-acts"><a class="btn xs" href=${href('projects', { sub: m.did.project })}>Open the project</a></div>`}</div></article>`
}

const nameIn = (who) => nameOf(byId(who.id)) || who.name || 'Someone'
/** The way of a project: its steps by name where they are few and short, else one piece for each. Only what goes on right now pulses. */
const SHORT = 16, FEW = 5
function way(p, now, on) {
  const l = p.steps.filter((s) => s.state !== 'dropped'), state = (s) => (s.state === 'done' ? 'ok' : s === now ? 'go' : '')
  if (!l.length) return ''
  return html`<div class=${on ? 'wpw' : 'wpw calm'}>${l.length <= FEW && l.every((s) => s.title.length <= SHORT) ? steps(l.map((s) => ({ name: s.title, state: state(s) }))) : segs(l.map(state), `${p.done} of ${p.of} ${unitOf(p)} done`)}</div>`
}
export function workCard(id, name) {
  const k = known.get(id)
  if (!k) void ask(id)
  if (k?.p === null) return html`<p class="ncl">“${name}” is not there any more.</p>`
  const p = k?.p
  if (!p) return html`<article class="k-up wpc" data-work=${id} aria-label=${name}><div class="k-in"><h3>${name}</h3></div></article>`
  const [word, tone, now, sub] = says(p), over = p.state === 'done' || tone === 'warn', at = stepNow(p), who = p.lead, to = href('projects', { sub: id }), asks = at?.state === 'asks' && !!at.who && p.state === 'running'
  const right = tone === 'acc' ? live(word) : chip(word, { warn: 'need', ok: 'ok' }[tone] ?? '')
  return html`<article class="k-up wpc" data-work=${id} aria-label=${`${p.name}, ${word}`}><div class="k-in">${whose({ sign: who ? creature(byId(who.id) ?? { id: who.id }, 22) : '', name: who ? nameIn(who) : 'You', from: p.startedAt ? `project, started ${when(p.startedAt)}` : 'project', right })}<h3>${p.name}</h3>${p.endless ? '' : way(p, at, tone === 'acc')}
<div class="k-ck"><p><span><b>${now}</b></span><span>${p.endless && !p.startedAt ? '' : farSays(p)}</span></p></div>${asks && sub ? voice(creature(byId(at.who.id) ?? { id: at.who.id }, 22), nameIn(at.who), sub) : sub ? html`<p class="k-tx">${sub}</p>` : ''}
<div class="k-acts">${over ? html`<a class="btn xs" href=${to} aria-label=${`Look at it: ${p.name}`}>Look at it</a><span></span>` : html`<span></span><a class="k-out" href=${to} aria-label=${`Open: ${p.name}`}>the project<span aria-hidden="true"> →</span></a>`}</div></div></article>`
}

/** Said with an answer: which time of the job the page shows, and since when. Another one is then not answered by mistake. */
export const asSeen = (j) => (j.run ? `?seen=${j.run.id}-${j.run.since}` : '')

/** One step as a piece of a drawing: done, for you, at work, or not yet. */
export const pieceOf = (s) => (s.state === 'done' ? 'ok' : ['asks', 'shown', 'stuck'].includes(s.state) || (s.state === 'ready' && !s.who) ? 'nd' : s.state === 'working' ? 'go' : '')
/** Several, by what they are. No sum: the mark in the menu counts results of one project as one thing to look at. */
const SEVERAL = [['money', () => 'what it may use is used up'], ['question', (n) => (n === 1 ? '1 question' : `${n} questions`)], ['stuck', (n) => (n === 1 ? '1 is stuck' : `${n} are stuck`)], ['yours', (n) => `${n} for you to do`], ['result', (n) => `${n} to look at`], ['plan', () => 'the plan needs your yes'], ['still', (n) => `${n} stand${n === 1 ? 's' : ''} still`]]
export function several(w) {
  const s = SEVERAL.map(([k, say]) => { const n = w.filter((x) => x.kind === k).length; return n ? say(n) : '' }).filter(Boolean).join(', ')
  return s ? s[0].toUpperCase() + s.slice(1) : `${w.length} things wait for you`
}
