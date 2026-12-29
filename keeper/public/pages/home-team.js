// What the home page has when a team lives here: what they do together, who got better through what, and what all of them
// need.
import { get } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, house, living, nameOf } from '../lib/house.js'
import { size } from '../lib/look.js'
import { bar } from '../lib/parts.js'
import { clock, DAY, date, minuteOf } from '../lib/time.js'
import { icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { farSays, rests } from '../lib/work-card.js'
import { answerButtons, needsHead, rowsOf, unseenLine } from './home-needs.js'

export const isTeam = () => size() === 'team' && living().length > 1
const quiet = (p) => p.catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
const FEW = 3
// how many habits a training left; it is only in the training itself, and stays so once they were kept
const habitsOf = new Map()

/** The projects of the team, whoever does something better than before, and what they practise now and later. */
export async function loadTeam(cx) {
  const [projects, trials, progress] = await Promise.all(['/team-projects', '/trials', '/trials/progress'].map((p) => quiet(get(p, cx.signal))))
  const runs = (trials?.runs ?? []).filter((r) => r.kind === 'train'), gain = (t) => t.now.right / t.now.of - t.before.right / t.before.of
  // the best of each, and only what the server calls better: one task more can be luck
  const better = (progress?.progress ?? []).flatMap((p) => { const [t] = p.tests.filter((x) => x.before && x.change?.word === 'better').sort((a, b) => gain(b) - gain(a)); return t && byId(p.creature)?.alive ? [{ ...t, creature: p.creature }] : [] }).sort((a, b) => b.now.at - a.now.at).slice(0, FEW)
  await Promise.all(better.map(async (b) => {
    const run = runs.find((r) => r.kept && r.creature === b.creature && r.test === b.name && r.at >= b.before.at)
    if (!run) return
    if (!habitsOf.has(run.id)) { const d = (await quiet(get(`/trials/${run.id}`, cx.signal)))?.run; if (d) habitsOf.set(run.id, d.lessons.filter((l) => !l.off).length) }
    b.run = run.id; b.habits = habitsOf.get(run.id)
  }))
  return { projects: projects?.projects ?? null, better: progress ? better : null, practising: runs.filter((r) => r.state === 'running'), planned: runs.filter((r) => r.state === 'planned').sort((a, b) => a.when - b.when) }
}

const NEXT = { running: (s) => (s ? `Next: ${s.who?.name ?? 'You'}, ${s.title}` : 'All steps are handed out.'), planning: () => 'The plan is being written.', planned: () => 'The plan is ready for you.', paused: () => 'It is on pause.' }
function together(cx, t) {
  const open = (t.projects ?? []).filter((p) => NEXT[p.state]).sort((a, b) => Number(b.state === 'running') - Number(a.state === 'running') || b.createdAt - a.createdAt)
  if (!t.projects) return html`<p class="hno">This can’t be shown now.</p>`
  if (!open.length) return html`<p class="hno">Nothing together yet. Give the team one big thing, and they share the work.</p><a class="tx" href=${cx.href('jobs', { sub: ['new', 'team'] })}>Give them a job together</a>`
  return html`${open.slice(0, 2).map((p) => { const s = p.steps.find((x) => x.state !== 'done' && x.state !== 'dropped'), e = p.endless; return html`<a class="hgoal" key=${p.id} href=${cx.href('projects', { sub: p.id })}><p class="sf">${p.name}</p>${p.of && !e ? bar(p.done / p.of) : ''}<p>${e && !s && p.state === 'running' ? `${rests(p)}.` : NEXT[p.state](s)}</p>${e && p.startedAt ? html`<p class="sm">${farSays(p)}</p>` : p.of && !e ? html`<p class="sm">${p.done} of ${p.of} steps done</p>` : ''}</a>` })}${open.length > 2 ? html`<a class="tx" href=${cx.href('projects')}>${open.length - 2} more</a>` : ''}`
}
function better(cx, t) {
  if (!t.better) return html`<p class="hno">This can’t be shown now.</p>`
  if (!t.better.length) return html`<p class="hno">Nobody is clearly better at something yet. Let one practise, and its score before and after shows here.</p><a class="tx" href=${cx.href('train')}>Let one practise</a>`
  return html`<ul>${t.better.map((b) => { const c = byId(b.creature), was = (b.before.right / b.before.of) * 100, is = (b.now.right / b.now.of) * 100, same = b.now.of === b.before.of; return html`<li key=${b.creature}><a class="hbt" href=${b.run ? cx.href('train', { sub: b.run }) : cx.href('train')}>${creature(c, 34)}<span><b>${nameOf(c)}: ${b.name}</b><span class="hbl" aria-hidden="true"><i style=${`width:${was}%`}></i><u style=${`width:${is - was}%`}></u></span><span class="sm">${b.habits ? `Through ${b.habits === 1 ? 'one new habit' : `${b.habits} new habits`}, since` : 'Since'} ${date(b.before.at)}</span></span><span class="hbn"><b>${b.now.right} of ${b.now.of}</b><span>${same ? `${b.now.right - b.before.right} more` : `${b.before.right} of ${b.before.of} before`}</span></span></a></li>` })}</ul>`
}
/** Whether that is in the coming night, when whoever reads this is asleep. */
const tonight = (ms, now = Date.now()) => { const m = minuteOf(ms); return ms - now < DAY && (m >= 21 * 60 || m < 7 * 60) }
function planned(cx, t) {
  const row = (r) => { const c = byId(r.creature); return html`<li key=${r.id}><a class="hpl" href=${cx.href('train', { sub: r.id })}>${creature(c, 34)}<span><b>${nameOf(c)} practises: ${r.test}</b><span class="sm">${tonight(r.when) ? '' : `${date(r.when)}, `}${clock(r.when)}${r.why ? `. It waits: ${r.why}` : ''}</span></span></a></li>` }
  const list = t.planned.filter((r) => byId(r.creature)?.alive), night = list.filter((r) => tonight(r.when)), later = list.filter((r) => !tonight(r.when))
  return html`${night.length ? html`<h2 class="lab">Tonight, while you sleep</h2><ul>${night.slice(0, FEW).map(row)}</ul>` : ''}${later.length ? html`<h2 class="lab">Practice to come</h2><ul>${later.slice(0, FEW).map(row)}</ul>` : ''}${night.length > FEW || later.length > FEW ? html`<a class="tx" href=${cx.href('train')}>All that is planned</a>` : ''}`
}

/** What needs you, answered where it stands. `rows`: those to show. */
export function needsList(cx, rows, { most = 4, name = true } = {}) {
  const all = rows.flatMap((r) => r.items)
  return html`<ul class="hnl">${all.slice(0, most).map((it) => html`<li key=${it.key}><p>${name ? html`<b>${it.name}</b> ` : ''}<span class=${it.tone}>${it.short}</span></p><p class="hnt">${it.text}</p><div class="tg">${answerButtons(cx, it)}</div></li>`)}</ul>${all.length > most ? html`<a class="tx" href=${cx.href('needs')}>${all.length - most} more</a>` : ''}`
}

/** The columns beside the creature. `rows`: what waits and is not already at the top of the page. */
export function teamPart(cx, rows) {
  const t = cx.data?.team, dark = unseenLine(house.needs)
  return html`<section><h2 class="lab">Working on together</h2>${t ? together(cx, t) : html`<p class="hno">Looking…</p>`}<h2 class="lab">Who got better</h2>${t ? better(cx, t) : ''}
${t?.practising.length ? html`<h2 class="lab">Practising now</h2>${t.practising.slice(0, FEW).map((r) => html`<a class="ntc info" href=${cx.href('train', { sub: r.id })}>${icon('lab', 18)}<span>${r.title}</span></a>`)}` : ''}${t ? planned(cx, t) : ''}</section>
<section class="hneed"><h2 class="lab">${needsHead(house.needs)}</h2>${rows.length ? needsList(cx, rows) : ''}${dark ? html`<p class="sm">${dark}</p>` : ''}<a class="ntc hone" href=${cx.href('birth')}>${icon('plus', 18)}<span>Wake one more</span></a></section>`
}
