// A project as a card in the conversation it began in: how far it is, what is done just now, and the way to all of it. An agent
// makes one of a big request (kind 'did' with `project`), and the card follows it until it is over.
import { href } from '../routes.js'
import { get } from './api.js'
import { changed } from './chat.js'
import { clock, date, dayKey, long, when } from './time.js'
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

/** One piece for each step: green when it is done, blue where it is now. */
export const stepBar = (p, now) => html`<span class="wcb" role="img" aria-label=${`${p.done} of ${p.of} steps done`}>${p.steps.filter((s) => s.state !== 'dropped').map((s) => html`<i class=${s.state === 'done' ? 'y' : s === now ? 'n' : ''}></i>`)}</span>`
/** The step it is at: what needs the person first, then what is worked on, then what comes next. */
export function stepNow(p) {
  const l = p.steps.filter((s) => s.state !== 'dropped'), by = (...states) => l.find((s) => states.includes(s.state))
  return by('asks', 'shown', 'stuck') ?? by('working') ?? by('ready') ?? by('waits') ?? null
}
function far(p, s) {
  if (!s) return ''
  const g = s.progress, on = g?.of ? `${g.done} of ${g.of}` : ''
  if (s.lab) return 'Waits for a result of the Lab'
  if (s.state === 'working') return g ? [on || g.text, when(g.at)].filter(Boolean).join(', ') : 'Works on it'
  return s.state === 'ready' ? (s.who ? 'Begins soon' : 'It is your turn') : ''
}
function says(p) {
  const now = stepNow(p)
  if (p.state === 'done') return ['Done', 'ok', p.gives ?? 'All of it is done', `${p.endedAt - p.startedAt > 60_000 ? `Took ${long(p.endedAt - p.startedAt)}, done` : 'Done'} ${dayKey(p.endedAt) === dayKey(Date.now()) ? `at ${clock(p.endedAt)}` : `on ${date(p.endedAt)}`}`]
  if (p.state === 'ended') return ['Ended', '', 'You ended it', when(p.endedAt)]
  if (p.state === 'paused') return ['On pause', '', now?.title ?? '', p.why === 'money' ? 'What it may use is used up' : 'Goes on when you say so']
  if (p.state !== 'running') return ['Planned', '', 'It has not begun yet', '']
  const [word, tone] = { asks: ['Asks you', 'warn'], shown: ['Ready to look at', 'warn'], stuck: ['Is stuck', 'warn'] }[now?.state] ?? ['Going on', 'acc']
  return [word, tone, now?.title ?? '', now?.state === 'shown' ? p.gives ?? '' : now?.state === 'asks' ? now.question?.text ?? '' : far(p, now)]
}

export function workCard(id, name) {
  const k = known.get(id)
  if (!k) void ask(id)
  if (k?.p === null) return html`<p class="ncl">“${name}” is not there any more.</p>`
  const p = k?.p
  if (!p) return html`<article class="wcd" data-work=${id} aria-label=${name}><h2>${name}</h2></article>`
  const [word, tone, now, sub] = says(p), over = p.state === 'done' || tone === 'warn'
  return html`<article class="wcd" data-work=${id} aria-label=${`${p.name}, ${word}`}><p class="wch"><span class=${`wcw ${tone}`}>${word}</span><span>${p.done} of ${p.of} steps</span></p><h2>${p.name}</h2>${stepBar(p, stepNow(p))}
<div class="wcn"><div><b>${now}</b>${sub ? html`<span>${sub}</span>` : ''}</div><a class=${`btn${over ? ' pri' : ''}`} href=${href('projects', { sub: id })} aria-label=${`${over ? 'Look at it' : 'Open'}: ${p.name}`}>${over ? 'Look at it' : 'Open'}</a></div></article>`
}
