// What Home and an agent's Now read about a team: its projects, who got better, what is practised; and the list of what
// needs you.
import { get } from '../lib/api.js'
import { byId, living } from '../lib/house.js'
import { size } from '../lib/look.js'
import { html } from '../lib/view.js'
import { answerButtons } from './home-needs.js'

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

/** What needs you, answered where it stands. `rows`: those to show. */
export function needsList(cx, rows, { most = 4, name = true } = {}) {
  const all = rows.flatMap((r) => r.items)
  return html`<ul class="hnl">${all.slice(0, most).map((it) => html`<li key=${it.key}><p>${name ? html`<b>${it.name}</b> ` : ''}<span class=${it.tone}>${it.short}</span></p><p class="hnt">${it.text}</p><div class="tg">${answerButtons(cx, it)}</div></li>`)}</ul>${all.length > most ? html`<a class="tx" href=${cx.href('needs')}>${all.length - most} more</a>` : ''}`
}
