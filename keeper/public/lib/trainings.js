// The drafts that agents train, in the words and marks that the side menu, the lab and the page of a draft share.
// What the house says is in house.training: { lines, limits, paused, holds, warmth, used } (GET /api/training).
import { house } from './house.js'
import { chip } from './parts.js'
import { long, myClock } from './time.js'
import { icon } from './ui.js'
import { html } from './view.js'

const named = (s) => s.normalize('NFKC').trim().toLowerCase()
/** The line of versions of a draft: by its name, and by who wrote it, as two may give the same name. */
export const lineOf = (d, lines = house.training?.lines ?? []) => { const l = lines.filter((x) => named(x.name) === named(d.name)); return l.find((x) => String(x.by) === String(d.by?.id)) ?? (d.by && l.length > 1 ? null : l[0]) ?? null }
export const newest = (l) => l.versions.at(-1)
/** It is measured right now. */
export const atWork = (l) => !!l && newest(l).state === 'runs'
export const inTurn = (l) => !l.stopped && newest(l).state === 'waits'
export const right = (l) => (l ?? []).filter((x) => x === 1).length
/** How often a version was measured: its marks are those of all rounds. */
export const roundsOf = (v) => v?.rounds ?? 1
/** Tasks of one round, and how many of them were right on average. */
export const perRound = (v) => v.own.length / roundsOf(v)
export const average = (v, l = v.own) => Math.round((right(l) / roundsOf(v)) * 10) / 10
/** Whether another round can be added: only to the newest version, once it is measured. */
export const canAgain = (l) => { const v = newest(l); return !l.stopped && v.state === 'done' && !!v.sure && !v.past && roundsOf(v) < 5 }
/** The last version that has a score of the exam that counts now. */
export const scored = (l) => l.versions.findLast((v) => v.own && !v.past) ?? null
/** How much of today's part of the plan is used, in percent of that part. */
export const usedOf = (t) => Math.min(100, Math.round((t.used / t.limits.plan) * 100))
/** When a new day begins, by the clock of whoever reads it. An older house says no time. */
export const nextDay = (t) => (t?.until ? `at ${myClock(t.until)}` : 'tomorrow')
/** The lab has used its part of the plan, and goes on then: the time by the clock of whoever reads it. */
export const goesOn = (at) => `${at - Date.now() > 72e6 ? `on ${new Date(at).toLocaleDateString('en-GB', { weekday: 'long' })} ` : ''}at ${myClock(at)}`
/** What waits for the person to choose: the newest of them, with the card in Talk that asks for it. */
export function choiceOf(l) {
  // of the pairs that the lab made, the first one comes first
  const p = l.versions.flatMap((v) => v.works ?? []).find((x) => x.state === 'asks' || x.state === 'ready') ?? l.versions.flatMap((v) => v.picks ?? []).findLast((x) => !x.chosen)
  if (!p) return null
  const w = (house.needs?.creatures ?? []).flatMap((r) => r.reasons.flatMap((x) => x.waits ?? [])).find((x) => x.which === p.id)
  return { pick: p, wait: w ?? null }
}
const WORDS = { better: ['Better', 'ok'], worse: ['Not better yet', 'need'] }
/** Against the model alone, in one chip. */
export const verdict = (v) => { const [w, k] = WORDS[v?.against?.word] ?? ['Too close to call', '']; return chip(w, k) }
/** One mark for each task: right, not right, at work, still to come. */
export function pips(marks, of, { now = false, label } = {}) {
  let at = now ? marks.findIndex((m) => m === null) : -1
  if (now && at < 0 && marks.length < of) at = marks.length
  return html`<span class="tpp" role="img" aria-label=${label ?? `${right(marks)} of ${of} right`}>${Array.from({ length: of }, (_, i) => html`<i class=${marks[i] === 1 ? 'y' : marks[i] === 0 ? 'n' : i === at ? 'on' : ''}></i>`)}</span>`
}
const lasts = (ms) => (ms < 60_000 ? '' : `, for ${long(ms)} now`)
/** What happens right now, in one line. */
export const doing = (l) => `${{ writing: l.after ? 'The first exam was too easy, so the lab writes a harder one' : 'The lab writes its exam', own: newest(l).more ? 'Takes the same tasks once more' : 'Takes the tasks that count', alone: 'The model alone takes the same tasks', practice: 'Practises with other tasks', briefs: 'The lab writes what both are to make', works: l.now?.works?.first === null ? 'One of the two is made' : 'The other one is made' }[l.now?.doing] ?? 'Begins'}${l.now ? lasts(Date.now() - l.now.since) : ''}`
/** Why nothing goes on, or that something does. */
export function standing(l, t = house.training) {
  const v = newest(l)
  if (l.stopped) return 'You stopped it'
  if (v.state === 'runs') return doing(l)
  if (v.state === 'waits') return { paused: 'Waits, as you paused all training', hot: 'Waits until the computer is cooler', plan: `Today’s part of your plan is used. It goes on ${nextDay(t)}`, asks: `Waits for your yes to ${l.trainer ?? 'its trainer'}` }[t?.holds] ?? (v.until > Date.now() ? `The Lab has used its part of your plan. It goes on ${goesOn(v.until)}` : v.why ? `Waits. ${v.why}` : 'Waits for its turn')
  return v.state === 'done' ? l.work ? v.tally?.open ? 'Made, and waits for you' : 'Made' : `Measured` : v.why ?? 'It could not be measured'
}
/** Choose in Talk: the way to the one card that asks. */
export const chooseLink = (href, l, room) => { const c = choiceOf(l); return c && room ? html`<a class="k-chip need tch" href=${href('talk', { sub: c.wait ? [room.id, c.wait.id] : room.id })}>Choose in Talk${icon('next', 14)}</a>` : '' }
/** A pair that was shown in Talk, once the lab says whose is whose: [its line, its version, the pair]; null before that. */
function told(which) { for (const l of house.training?.lines ?? []) for (const v of l.versions) for (const p of [...(v.works ?? []), ...(v.picks ?? [])]) if (p.id === which && p.chosen) return [l, v, p]; return null }
/** Of two works that were shown as A and B: what the person chose, and whose it was. '' while the lab does not say it. */
export function whose(which) {
  const [l, v, p] = told(which) ?? []
  if (!p) return ''
  const mine = `${l.name}, version ${v.n}`
  return { own: `You chose the one by ${mine}. The other was by the model alone.`, alone: `You chose the one by the model alone. The other was by ${mine}.` }[p.chosen] ?? `${p.a === 'own' ? 'A' : 'B'} was by ${mine}, the other by the model alone.`
}
/** Who made A, or B; '' while the lab does not say it. */
export function makerOf(which, letter) { const [l, , p] = told(which) ?? []; return !p ? '' : (letter === 'A') === (p.a === 'own') ? l.name : 'the model alone' }
