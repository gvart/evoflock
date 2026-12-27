// Benchmarks: grades to count on. New tasks for each run, taken several times, and by the model alone; marked by rules.
import { get, post } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, nameOf } from '../lib/house.js'
import { empty } from '../lib/parts.js'
import { clock, date } from '../lib/time.js'
import { dialog, did, icon, pick } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { around, begin, brainOf, brainPick, brains, chips, head, here, labPage, noBrain, note } from './lab-parts.js'
import { whos } from './who-pick.js'

const RUNS = 6, RIGHT = 0.7
const AGAINST = { better: 'Better than the model alone', worse: 'Worse than the model alone', 'about the same': 'About the same as the model alone' }
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0')
/** The grade that is fair to say: what it adds to its model alone, and from where to where that may lie. */
const addsLine = (a) => (!a ? 'The model did not take it alone' : a.word === 'about the same' ? 'No clear difference to the model alone' : `${a.word === 'better' ? 'Adds' : 'Takes'} ${Math.abs(a.adds)} ${Math.abs(a.adds) === 1 ? 'point' : 'points'}, give or take ${Math.max(a.high - a.adds, a.adds - a.low)}`)
const addsMore = (a, model) => (a.word === 'about the same' ? `With ${model}, what it adds lies between ${signed(a.low)} and ${signed(a.high)} points. Zero is inside that, so nobody can tell a difference.${a.full ? ' The model alone had nearly all of it right, so there was little room to add anything.' : ''}`
  : `With ${model}, it ${a.word === 'better' ? 'adds' : 'takes away'} between ${Math.min(Math.abs(a.low), Math.abs(a.high))} and ${Math.max(Math.abs(a.low), Math.abs(a.high))} points of 100 on the same tasks.`)
/** The rows of a run: each who took it, and last the model alone. */
const rowsOf = (r) => [...r.who.map((w, i) => ({ key: `w${i}`, name: w.name ?? 'No name', creature: w.parents[0]?.creature != null ? byId(w.parents[0].creature) : null, ...(r.method === 2 ? { line: addsLine(r.grades.who[i].adds) } : w.mark ? { line: `Mark ${w.mark}` } : {}), n: i, grade: r.grades.who[i], cells: r.cells[i] })), ...(r.bare ? [{ key: 'bare', name: 'The model alone', line: 'With nobody’s thoughts', bare: true, grade: r.grades.bare, cells: r.bare }] : [])]
const when = (at) => `${date(at)}, ${clock(at)}`
/** What each time came to for one task: true, false, or null when it was not answered. */
const timesOf = (cells, i) => cells.filter(Boolean).map((c) => (c.scores[i] === null ? null : c.scores[i] >= RIGHT))
const stateOf = (l) => (!l.length || l.every((x) => x === null) ? 'open' : l.every((x) => x === true) ? 'right' : l.some((x) => x === true) ? 'sometimes' : 'wrong')
const SAYS = { open: 'still open', right: 'right every time', sometimes: 'right only sometimes', wrong: 'wrong' }

export default {
  css: true, around: around('tests'), every: 4000,
  async load(cx) {
    const had = cx.data?.full ?? new Map(), [{ runs, benches }, models] = await Promise.all([get('/trials', cx.signal), cx.data?.models ?? brains(cx.signal)])
    const mine = runs.filter((r) => r.kind === 'bench').sort((a, b) => b.at - a.at).slice(0, RUNS)
    const full = new Map(await Promise.all(mine.map(async (r) => [r.id, had.get(r.id)?.state === r.state && r.state !== 'running' ? had.get(r.id) : (await get(`/trials/${r.id}`, cx.signal)).run])))
    return { benches: benches ?? [], models, full, list: mine }
  },
  view(cx) {
    const { benches, models, full, list } = cx.data, st = cx.state, last = list[0], busy = last?.state === 'running'
    const back = { to: cx.href('tests'), name: 'Tests' }, title = 'How good, and how sure?'
    const right = html`<button type="button" class="btn pri" ?disabled=${busy || !models.length || !benches.length} onclick=${() => take(cx, benches, models)}>${busy ? 'It is running' : 'Run a benchmark'}</button>`
    if (!here().length) return labPage(cx, 'tests', [head({ back, title }), empty('Nobody lives here yet', 'As soon as somebody does, a benchmark says how good it is.', html`<a class="btn pri" href=${cx.href('birth')}>Wake the first one</a>`)])
    const line = 'A strong model has many points by itself. So the grade is what somebody adds to its model alone, on the same new tasks, taken three times and marked by rules.'
    if (!list.length) return labPage(cx, 'tests', [head({ back, title, line, right }), models.length ? '' : noBrain(), empty('No benchmark was run yet', 'A run shows how many tasks somebody gets right every time, and what it adds to the model it thinks with.')])
    const r = full.get(st.run) ?? full.get(last.id), rows = rowsOf(r), row = rows.find((x) => x.key === st.row) ?? rows[0], part = Math.min(st.part ?? 0, r.parts.length - 1)
    const choose = (x, k) => () => cx.set({ row: x.key, part: k, task: 0 })
    const cellOf = (x, k) => { const g = x.grade.parts[k]; return g ? html`<b>${g.right}</b><span class="sm"> of ${g.of}</span>` : html`<span class="sm">open</span>` }
    const content = [
      head({ back, title, line, right }),
      models.length ? '' : noBrain(),
      busy ? note(html`<b>They take the benchmark.</b> ${last.step.total ? `${last.step.done} of ${last.step.total} answers are in.` : ''} Only copies take it. The real ones notice nothing.`, html`<button type="button" class="btn" onclick=${() => did(() => post(`/trials/${last.id}/stop`), 'Stopped. What is done stays.').then(() => cx.reload())}>Stop it</button>`)
        : last.state !== 'done' ? note(html`<b>${last.state === 'failed' ? 'It could not go on' : 'It stopped'}.</b> ${last.why ?? ''} It goes on with the same tasks.`, html`<button type="button" class="btn" onclick=${(e, b) => begin(b, `/trials/${last.id}/more`, {}, 'Go on').then((x) => x && cx.reload())}>Go on</button>`, last.state === 'failed') : '',
      list.length > 1 ? chips({ label: 'Which run', items: list.map((x) => ({ value: x.id, name: `${full.get(x.id).bench.name}, ${when(x.at)}` })), on: (v) => v === r.id, onpick: (v) => cx.set({ run: v, row: null, part: 0, task: 0 }) }) : '',
      html`<div class="xb-tab" style=${`--n:${r.parts.length}`}><div class="xb-r xb-h" aria-hidden="true"><span></span>${r.parts.map((p) => html`<span>${p.name}</span>`)}<span>All</span></div>
        ${rows.map((x) => html`<div class="xb-r" key=${x.key} role="group" aria-label=${x.name}><span class="xb-w">${x.creature ? creature(x.creature, 42, { awake: false }) : html`<span class="xb-no" aria-hidden="true">${icon('M4 10h12M10 4v12', 18)}</span>`}<span><b>${x.name}</b>${x.line ? html`<span class="sm">${x.line}</span>` : ""}</span></span>
          ${r.parts.map((p, k) => html`<button type="button" class="xb-c" aria-pressed=${String(x.key === row.key && k === part)} aria-label=${`${x.name}, ${p.name}: ${x.grade.parts[k] ? `${x.grade.parts[k].right} of ${x.grade.parts[k].of} right every time` : 'still open'}`} onclick=${choose(x, k)}><span class="xb-pn">${p.name}</span><span>${cellOf(x, k)}</span></button>`)}
          <span class="xb-a">${x.grade.all ? html`<b>${x.grade.all.points}</b><span class="sm">±${x.grade.all.give}</span>` : html`<span class="sm">open</span>`}</span></div>`)}</div>`,
      html`<p class="sm xb-f">A number under a part is how many of its tasks were right every time. “All” is points of 100, and how far another run could be off. The tasks were made from the number <b>${r.seed}</b>, taken ${r.times === 1 ? 'once' : `${r.times} times`} on ${when(r.at)}, and thought with ${r.with}${r.on && !r.with.endsWith(r.on.id) ? ` (it answered as ${r.on.id})` : ''}${r.via === 'plan' ? ', asked through a plan' : ''}. With that number anybody can take the same tasks again.</p>`,
      r.method === 2 ? html`<p class="sm xb-f">Compare grades only when the benchmark and the model are the same. With another model the points are other points.</p>` : html`<p class="sm xb-f"><b>Old method.</b> This run is from before grades said what somebody adds to its model. Its points depend mostly on the model, so do not compare them with newer runs.</p>`,
    ]
    return labPage(cx, 'tests', content, one(cx, r, row, part))
  },
}

/** One part of one row: what it comes to, and task by task what was asked and what was said each time. */
function one(cx, r, row, k) {
  const g = row.grade.parts[k], all = row.grade.all, cells = row.cells[k], asks = r.asks[k] ?? [], at = Math.min(cx.state.task ?? 0, Math.max(0, asks.length - 1)), done = cells.filter(Boolean)
  const title = html`<div><p class="sm">${row.name}</p><h2 class="xb-t">${r.parts[k].name}</h2></div>`
  if (!g) return html`<section class="lqs" aria-label="The result">${title}<p>This part is still open.</p></section>`
  const states = asks.map((_, i) => stateOf(timesOf(cells, i)))
  return html`<section class="lqs" aria-label="The result" aria-live="polite">${title}
    <p class="xb-p"><b>${g.right}</b><span class="sm">of ${g.of} right every time</span></p>
    <p class="sm">${g.sometimes ? `${g.sometimes} more ${g.sometimes === 1 ? 'was' : 'were'} right only sometimes. ` : ''}${g.steady === null ? 'It was taken once, so nobody knows how steady it is.' : `${g.steady} of 100 tasks came out the same each time.`}</p>
    ${all && !row.bare ? html`<p class="sm">${r.method === 2 && row.grade.adds ? `In all parts together: ${addsMore(row.grade.adds, r.with)}` : row.grade.change ? `In all parts together: ${AGAINST[row.grade.change.word]}${r.grades.bare?.all ? `, which has ${r.grades.bare.all.points} points` : ''}.` : 'The model did not take it alone, so nobody knows what it adds to it.'}</p>` : ''}
    ${all && !row.bare ? (r.grades.between ?? []).filter((x) => x.a === row.n || x.b === row.n).map((x) => { const other = r.who[x.a === row.n ? x.b : x.a], c = x.change, up = (c.word === 'better') === (x.b === row.n); return html`<p class="sm">Against ${other.name ?? 'the other one'}: ${c.word === 'about the same' ? 'no clear difference.' : `${up ? 'better' : 'worse'} by ${Math.abs(c.by)}, give or take ${c.give}.`}</p>` }) : ''}
    <div class="llm xb-l" role="group" aria-label="The tasks">${states.map((s, i) => html`<button type="button" class=${s === 'right' ? 'y' : s === 'wrong' ? 'n' : s === 'sometimes' ? 'h' : ''} aria-pressed=${String(i === at)} aria-label=${`Task ${i + 1}, ${SAYS[s]}`} onclick=${() => cx.set({ task: i })}><i>${s === 'right' ? icon('check', 16, 2.6) : s === 'wrong' ? icon('close', 16, 2.6) : s === 'sometimes' ? '½' : ''}</i></button>`)}</div>
    <h3>It was asked</h3><p class="xb-q">${asks[at] ?? ''}</p>
    ${done.map((c, t) => { const s = c.scores[at], ok = s !== null && s >= RIGHT; return html`<h3>Time ${t + 1}: ${s === null ? 'no answer' : ok ? 'right' : 'wrong'}</h3>${c.said[at] ? html`<p class="xb-q">${r.bench.id === 'work-1' ? c.said[at] : `“${c.said[at]}”`}</p>` : html`<p class="sm">Its answer is not kept.</p>`}${c.why?.[at] ? html`<p class="sm">${c.why[at]}</p>` : ''}` })}</section>`
}

/** Who takes which benchmark, and how often. */
async function take(cx, benches, models) {
  const all = here(), st = { who: new Set(all.slice(0, 4).map((c) => c.id)), bench: benches[0].id, times: 3 }
  const run = await dialog({ label: 'Run a benchmark', wide: true, view: (close, redraw) => {
    const b = benches.find((x) => x.id === st.bench), n = st.who.size, answers = (n + 1) * b.tasks * st.times
    return html`<h2 class="dlh">Run a benchmark</h2><p class="dlt">Only copies take it. The real ones notice nothing.</p>
      <h3 class="lab xb-s">Who</h3>${whos({ at: st, low: true, label: 'Who', items: all.map((c) => ({ value: c.id, name: nameOf(c), pic: (w) => creature(c, w, { awake: false }) })), on: (v) => st.who.has(v), onpick: (v) => { if (st.who.has(v)) st.who.delete(v); else st.who.add(v) }, redraw })}
      <h3 class="lab xb-s">Which benchmark</h3>${chips({ label: 'Which benchmark', items: benches.map((x) => ({ value: x.id, name: x.before ? `${x.name} (the one before)` : x.name })), on: (v) => v === st.bench, onpick: (v) => { st.bench = v; redraw() } })}<p class="sm xb-v">${b.about}${b.before ? ' A harder one took its place: take this one only to take an old grade again.' : ''}${b.work ? ' That takes minutes for each, and costs far more than a question.' : ''}</p>
      <div class="xb-s lbr"><span class="lab" aria-hidden="true">How often each task is taken</span>${pick({ value: String(st.times), label: 'How often each task is taken', options: [{ value: '1', label: 'Once: a first look' }, { value: '3', label: 'Three times' }, { value: '5', label: 'Five times: the surest' }], onchange: (v) => { st.times = Number(v); redraw() } })}</div>
      <div class="xb-s">${brainPick(models, redraw)}</div>
      <p class="sm xb-s" role="status">${!n ? 'Choose at least one.' : n > 20 ? 'At most 20 at once.' : `${answers} ${b.work ? 'pieces of work' : 'answers'} in all, with those of the model alone.${st.times === 1 ? ' Taken once, it does not say how steady somebody is.' : ''}`}</p>
      <div class="dlb"><button type="button" class="btn" onclick=${() => close()}>Not now</button><button type="button" class="btn pri" ?disabled=${!n || n > 20} onclick=${async (e, btn) => { const r = await begin(btn, '/trials', { kind: 'bench', bench: st.bench, model: brainOf(models), who: [...st.who].map((creature) => ({ creature })), times: st.times }, 'Start it'); if (r) close(r) }}>Start it</button></div>`
  } })
  if (run) { cx.state.run = null; void cx.reload() }
}
