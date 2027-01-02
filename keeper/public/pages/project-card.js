// One project as a card: whose it is, what it is, how it stands, what an agent says about it, and what you can do. The page Work shows
// them side by side, and the page of one project (projects.js) begins with the same card, wide. Only what the home knows is drawn.
import { post } from '../lib/api.js'
import { fileUrl, roomOf } from '../lib/chat.js'
import { has } from '../lib/features.js'
import { byId } from '../lib/house.js'
import { pc, usd } from '../lib/jar.js'
import { sort } from '../lib/media.js'
import { bars, chip, live, ring, says, segs, steps, whose } from '../lib/parts.js'
import { ago, DAY, long, when } from '../lib/time.js'
import { sinceSays } from '../lib/since.js'
import { icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { rests, stepNow } from '../lib/work-card.js'
import { change, face, KINDS_OF, nameIn, short, soon } from './jobs-parts.js'
import { kindsOf } from './projects.js'
import { isTeam } from './projects-team.js'

const OVER = ['done', 'ended'], BEFORE = ['planning', 'planned'], AT_WORK = ['working', 'asks', 'shown', 'stuck']
const here = (p) => p.steps.filter((s) => s.state !== 'dropped')
/** So many letters of names fit beside each other in a card, with their signs; more are drawn as pieces. */
const names = (n) => (n < 4 ? 24 : 21), TRIES = 24

// ---- 1, whose it is
function from(p) {
  if (p.endless) return p.startedAt ? `without an end, week ${Math.floor((Date.now() - p.startedAt) / (7 * DAY)) + 1}` : 'without an end'
  if (p.state === 'done') return `done ${when(p.endedAt)}`
  if (p.state === 'ended') return `ended ${when(p.endedAt)}`
  if (p.handsOff) return `handed over ${ago(p.createdAt)}`
  if (p.alone) return `from your talk, ${when(p.createdAt)}`
  return p.time?.ready && p.state === 'running' ? `ready about ${soon(p.time.ready.about).replace('today at ', '')}` : `made ${ago(p.createdAt)}`
}
/** What is true now, never more: somebody is at work only while awake. */
function right(p, w) {
  if (w.length) return chip('Waits for you', 'need')
  if (p.state === 'done') return chip('Done', 'ok')
  if (OVER.includes(p.state)) return chip('Ended')
  if (p.state === 'paused') return chip('On pause')
  const on = new Set((p.state === 'planning' ? [p.lead] : here(p).filter((s) => s.state === 'working').map((s) => s.who)).filter((x) => byId(x?.id)?.awake).map((x) => x.id))
  return on.size ? live(`${on.size} at work`) : ''
}

// ---- 3, how it stands
/** The ticket of a team that is furthest on its way. */
const ticket = (p) => { const l = here(p).filter((s) => s.state !== 'done'); return l.find((s) => s.station === 'out') ?? l.find((s) => s.station === 'check') ?? l.find((s) => AT_WORK.includes(s.state)) ?? null }
const now = (p) => (isTeam(p) ? ticket(p) : null) ?? stepNow(p)
function way(p, s) {
  const role = (r) => p.roles.some((x) => x.role === r), at = s.station === 'out' ? 2 : s.station === 'check' ? 1 : 0
  const l = [['Build', 0], ...(role('checker') || at === 1 ? [['Check', 1]] : []), ...(role('operator') || at === 2 ? [['Send', 2]] : []), ['Live', 3]]
  return steps(l.map(([name, n]) => ({ name, state: n < at ? 'ok' : n === at ? 'go' : '' })))
}
const pieceOf = (s) => (s.state === 'done' ? 'ok' : ['asks', 'shown', 'stuck'].includes(s.state) || (s.state === 'ready' && !s.who) ? 'nd' : s.state === 'working' ? 'go' : '')
function tries(p) {
  const l = here(p).filter((s) => s.state === 'done').slice(0, TRIES).reverse(), good = l.filter((s) => s.helped === 'yes').length
  // two tries are no picture yet
  return l.length < 3 ? '' : html`<div class="pjd">${bars(l.map((s) => (s.helped === 'yes' ? { value: 10, state: 'ok' } : { value: 4, state: 'calm' })), { height: 26, label: `Of the last ${l.length} tries ${good} helped` })}<p class="sm" aria-hidden="true">${good} of the last ${l.length} tries helped</p></div>`
}
function stands(p) {
  if (p.endless) return p.startedAt ? tries(p) : ''
  const l = here(p)
  if (!l.length) return ''
  if (p.state === 'running' && isTeam(p)) { const s = ticket(p); if (s) return way(p, s) }
  const plan = BEFORE.includes(p.state), states = l.map((s) => (plan ? '' : pieceOf(s))), waits = states.filter((x) => x === 'nd').length
  if (l.length < 5 && l.reduce((n, s) => n + s.title.length, 0) <= names(l.length) && !waits) return steps(l.map((s, i) => ({ name: s.title, state: states[i] })))
  const words = plan ? `${l.length} ${l.length === 1 ? 'step' : 'steps'} in the plan` : `${p.done} of ${p.of} steps done${waits ? `, ${waits} ${waits === 1 ? 'waits' : 'wait'} for you` : ''}`
  return html`<div class="pjd">${segs(states, words)}<p class="sm" aria-hidden="true">${words}</p></div>`
}
const USED = { money: 'spent', plan: 'week', time: 'hours' }, hours = (v) => String(Math.round(v * 10) / 10)
/** Of its limits the one it comes to first: {part, words}. Null while nothing is used. */
export function useOf(p) {
  const l = Object.keys(USED).filter((k) => kindsOf(p).has(k) && p[USED[k]] > 0).map((k) => {
    const v = p[USED[k]], most = p[KINDS_OF[k]], say = k === 'money' ? (x) => usd(Math.round(x * 100) / 100 || x) : k === 'plan' ? pc : hours, end = `${k === 'plan' ? ' of your plan’s week' : k === 'time' ? ' hours awake' : ''}${p.endless && k !== 'plan' ? ' this week' : ''}`
    return { part: most ? v / most : null, words: most ? `${say(v)} of ${say(most)}${end} used` : `${say(v)}${end} used, no limit` }
  })
  return l.sort((a, b) => (b.part ?? -1) - (a.part ?? -1))[0] ?? null
}
function waitSays(p, w) {
  const x = w[0], n = nameIn({ id: x.creature, name: p.team.find((t) => t.id === x.creature)?.name ?? null }), about = x.step ? short(x.step.title, 70) : ''
  if (w.length > 1) return [`${w.length} things wait for you`, about || short(p.name, 70)]
  if (x.kind === 'plan') return [p.endless ? 'Its list needs your yes' : 'The plan needs your yes', `${p.of} ${p.endless ? 'to try' : p.of === 1 ? 'step' : 'steps'}${p.time?.minutes ? `, about ${long(p.time.minutes * 60_000)} of work` : ''}`]
  return { question: [`${n} asks you`, about], result: [about || 'A result', 'is ready to look at'], stuck: [`${n} is stuck`, about], yours: [about, 'is your turn'], money: ['What it may use is used up', 'Everybody waits'], still: [p.lead ? 'Nothing came for a day' : 'Nobody looks after it now', about] }[x.kind] ?? [short(x.text, 90), '']
}
/** What goes on now in a few words, and what is to say beside it. */
function nowSays(p, w) {
  if (p.state === 'done') return [p.gives ?? 'All of it is done', p.endedAt - p.startedAt > 60_000 ? `Took ${long(p.endedAt - p.startedAt)}` : '']
  if (p.state === 'ended') return ['You ended it', `${p.done} of ${p.of} steps were done`]
  if (w.length) return waitSays(p, w)
  if (p.state === 'planning') return [p.endless ? 'It looks what to try first' : 'The plan is being made', 'Nothing begins before your yes']
  if (p.state === 'planned') return ['It has not begun', p.of ? `${p.of} ${p.of === 1 ? 'step' : 'steps'}` : 'The steps are not written yet']
  if (p.state === 'paused') return p.endless ? [rests(p), ''] : ['On pause', 'Goes on when you say so']
  const s = now(p), g = s?.progress
  if (!s) return [rests(p), '']
  return [short(s.title, 90), s.lab ? 'Waits for the Lab' : s.aside ? 'Put aside for now' : g?.of && s.state === 'working' && !s.station ? `${g.done} of ${g.of} done, ${when(g.at)}` : s.station === 'check' ? 'Is being checked' : s.station === 'out' ? 'Is being sent out' : s.state === 'working' ? `${nameIn(s.who)} is on it` : s.state === 'ready' ? 'Begins soon' : 'Comes next']
}

// ---- 4, what an agent says about it: its own words, the newest there are
function sentence(text) {
  const t = String(text ?? '').replace(/```[\s\S]*?```/g, ' ').replace(/^\s*(#+|[-*>])\s+/gm, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*|__|`/g, '').replace(/(^|[\s(])[*_](\S[^*_]*)[*_](?=[\s.,;:!?)]|$)/g, '$1$2').replace(/\s+/g, ' ').trim()
  return short(/^.{30,}?[.!?](?=\s|$)/.exec(t)?.[0] ?? t, 170)
}
export function wordsOf(p, w) {
  const q = w.find((x) => x.kind === 'question' && x.creature)
  if (q) return { who: p.team.find((t) => t.id === q.creature) ?? { id: q.creature, name: null }, text: sentence(p.steps.find((s) => s.id === q.step?.id)?.question?.text ?? q.text) }
  const l = here(p).flatMap((s) => [s.state === 'stuck' ? { at: Infinity, who: s.who, text: s.said } : null, s.state === 'working' && !s.progress?.of ? { at: s.progress?.at, who: s.who, text: s.progress?.text } : null, s.learned || s.result ? { at: s.handedAt ?? s.since, who: s.builtBy ?? s.who, text: s.learned || s.result } : null])
  const r = p.endless?.reports.find((x) => x.text !== null), d = p.decided[0]
  const newest = [...l, r && { at: r.writtenAt, who: p.lead, text: r.text }, d && { at: d.at, who: d.by, text: d.text }].filter((x) => x?.who && x.at && x.text?.trim()).sort((a, b) => b.at - a.at)[0]
  return newest ? { who: newest.who, text: sentence(newest.text) } : null
}

// ---- its picture: the newest that somebody made for it
function picture(p) {
  const l = here(p).map((s) => ({ s, at: s.handedAt ?? s.progress?.at ?? s.since, f: [...(s.files.length ? s.files : s.progress?.files ?? [])].reverse().find((f) => sort(f) === 'pic') })).filter((x) => x.f)
  return l.sort((a, b) => b.at - a.at)[0] ?? null
}
const team = (p) => (p.team.length ? html`<span class="pjw">${p.team.slice(0, 4).map((x) => face(x, 24, { awake: true }))}</span>` : '')
const leads = (p) => (p.alone || (p.team.length === 1 && p.lead) ? `${nameIn(p.lead)} alone` : [p.lead ? `${nameIn(p.lead)} leads` : 'You are in charge', p.team.length > 4 ? `${p.team.length} in the team` : ''].filter(Boolean).join(', '))
const first = (p, w) => (w.length > 1 ? 'See them' : { plan: p.endless ? 'See the list' : 'See the plan', question: 'Answer', result: 'Look at it', stuck: 'Help', yours: 'See your step' }[w[0]?.kind] ?? (p.state === 'done' ? 'Look at it' : 'Open'))
const act = (cx, p, word, words) => () => change(cx, (b) => post(`/team-projects/${p.id}/${word}`, b), { words })
/** Pause it, or let it go on. */
export const pauses = (cx, p, cls = 'btn xs') => (p.state === 'running' ? html`<button type="button" class=${cls} aria-label=${`Pause ${p.name}`} onclick=${act(cx, p, 'pause', 'It is on pause.')}>Pause</button>` : p.state === 'paused' && p.why !== 'money' ? html`<button type="button" class=${cls} aria-label=${`Go on with ${p.name}`} onclick=${act(cx, p, 'go', 'It goes on.')}>Go on</button>` : '')
const mark = html`<span class="pjm" aria-hidden="true">${icon('jobs', 18)}</span>`

/** A project among others. `w`: what of it waits for you. */
export function projectCard(cx, p, w) {
  const pic = picture(p), use = useOf(p), [big, small] = nowSays(p, w), said = wordsOf(p, w), to = cx.href('projects', { sub: p.id }), talk = has('talk') && roomOf(p.room), sub = [small, use && !OVER.includes(p.state) ? use.words : ''].filter(Boolean).join(', ')
  return html`<li key=${`p${p.id}`} class="pjc k-up">${pic ? html`<a class="k-media pjp" href=${to} tabindex="-1" aria-hidden="true"><img src=${fileUrl(pic.f.id)} alt="" loading="lazy"><span class="k-tag">${short(pic.s.title, 34)}</span></a>` : ''}<div class="k-in">
${whose({ sign: mark, name: 'Project', from: from(p), right: right(p, w) })}<h3><a href=${to}>${p.name}</a></h3>${stands(p)}
<div class="pjx">${use?.part != null && !OVER.includes(p.state) ? ring(use.part, { size: 48, big: `${Math.min(999, Math.round(use.part * 100))}%` }) : ''}<div><b>${big}</b>${sub ? html`<span class="sm">${sub}</span>` : ''}${sinceSays(p) ? html`<span class="sm">${sinceSays(p)}</span>` : ''}</div></div>
<div class="pjt">${team(p)}<span>${leads(p)}</span></div>${said ? says(face(said.who, 22, { awake: true }), nameIn(said.who), said.text) : ''}
<div class="k-acts"><a class="btn pri xs end" href=${to} aria-label=${`${first(p, w)}: ${p.name}`}>${first(p, w)}</a>${pauses(cx, p)}<span></span>${talk ? html`<a class="k-out" href=${cx.href('talk', { sub: p.room })} aria-label=${`The chat of ${p.name}`}>its chat ${icon('next', 14)}</a>` : ''}</div></div></li>`
}

/** The same card at the head of its own page: wide, with all that can be done with it. `line`: how it stands, in a sentence. */
export function projectTop(cx, p, w, { back = '', line = '', hidden = false, more = '', acts = '' } = {}) {
  const use = useOf(p), over = OVER.includes(p.state), said = w.length || over ? null : wordsOf(p, w), drawn = stands(p), title = hidden && !BEFORE.includes(p.state) && p.gives && p.gives !== p.name ? p.gives : p.name
  return html`<header class="pjc wide k-up"><div class="k-in">${back}${whose({ sign: mark, name: 'Project', from: from(p), right: right(p, w) })}
<div>${title === p.name ? html`<h1>${p.name}</h1>` : html`<h1 class="vh">${p.name}</h1><p class="pjg">${title}</p>`}</div>${more}
${drawn || (use && !over) ? html`<div class="pjs">${drawn}${use && !over ? html`<div class="pjx">${use.part != null ? ring(use.part, { size: 48, big: `${Math.min(999, Math.round(use.part * 100))}%` }) : ''}<div><b>${use.words}</b>${use.part != null ? html`<span class="sm">${p.endless ? `a new week begins ${soon(p.endless.reportAt)}` : `at the limit ${p.alone ? 'it waits' : 'everybody waits'} for you`}</span>` : ''}</div></div>` : ''}</div>` : ''}
<div class="pjt">${team(p)}<p class="ss">${line}</p></div>${said ? says(face(said.who, 22, { awake: true }), nameIn(said.who), said.text) : ''}${acts ? html`<div class="tg">${acts}</div>` : ''}</div></header>`
}
