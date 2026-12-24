// What the home page has when a team lives here: what they do together, who got better through what, and what all of them
// need. Everything comes from the server; what it doesn't know, such as a plan for tonight, is not here.
import { get } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, house, living, nameOf } from '../lib/house.js'
import { size } from '../lib/look.js'
import { bar } from '../lib/parts.js'
import { icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { answerButtons, needsHead, rowsOf, unseenLine } from './home-needs.js'

export const isTeam = () => size() === 'team' && living().length > 1
const quiet = (p) => p.catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
const FEW = 3
// whether a result was kept is only in the training itself; once it was decided it stays so
const decided = new Map()

/** The projects of the team, and the newest result of each that practised and kept what it learned. */
export async function loadTeam(cx) {
  const [projects, trials] = await Promise.all([quiet(get('/team-projects', cx.signal)), quiet(get('/trials', cx.signal))])
  const done = (trials?.runs ?? []).filter((r) => r.kind === 'train' && r.state === 'done' && r.right != null && r.right > (r.before ?? r.right) && byId(r.creature)?.alive).sort((a, b) => b.at - a.at).slice(0, 8)
  await Promise.all(done.filter((r) => !decided.has(r.id)).map(async (r) => { const d = (await quiet(get(`/trials/${r.id}`, cx.signal)))?.run; if (d && (d.kept || d.thrown)) decided.set(r.id, d.kept ? d.lessons.filter((l) => !l.off).length : 0) }))
  const better = [], seen = new Set()
  for (const r of done) if (decided.get(r.id) && !seen.has(r.creature)) { seen.add(r.creature); better.push({ ...r, habits: decided.get(r.id) }) }
  return { projects: projects?.projects ?? null, better, known: !!trials, practising: (trials?.runs ?? []).filter((r) => r.kind === 'train' && r.state === 'running') }
}

const NEXT = { running: (s) => (s ? `Next: ${s.who?.name ?? 'You'}, ${s.title}` : 'All steps are handed out.'), planning: () => 'The plan is being written.', planned: () => 'The plan is ready for you.', paused: () => 'It is on pause.' }
function together(cx, t) {
  const open = (t.projects ?? []).filter((p) => NEXT[p.state]).sort((a, b) => Number(b.state === 'running') - Number(a.state === 'running') || b.createdAt - a.createdAt)
  if (!t.projects) return html`<p class="hno">This can’t be shown now.</p>`
  if (!open.length) return html`<p class="hno">Nothing together yet. Give the team one big thing, and they share the work.</p><a class="tx" href=${cx.href('jobs', { sub: ['new', 'team'] })}>Give them a job together</a>`
  return html`${open.slice(0, 2).map((p) => { const s = p.steps.find((x) => x.state !== 'done' && x.state !== 'dropped'); return html`<a class="hgoal" key=${p.id} href=${cx.href('projects', { sub: p.id })}><p class="sf">${p.name}</p>${p.of ? bar(p.done / p.of) : ''}<p>${NEXT[p.state](s)}</p>${p.of ? html`<p class="sm">${p.done} of ${p.of} steps done</p>` : ''}</a>` })}${open.length > 2 ? html`<a class="tx" href=${cx.href('projects')}>${open.length - 2} more</a>` : ''}`
}
function better(cx, t) {
  if (!t.known) return html`<p class="hno">This can’t be shown now.</p>`
  if (!t.better.length) return html`<p class="hno">Nobody has practised and kept a new habit yet.</p><a class="tx" href=${cx.href('train')}>Let one practise</a>`
  return html`<ul>${t.better.slice(0, FEW).map((r) => { const c = byId(r.creature); return html`<li key=${r.id}><a class="hbt" href=${cx.href('train', { sub: r.id })}>${creature(c, 34)}<span><b>${nameOf(c)}: ${r.test}</b><span class="hbl" aria-hidden="true"><i style=${`width:${(r.before / r.of) * 100}%`}></i><u style=${`width:${((r.right - r.before) / r.of) * 100}%`}></u></span><span class="sm">Through ${r.habits === 1 ? 'one new habit' : `${r.habits} new habits`}</span></span><span class="hbn"><b>${r.right} of ${r.of}</b><span>${r.right - r.before} more</span></span></a></li>` })}</ul>`
}

/** What needs you, answered where it stands. `rows`: those to show. */
export function needsList(cx, rows, { most = 4, name = true } = {}) {
  const all = rows.flatMap((r) => r.items)
  return html`<ul class="hnl">${all.slice(0, most).map((it) => html`<li key=${it.key}><p>${name ? html`<b>${it.name}</b> ` : ''}<span class=${it.tone}>${it.short}</span></p><p class="hnt">${it.text}</p><div class="tg">${answerButtons(cx, it)}</div></li>`)}</ul>${all.length > most ? html`<a class="tx" href=${cx.href('morning')}>${all.length - most} more</a>` : ''}`
}

/** The columns beside the creature. `rows`: what waits and is not already at the top of the page. */
export function teamPart(cx, rows) {
  const t = cx.data?.team, dark = unseenLine(house.needs)
  return html`<section><h2 class="lab">Working on together</h2>${t ? together(cx, t) : html`<p class="hno">Looking…</p>`}<h2 class="lab">Who got better</h2>${t ? better(cx, t) : ''}
${t?.practising.length ? html`<h2 class="lab">Practising now</h2>${t.practising.slice(0, FEW).map((r) => html`<a class="ntc info" href=${cx.href('train', { sub: r.id })}>${icon('lab', 18)}<span>${r.title}</span></a>`)}` : ''}</section>
<section class="hneed"><h2 class="lab">${needsHead(house.needs)}</h2>${rows.length ? needsList(cx, rows) : ''}${dark ? html`<p class="sm">${dark}</p>` : ''}<a class="ntc hone" href=${cx.href('birth')}>${icon('plus', 18)}<span>Wake one more</span></a></section>`
}
