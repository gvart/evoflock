// Now, the first page of the lab: what is trained, chosen, measured, bred and tried right now, each as a card that shows how it
// stands (lab-cards.js). Of what is over, the newest of each kind stays, so that one sees what came of it.
import { get } from '../lib/api.js'
import { house, takeDrafts, takeTraining } from '../lib/house.js'
import { has } from '../lib/features.js'
import { empty } from '../lib/parts.js'
import { atWork, choiceOf, inTurn, lineOf, newest } from '../lib/trainings.js'
import { drafted } from '../lib/creature.js'
import { html } from '../lib/view.js'
import { benchCard, breedCard, choiceCard, experimentCard, practiceCard, testCard, trainingCard } from './lab-cards.js'
import { around, labPage } from './lab-parts.js'

const missing = (err) => { if (err.status === 404) return null; throw err }
/** So many cards of one kind; what is more is a line. */
const MOST = 3
const count = (n, one, more) => (n ? `${n === 1 ? 'one' : n} ${n === 1 ? one : more}` : '')
const over = (r) => ['done', 'stopped', 'failed'].includes(r.state)
/** The one that goes on, else the newest. */
const first = (l, on) => [...l].sort((a, b) => on(b) - on(a) || (b.at ?? b.madeAt) - (a.at ?? a.madeAt))[0] ?? null

export default {
  css: true, around: around('lab-now'), every: 3000,
  async load(cx) {
    const k = cx.state.drafts, old = !k || Date.now() - k.at > 20_000 || cx.again, full = cx.state.full ??= new Map()
    const [r, t, trials, tries] = await Promise.all([old ? get('/drafts', cx.signal).catch(missing) : k.r, get('/training', cx.signal).catch(missing), get('/trials', cx.signal).catch(missing), get('/experiments', cx.signal).catch(missing)])
    if (old) { cx.state.drafts = { at: Date.now(), r }; takeDrafts(r) }
    takeTraining(t)
    // what is over doesn't change, so all there is to it is asked for once
    const whole = async (path, x, key) => { if (!x) return null; const was = full.get(path); if (was && was.state === x.state && over(x)) return was; const v = await get(path, cx.signal).then(key, missing); if (v) full.set(path, v); return v }
    const runs = trials?.runs ?? [], on = (x) => (x.state === 'running' ? 1 : 0), bench = has('lab') ? first(runs.filter((x) => x.kind === 'bench'), on) : null, tested = has('lab') ? first(runs.filter((x) => x.kind === 'test'), on) : null, breed = has('breed') ? first(runs.filter((x) => x.kind === 'breed'), on) : null, exp = has('lab') ? first((tries?.runs ?? []).filter((x) => !x.check), (x) => (over(x) ? 0 : 1)) : null
    const [b, q, g, e] = await Promise.all([whole(`/trials/${bench?.id}`, bench, (v) => v.run), whole(`/trials/${tested?.id}`, tested, (v) => v.run), whole(`/trials/${breed?.id}`, breed, (v) => v.run), whole(`/experiments/${exp?.id}`, exp, (v) => v)])
    return { drafts: r?.drafts ?? [], t, runs, bench: b, tested: q, breed: g, exp: e }
  },
  view(cx) {
    const { drafts, t, runs, bench, tested, breed, exp } = cx.data, lines = t?.lines ?? [], of = (l) => drafts.find((d) => lineOf(d, lines) === l) ?? null
    const now = lines.filter(atWork), next = lines.filter(inTurn).sort((a, b) => newest(a).at - newest(b).at), asks = lines.map((l) => [l, choiceOf(l) ? choiceCard(cx, l) : '']).filter(([, c]) => c), practice = has('lab') ? runs.filter((r) => r.kind === 'train' && !r.apart && (r.state === 'running' || r.waits)).sort((a, b) => !!b.waits - !!a.waits || b.at - a.at) : []
    const trains = now.length + practice.filter((r) => !r.waits).length, waits = asks.length + practice.filter((r) => r.waits).length
    const goes = [count(trains, 'training runs', 'trainings run'), tested?.state === 'running' ? 'tests are taken' : '', bench?.state === 'running' ? 'a benchmark runs' : '', breed?.state === 'running' ? 'one goal is bred for' : '', exp && !over(exp) ? exp.state === 'waiting' ? 'an experiment waits' : 'an experiment runs' : '', count(waits, 'choice waits for you', 'choices wait for you')].filter(Boolean).join(', ')
    const line = goes ? `${goes[0].toUpperCase()}${goes.slice(1)}` : 'Nothing runs right now'
    const more = [practice.length > MOST ? [cx.href('train'), `${practice.length - MOST} more at practice`] : null, asks.length > MOST ? [cx.href('untried'), `${asks.length - MOST} more to choose`] : null].filter(Boolean)
    const waiting = next.length || more.length ? html`<section class="k-up" key="next"><div class="k-in"><ul class="ln-l" aria-label="Next">${next.slice(0, 6).map((l) => { const d = of(l), inside = html`${drafted(l.name, 22)}<b>${l.name}</b><span>version ${newest(l).n} waits its turn</span>`; return html`<li key=${l.id}><a href=${d ? cx.href('draft', { sub: [d.id, 'training'] }) : cx.href('untried')}>${inside}</a></li>` })}${more.map(([to, words]) => html`<li><a href=${to}><b>${words}</b></a></li>`)}</ul></div></section>` : ''
    const columns = [
      [...now.map((l) => trainingCard(cx, l, of(l), t)), ...practice.slice(0, MOST).map((r) => practiceCard(cx, r)), waiting],
      [...asks.slice(0, MOST).map(([, c]) => c), tested ? testCard(cx, tested) : '', bench ? benchCard(cx, bench) : ''],
      [breed ? breedCard(cx, breed) : '', exp ? experimentCard(cx, exp) : ''],
    ].map((l) => l.filter(Boolean)).filter((l) => l.length)
    return labPage(cx, 'lab-now', columns.length ? html`<h2 class="vh">What goes on</h2><div class="ln-g">${columns.map((l) => html`<div class="ln-c">${l}</div>`)}</div>` : empty('Nothing was tried here yet', 'Trainings, blind choices, tests, benchmarks, breeding and experiments stand here while they go on, with how each is doing.', html`<a class="btn pri" href=${cx.href(drafts.length || !house.creatures.length ? 'untried' : 'train')}>${drafts.length ? 'Train a draft' : 'Train one who lives here'}</a>`), null, { line })
  },
}
