// Benchmarks: grades to count on. New tasks for each run, taken several times, and by the model alone; marked by rules.
import { del, get, post } from '../lib/api.js'
import { addsLine } from '../lib/adds.js'
import { creature } from '../lib/creature.js'
import { byId, nameOf } from '../lib/house.js'
import { chip, empty, seg } from '../lib/parts.js'
import { clock, date } from '../lib/time.js'
import { dialog, did, icon, pick } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { around, begin, brainOf, brainPick, brains, chips, head, here, labPage, noBrain, note } from './lab-parts.js'
import { whos } from './who-pick.js'

const RUNS = 6, RIGHT = 0.7
const AGAINST = { better: 'Better than the model alone', worse: 'Worse than the model alone', 'about the same': 'About the same as the model alone' }
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0')
const addsMore = (a, model) => (a.word === 'about the same' ? `With ${model}, what it adds lies between ${signed(a.low)} and ${signed(a.high)} points. Zero is inside that, so nobody can tell a difference.${a.full ? ' The model alone had nearly all of it right, so there was little room to add anything.' : ''}`
  : `With ${model}, it ${a.word === 'better' ? 'adds' : 'takes away'} between ${Math.min(Math.abs(a.low), Math.abs(a.high))} and ${Math.max(Math.abs(a.low), Math.abs(a.high))} points of 100 on the same tasks.`)
/** By what grades are kept apart: the model that answered. Two of them never stand in one list. */
const modelOf = (r) => r.on?.id ?? r.with
const VIA = { plan: 'asked with your plan', key: 'asked with a key', local: 'asked on this computer' }
/** From where to where the line of points goes: wide enough for every range, in steps of twenty, and never without its zero. */
function scaleOf(l) {
  const lo = Math.min(-20, ...l.map((a) => Math.floor(a.low / 20) * 20)), hi = Math.max(60, ...l.map((a) => Math.ceil(a.high / 20) * 20))
  return { lo, hi, at: (v) => `${Math.round(((v - lo) / (hi - lo)) * 1000) / 10}%`, ticks: Array.from({ length: (hi - lo) / 20 + 1 }, (_, i) => lo + i * 20) }
}
/** What each adds to the model alone, drawn: a range on one line of points, with the model alone at zero. Who adds most stands first. */
function chart(r) {
  const l = r.who.map((w, i) => ({ w, g: r.grades.who[i], c: w.parents[0]?.creature != null ? byId(w.parents[0].creature) : null })).filter((x) => x.g.adds).sort((a, b) => b.g.adds.adds - a.g.adds.adds)
  if (!l.length) return ''
  const sc = scaleOf(l.map((x) => x.g.adds)), alone = r.grades.bare?.all, span = (a) => `left:${sc.at(a.low)};width:calc(${sc.at(a.high)} - ${sc.at(a.low)})`
  const words = (r.grades.between ?? []).map((x) => { const a = r.who[x.a].name ?? 'No name', b = r.who[x.b].name ?? 'No name', c = x.change; return c.word === 'about the same' ? html`<p>${a} against ${b}: <b>no clear difference.</b> Their results are too close to name a winner.</p>` : html`<p>${c.word === 'better' ? b : a} is better than ${c.word === 'better' ? a : b}, by ${Math.abs(c.by)} points, give or take ${c.give}.</p>` })
  return html`<section class="xb-g" aria-label="What each adds">
    <h2>With ${modelOf(r)}${alone ? html`<span class="sm">, the model alone has ${alone.points} points</span>` : ''}</h2>
    <div class="xb-gx" aria-hidden="true"><span>0 is the model alone</span><span class="xb-gl">${sc.ticks.map((t) => html`<i class=${t === 0 ? 'z' : ''} style=${`left:${sc.at(t)}`}>${signed(t)}</i>`)}</span><span>Points</span></div>
    <ul>${l.map(({ w, g, c }) => html`<li key=${w.key}><span class="xb-w">${c ? creature(c, 42, { awake: false }) : html`<span class="xb-no" aria-hidden="true">${icon('M4 10h12M10 4v12', 18)}</span>`}<span><b>${w.name ?? 'No name'}</b><span class=${`xb-v2 ${g.adds.word === 'about the same' ? '' : 'on'}`}>${g.adds.word === 'about the same' ? 'No clear difference' : `${g.adds.word === 'better' ? 'Adds' : 'Takes'} ${Math.abs(g.adds.adds)} ${Math.abs(g.adds.adds) === 1 ? 'point' : 'points'}`}</span><span class="sm">${g.adds.word === 'about the same' ? `between ${signed(g.adds.low)} and ${signed(g.adds.high)}` : `give or take ${Math.max(g.adds.high - g.adds.adds, g.adds.adds - g.adds.low)}`}</span></span></span>
      <span class=${`xb-gb ${g.adds.word === 'about the same' ? '' : 'on'}`} aria-hidden="true"><i class="z" style=${`left:${sc.at(0)}`}></i><i class="r" style=${span(g.adds)}></i><i class="d" style=${`left:${sc.at(g.adds.adds)}`}></i></span>
      <span class="xb-gp">${g.all ? html`<b>${g.all.points}</b><span class="sm"> points</span>` : ''}</span></li>`)}</ul>
    ${l.some((x) => x.g.adds.full) ? html`<p class="xb-gn">The model alone had nearly everything right, so there was little room to add anything.</p>` : ''}
    ${words.length && words.length <= 3 ? html`<div class="xb-gn">${words}</div>` : ''}</section>`
}
/** The same benchmark with other models, each as a list of its own: what somebody adds to one model says nothing of another. */
const others = (r, runs, pick) => { const l = [...new Map(runs.filter((x) => x.method === 2 && x.bench.id === r.bench.id && modelOf(x) !== modelOf(r) && x.grades.who.some((g) => g.adds)).map((x) => [modelOf(x), x]).reverse()).values()]
  return l.length ? html`<section class="xb-o" aria-label="With other models"><h2>The same benchmark with other models</h2><p class="sm">Each model is a list of its own. They are never put into one order.</p>${l.map((x) => html`<div class="xb-ob" key=${x.id}><h3>${modelOf(x)}${x.grades.bare?.all ? html`<span class="sm">, alone it has ${x.grades.bare.all.points} points</span>` : ''}</h3>
    <ul>${x.who.map((w, i) => (x.grades.who[i].adds ? html`<li><b>${w.name ?? 'No name'}</b><span>${addsLine(x.grades.who[i].adds)}</span></li>` : ''))}</ul><button type="button" class="btn" onclick=${() => pick(x.id)}>Look at it</button></div>`)}</section>` : '' }
/** Runs of before the grade said what somebody adds: kept, and kept apart. */
const olds = (runs, r, pick) => { const l = runs.filter((x) => x.method !== 2 && x.id !== r.id && x.grades.who.some((g) => g.all))
  return l.length ? html`<section class="xb-o old" aria-label="Old method"><h2>Old method</h2><p class="sm">Grades from before the app said what somebody adds. Their points depend mostly on the model, so they are kept and not compared.</p>
    <ul>${l.map((x) => html`<li key=${x.id}><span>${x.who.map((w) => w.name ?? 'No name').join(', ')}, ${x.bench.name}, ${date(x.at)}</span><button type="button" class="btn" onclick=${() => pick(x.id)}>Look at it</button></li>`)}</ul></section>` : '' }
/** The rows of a run: each who took it, and last the model alone. */
const rowsOf = (r) => [...r.who.map((w, i) => ({ key: `w${i}`, name: w.name ?? 'No name', creature: w.parents[0]?.creature != null ? byId(w.parents[0].creature) : null, ...(w.mark ? { line: `Mark ${w.mark}` } : {}), n: i, grade: r.grades.who[i], cells: r.cells[i] })), ...(r.bare ? [{ key: 'bare', name: 'The model alone', line: 'With nobody’s thoughts', bare: true, grade: r.grades.bare, cells: r.bare }] : [])]
const when = (at) => `${date(at)}, ${clock(at)}`

// ---- confirmed by others: an agent from evoflock.com takes the tasks its maker took, here, and the site hears what came of it
const range = (a) => `${signed(a.adds)}, between ${signed(a.low)} and ${signed(a.high)}`
/** What the makers of brought agents measured, in a way that can be taken again: one line for each agent, benchmark and model. */
const theirsOf = (brought) => brought.flatMap((g) => (g.from ? (g.benchmarks ?? []).filter((b) => b.method === 2 && b.on && b.adds !== undefined && b.times >= 3).map((b) => ({ g, b })) : []))
/** The brought agent and its maker's result that this run took again; nothing when it is no such run. */
const repeatOf = (r, brought) => theirsOf(brought).find(({ g, b }) => r.who.some((w) => w.key === `g ${g.id}`) && b.id === r.bench.id && b.seed === r.seed) ?? null
const checks = (cx, brought, models, busy) => { const l = theirsOf(brought)
  return l.length ? html`<section class="xb-o" aria-label="Check what others measured"><h2>Check what others measured</h2><p class="sm">An agent from evoflock.com comes with what its maker measured. Take the same tasks with it here, and the site counts you as one who got about the same, or as one who got something else.</p>
    <ul>${l.map(({ g, b }) => html`<li key=${`${g.id} ${b.id} ${b.on.id}`}><span><b>${g.name}</b> by @${g.from.maker}: ${b.name} with ${b.on.id}, its maker measured ${range(b)}</span><button type="button" class="btn" ?disabled=${busy || !models.length} onclick=${() => again(cx, g, b, models)}>Take it again</button></li>`)}</ul></section>` : '' }
/** What a run that took a maker's tasks again came to, and the way to tell the site. */
function repeated(cx, r, brought, sent) {
  const x = repeatOf(r, brought), i = x ? r.who.findIndex((w) => w.key === `g ${x.g.id}`) : -1, mine = x && r.grades.who[i]?.adds, said = sent[r.id]
  if (!x || r.state !== 'done') return ''
  const who = `${x.g.name} by @${x.g.from.maker}`, others = (s) => `${s.confirmed} ${s.confirmed === 1 ? 'other confirms' : 'others confirm'} it${s.differed ? `, ${s.differed} got something else` : ''}.`
  if (said) return note(html`<b>${said.fits ? 'That fits what its maker measured.' : 'That does not fit what its maker measured.'}</b> You got ${mine ? range(mine) : 'another result'} with ${who}; its maker ${range(x.b)}. evoflock.com has it: ${others(said)}`)
  if (!mine || r.times < 3 || modelOf(r).trim().toLowerCase() !== x.b.on.id.trim().toLowerCase()) return note(html`<b>This run confirms nothing.</b> Only the same tasks with the same model (${x.b.on.id}), each three times and with the model alone, can be compared with what the maker of ${who} measured.`)
  return note(html`<b>You got ${range(mine)} with ${who}.</b> Its maker measured ${range(x.b)}. Tell evoflock.com, and it counts you with the others who took it again. Only these numbers are sent.`, html`<button type="button" class="btn pri" onclick=${() => did(() => post('/evoflock/confirm', { run: r.id, genome: x.g.id }), (v) => (v.fits ? 'Sent. It fits what its maker measured.' : 'Sent. It does not fit what its maker measured.')).then(() => cx.reload())}>Send it to evoflock.com</button>`)
}
/** The same tasks, as often, with the model alone: what it takes is said before it starts. */
async function again(cx, g, b, models) {
  const run = await dialog({ label: 'Take it again', wide: true, view: (close, redraw) => html`<h2 class="dlh">Take the same tasks with ${g.name}</h2>
    <p class="dlt">Your computer asks the tasks that @${g.from.maker} took, ${b.times} times each, with ${g.name} and with the model alone. Its maker measured ${range(b)} with ${b.on.id}.</p>
    <div class="xb-s">${brainPick(models, redraw, 'Which model answers')}</div>
    <p class="sm xb-s" role="status">Only a run with ${b.on.id} can confirm it: with another model the points are other points. Your model is asked by you and paid by you; what it costs is said before it starts. Nothing is sent to evoflock.com until you say so.</p>
    <div class="dlb"><button type="button" class="btn" onclick=${() => close()}>Not now</button><button type="button" class="btn pri" onclick=${async (e, btn) => { const r = await begin(btn, '/trials', { kind: 'bench', bench: b.id, model: brainOf(models), who: [{ genome: g.id }], seed: b.seed, times: b.times }, 'Start it'); if (r) close(r) }}>Take it again</button></div>` })
  if (run) { cx.state.run = null; void cx.reload() }
}
/** What each time came to for one task: true, false, or null when it was not answered. */
const timesOf = (cells, i) => cells.filter(Boolean).map((c) => (c.scores[i] === null ? null : c.scores[i] >= RIGHT))
const stateOf = (l) => (!l.length || l.every((x) => x === null) ? 'open' : l.every((x) => x === true) ? 'right' : l.some((x) => x === true) ? 'sometimes' : 'wrong')
const SAYS = { open: 'still open', right: 'right every time', sometimes: 'right only sometimes', wrong: 'wrong' }

export default {
  css: true, around: around('benchmarks'), every: 4000,
  async load(cx) {
    const had = cx.data?.full ?? new Map(), [{ runs, benches }, models, brought, sent] = await Promise.all([get('/trials', cx.signal), cx.data?.models ?? brains(cx.signal), get('/genomes', cx.signal).then((v) => v.genomes ?? [], () => []), get('/evoflock/confirms', cx.signal).then((v) => v.sent ?? {}, () => ({}))])
    const mine = runs.filter((r) => r.kind === 'bench').sort((a, b) => b.at - a.at).slice(0, RUNS)
    const full = new Map(await Promise.all(mine.map(async (r) => [r.id, had.get(r.id)?.state === r.state && r.state !== 'running' ? had.get(r.id) : (await get(`/trials/${r.id}`, cx.signal)).run])))
    return { benches: benches ?? [], models, full, list: mine, brought, sent }
  },
  view(cx) {
    const { benches, models, full, list, brought, sent } = cx.data, st = cx.state, last = list[0], busy = last?.state === 'running'
    const title = 'What does each agent add?'
    const right = html`<button type="button" class="btn pri" ?disabled=${busy || !models.length || !benches.length} onclick=${() => take(cx, benches, models)}>${busy ? 'It is running' : 'Run a benchmark'}</button>`
    if (!here().length) return labPage(cx, 'benchmarks', [head({ title }), empty('Nobody lives here yet', 'As soon as somebody does, a benchmark says how good it is.', html`<a class="btn pri" href=${cx.href('birth')}>Wake the first one</a>`)])
    const line = 'A strong model has many points by itself. So the grade is what somebody adds to its model alone, on the same new tasks, taken three times and marked by rules.'
    if (!list.length) return labPage(cx, 'benchmarks', [head({ title, line, right }), models.length ? '' : noBrain(), empty('No benchmark was run yet', 'A run shows how many tasks somebody gets right every time, and what it adds to the model it thinks with.'), checks(cx, brought, models, false)])
    const r = full.get(st.run) ?? full.get(last.id), rows = rowsOf(r), row = rows.find((x) => x.key === st.row) ?? rows[0], part = Math.min(st.part ?? 0, r.parts.length - 1)
    const choose = (x, k) => () => cx.set({ row: x.key, part: k, task: 0 }), pick = (v) => cx.set({ run: v, row: null, part: 0, task: 0 })
    const fair = r.method === 2, runs = list.map((x) => full.get(x.id)), sames = [...new Map(runs.filter((x) => x.method === 2 && x.bench.id === r.bench.id).map((x) => [modelOf(x), x]).reverse()).values()].reverse()
    const cellOf = (x, k) => { const g = x.grade.parts[k]; return g ? html`<b>${g.right}</b><span class="sm"> of ${g.of}</span>` : html`<span class="sm">open</span>` }
    const content = [
      head({ title, line, right }),
      models.length ? '' : noBrain(),
      busy ? note(html`<b>They take the benchmark.</b> ${last.step.total ? `${last.step.done} of ${last.step.total} answers are in.` : ''} Only copies take it. The real ones notice nothing.`, html`<button type="button" class="btn" onclick=${() => did(() => post(`/trials/${last.id}/stop`), 'Stopped. What is done stays.').then(() => cx.reload())}>Stop it</button>`)
        : last.state !== 'done' ? note(html`<b>${last.state === 'failed' ? 'It could not go on' : 'It stopped'}.</b> ${last.why ?? ''} It goes on with the same tasks.`, html`<button type="button" class="btn" onclick=${(e, b) => begin(b, `/trials/${last.id}/more`, {}, 'Go on').then((x) => x && cx.reload())}>Go on</button>`, last.state === 'failed') : '',
      list.length > 1 ? chips({ label: 'Which run', items: list.map((x) => ({ value: x.id, name: `${full.get(x.id).bench.name}, ${when(x.at)}` })), on: (v) => v === r.id, onpick: pick }) : '',
      fair && sames.length > 1 ? html`<div class="xb-m">${seg(sames.map((x) => ({ name: modelOf(x), on: modelOf(x) === modelOf(r), onclick: () => pick(x.id) })), 'Model')}</div>` : '',
      repeated(cx, r, brought, sent),
      fair ? html`<div class="xb-k">${chip(`${r.bench.name}, ${r.asks.reduce((n, l) => n + l.length, 0)} tasks`)}${chip(r.times === 1 ? 'each taken once' : `each taken ${r.times} times`)}${r.via ? chip(VIA[r.via]) : ''}${chip(when(r.at))}</div>` : '',
      r.judging?.open ? note(html`<b>${r.judging.open === 1 ? 'One look waits' : `${r.judging.open} looks wait`} for your judgement.</b> Each brief was done by ${r.who.length === 1 ? rows[0].name : 'each of them'} and by the model alone. You see the two results without names, and say which is better.`, html`<button type="button" class="btn pri" onclick=${() => judge(cx, r)}>Judge them</button>`) : '',
      fair ? chart(r) : '',
      fair ? briefs(r) : '',
      fair ? html`<h2 class="xb-ph">Part by part</h2>` : '',
      html`<div class="xb-tab" style=${`--n:${r.parts.length}`}><div class="xb-r xb-h" aria-hidden="true"><span></span>${r.parts.map((p) => html`<span>${p.name}</span>`)}<span>All</span></div>
        ${rows.map((x) => html`<div class="xb-r" key=${x.key} role="group" aria-label=${x.name}><span class="xb-w">${x.creature ? creature(x.creature, 42, { awake: false }) : html`<span class="xb-no" aria-hidden="true">${icon('M4 10h12M10 4v12', 18)}</span>`}<span><b>${x.name}</b>${x.line ? html`<span class="sm">${x.line}</span>` : ""}</span></span>
          ${r.parts.map((p, k) => html`<button type="button" class="xb-c" aria-pressed=${String(x.key === row.key && k === part)} aria-label=${`${x.name}, ${p.name}: ${x.grade.parts[k] ? `${x.grade.parts[k].right} of ${x.grade.parts[k].of} right every time` : 'still open'}`} onclick=${choose(x, k)}><span class="xb-pn">${p.name}</span><span>${cellOf(x, k)}</span></button>`)}
          <span class="xb-a">${x.grade.all ? html`<b>${x.grade.all.points}</b><span class="sm">±${x.grade.all.give}</span>` : html`<span class="sm">open</span>`}</span></div>`)}</div>`,
      html`<p class="sm xb-f">A number under a part is how many of its tasks were right every time. “All” is points of 100, and how far another run could be off. The tasks were made from the number <b>${r.seed}</b>, taken ${r.times === 1 ? 'once' : `${r.times} times`} on ${when(r.at)}, and thought with ${r.with}${r.on && !r.with.endsWith(r.on.id) ? ` (it answered as ${r.on.id})` : ''}${r.via === 'plan' ? ', asked through a plan' : ''}. With that number anybody can take the same tasks again.</p>`,
      fair ? others(r, runs, pick) : '', checks(cx, brought, models, busy), olds(runs, r, pick),
      r.method === 2 ? html`<p class="sm xb-f">Compare grades only when the benchmark and the model are the same. With another model the points are other points.</p>` : html`<p class="sm xb-f"><b>Old method.</b> This run is from before grades said what somebody adds to its model. Its points depend mostly on the model, so do not compare them with newer runs.</p>`,
    ]
    return labPage(cx, 'benchmarks', content, one(cx, r, row, part))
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
    <p class="sm">${g.sometimes ? `${g.sometimes} more ${g.sometimes === 1 ? 'was' : 'were'} right only sometimes. ` : ''}${g.steady === null ? 'It was taken once, so nobody knows how steady it is.' : g.steady === 100 ? 'Every task came out the same each time.' : `${g.steady}% of the tasks came out the same each time.`}</p>
    ${all && !row.bare ? html`<p class="sm">${r.method === 2 && row.grade.adds ? `In all parts together: ${addsMore(row.grade.adds, r.with)}` : row.grade.change ? `In all parts together: ${AGAINST[row.grade.change.word]}${r.grades.bare?.all ? `, which has ${r.grades.bare.all.points} points` : ''}.` : 'The model did not take it alone, so nobody knows what it adds to it.'}</p>` : ''}
    ${all && !row.bare ? (r.grades.between ?? []).filter((x) => x.a === row.n || x.b === row.n).map((x) => { const other = r.who[x.a === row.n ? x.b : x.a], c = x.change, up = (c.word === 'better') === (x.b === row.n); return html`<p class="sm">Against ${other.name ?? 'the other one'}: ${c.word === 'about the same' ? 'no clear difference.' : `${up ? 'better' : 'worse'} by ${Math.abs(c.by)}, give or take ${c.give}.`}</p>` }) : ''}
    <div class="llm xb-l" role="group" aria-label="The tasks">${states.map((s, i) => html`<button type="button" class=${s === 'right' ? 'y' : s === 'wrong' ? 'n' : s === 'sometimes' ? 'h' : ''} aria-pressed=${String(i === at)} aria-label=${`Task ${i + 1}, ${SAYS[s]}`} onclick=${() => cx.set({ task: i })}><i>${s === 'right' ? icon('check', 16, 2.6) : s === 'wrong' ? icon('close', 16, 2.6) : s === 'sometimes' ? '½' : ''}</i></button>`)}</div>
    <h3>It was asked</h3><p class="xb-q">${asks[at] ?? ''}</p>
    ${done.map((c, t) => { const s = c.scores[at], ok = s !== null && s >= RIGHT; return html`<h3>Time ${t + 1}: ${s === null ? 'no answer' : ok ? 'right' : 'wrong'}</h3>${c.said[at] ? html`<p class="xb-q">${r.bench.id === 'work-1' ? c.said[at] : `“${c.said[at]}”`}</p>` : html`<p class="sm">Its answer is not kept.</p>`}${c.why?.[at] ? html`<p class="sm">${c.why[at]}</p>` : ''}` })}</section>`
}

const BY = (j) => (j?.by === 'ai' ? `judged by AI: ${j.model ?? 'a second model'}` : 'judged by you')
const PREFERS = { better: (n) => `A judge prefers ${n}’s work to that of the model alone.`, worse: (n) => `A judge prefers the work of the model alone to that of ${n}.`, 'about the same': () => 'No clear difference: a split like this could be chance.' }
/** Work that no rule marks: in how many briefs a judge took somebody's work over that of the model alone. It stands apart from the points. */
function briefs(r) {
  const l = r.who.map((w, i) => ({ name: w.name ?? 'No name', b: r.grades.who[i].briefs })).filter((x) => x.b)
  if (!l.length) return ''
  return html`<section class="xb-g xb-j" aria-label="Judged briefs"><h2>Judged briefs ${chip(BY(r.judged), 'need')}</h2>
    <p class="sm">Work without a right answer, laid beside what the model alone made of it, without names, twice with the sides swapped. A judged result is weaker proof than a rule, so it is never added to the points.</p>
    <ul class="xb-jl">${l.map(({ name, b }) => html`<li key=${name}><b>${name}</b><span class="xb-jn">${b.chosen} of ${b.of}</span><span>briefs where its work was preferred, ${b.against} the model alone, ${b.equal} equal</span>
      <span class="xb-jb" aria-hidden="true">${[...Array(b.chosen).fill('on'), ...Array(b.equal).fill('eq'), ...Array(b.against).fill('no')].map((c) => html`<i class=${c}></i>`)}</span><span class="sm">${PREFERS[b.word](name)}</span></li>`)}</ul></section>`
}
/** Two results side by side, and which is better. Nobody is told whose they are before all are judged, and what was said stays. */
async function judge(cx, r) {
  const st = { pair: (await get(`/trials/${r.id}/pair`)).pair, busy: false }
  await dialog({ label: 'Which result is better?', wide: true, view: (close, redraw) => {
    const p = st.pair, say = async (pick) => { if (st.busy) return; st.busy = true; redraw(); const x = await did(() => post(`/trials/${r.id}/judge`, { k: p.k, look: p.look, pick })); st.busy = false; if (x) st.pair = x.pair; redraw() }
    if (!p) return html`<h2 class="dlh">All are judged</h2><p class="dlt">The result now says whose work you preferred, and how often.</p><div class="dlb"><button type="button" class="btn pri" onclick=${() => close(true)}>Show the result</button></div>`
    return html`<h2 class="dlh">Which result is better?</h2><p class="dlt">One of these is from an agent and one from its model alone. Which is which is told when all are judged. Look ${p.of - p.left + 1} of ${p.of}.</p>
      <div class="xb-jq"><b>The brief.</b> ${p.ask}<span class="sm">A good result: ${p.good}</span></div>
      <div class="xb-jp">${[['A', p.a, 'a'], ['B', p.b, 'b']].map(([name, text, pick]) => html`<section key=${`${p.k}-${p.look}-${pick}`} aria-label=${`Result ${name}`}><h3>Result ${name}</h3><pre class="xb-jt" tabindex="0">${text}</pre><button type="button" class="btn pri" ?disabled=${st.busy} onclick=${() => say(pick)}>${name} is better</button></section>`)}</div>
      <div class="dlb"><button type="button" class="btn" onclick=${() => close(true)}>Later</button><button type="button" class="btn" ?disabled=${st.busy} onclick=${() => say('equal')}>They are equal</button></div>`
  } })
  // the run reads another way once looks were given, though its state is the same
  cx.data.full.delete(r.id)
  void cx.reload()
}
const FIELDS = { team: 'Team', office: 'Office', research: 'Research', writing: 'Writing', code: 'Code', travel: 'Travel', home: 'Home', learning: 'Learning', customers: 'Customers', video: 'Video', music: 'Music', games: 'Games', other: 'Other' }
const MAX_PACK = 400_000
/** A pack from a file: the house reads it and tries its rules; what it says when it refuses is shown as it is. */
async function bring(f, benches, st) {
  st.bad = true
  if (f.size > MAX_PACK) { st.said = 'This file is too large for a pack.'; return }
  try {
    const { pack } = await post('/trials/packs', { text: await f.text() }), at = benches.findIndex((x) => x.id === pack.id)
    if (at < 0) benches.push(pack); else benches[at] = pack
    st.bench = pack.id; st.bad = false; st.said = `${pack.name} is here: ${pack.tasks} tasks in one run. Every rule in it was tried.`
  } catch (err) { st.said = err?.message ?? 'This pack could not be taken.' }
}

/** An official pack: the house fetches it and takes it only when it is what the site signed. */
async function official(o, benches, st) {
  st.bad = true
  try {
    const { pack } = await post('/trials/official', { id: o.id }), at = benches.findIndex((x) => x.id === pack.id)
    if (at < 0) benches.push(pack); else benches[at] = pack
    st.bench = pack.id; st.bad = false; st.said = `${pack.name} is here: ${pack.tasks} tasks in one run. It is the official one, signed by evoflock.com.`
  } catch (err) { st.said = err?.message ?? 'This benchmark could not be fetched.' }
}

/** Who takes which benchmark, and how often. */
async function take(cx, benches, models) {
  const all = here(), st = { who: new Set(all.slice(0, 4).map((c) => c.id)), bench: benches[0].id, times: 3, official: [], draw: null }
  // the official ones come from the site, which may be slow or away: the box does not wait for it
  get('/trials/official').then((x) => { st.official = x.packs ?? []; st.draw?.() }).catch(() => {})
  const run = await dialog({ label: 'Run a benchmark', wide: true, view: (close, redraw) => {
    st.draw = redraw
    const offered = st.official.filter((o) => !benches.some((x) => x.id === o.id && x.pack === o.sum))
    const b = benches.find((x) => x.id === st.bench), n = st.who.size, answers = (n + 1) * b.tasks * st.times
    return html`<h2 class="dlh">Run a benchmark</h2><p class="dlt">Only copies take it. The real ones notice nothing.</p>
      <h3 class="lab xb-s">Who</h3>${whos({ at: st, low: true, label: 'Who', items: all.map((c) => ({ value: c.id, name: nameOf(c), pic: (w) => creature(c, w, { awake: false }) })), on: (v) => st.who.has(v), onpick: (v) => { if (st.who.has(v)) st.who.delete(v); else st.who.add(v) }, redraw })}
      <h3 class="lab xb-s">For everybody</h3>${chips({ label: 'Benchmarks for everybody', items: benches.filter((x) => !x.field).map((x) => ({ value: x.id, name: x.before ? `${x.name} (the one before)` : x.name })), on: (v) => v === st.bench, onpick: (v) => { st.bench = v; st.said = null; redraw() } })}
      <h3 class="lab xb-s">For a field</h3>${chips({ label: 'Benchmarks for a field', items: benches.filter((x) => x.field).map((x) => ({ value: x.id, name: x.category ? `${FIELDS[x.category] ?? x.category}: ${x.name}` : x.name })), on: (v) => v === st.bench, onpick: (v) => { st.bench = v; st.said = null; redraw() } })}
      <p class="sm xb-v">${b.about}${b.before ? ' A harder one took its place: take this one only to take an old grade again.' : ''}${b.work ? ' That takes minutes for each, and costs far more than a question.' : ''}</p>
      ${b.pack ? html`<p class="sm xb-v xb-pk">${b.official ? chip('official', 'ok') : chip('from a file')}${b.by ? html`<span>by ${b.by}</span>` : ''}<span>${b.tasks} tasks, marked by rules${b.briefs ? `, and ${b.briefs} briefs, judged` : ''}</span><button type="button" class="btn qt" onclick=${async () => { if (await did(() => del(`/trials/packs/${b.id}`))) { benches.splice(benches.indexOf(b), 1); st.bench = benches[0].id; st.said = 'The pack is out of the list. Its results stay.'; redraw() } }}>Remove this pack</button></p>` : ''}
      ${offered.length ? html`<div class="xb-of" role="group" aria-label="Official benchmarks on evoflock.com"><span class="sm">Official on evoflock.com, the same for everybody:</span>${offered.map((o) => html`<button type="button" class="btn qt" key=${o.id} onclick=${async () => { await official(o, benches, st); redraw() }}>Get ${[...new Set([FIELDS[o.category] ?? o.category, o.name])].join(': ')}</button>`)}</div>` : ''}
      <div class="xb-pl"><label class="btn"><span>Load a pack from a file</span><input type="file" class="vh" accept=".bench,.json,application/json" onchange=${async (_e, el) => { const f = el.files[0]; el.value = ''; if (f) { await bring(f, benches, st); redraw() } }}></label><span class="sm">A pack is a text file with tasks for one field. It holds no program, and the app tries every rule in it first.</span></div>
      ${b.briefs ? html`<div class="xb-s lbr"><span class="lab" aria-hidden="true">Who judges its ${b.briefs} briefs</span>${pick({ value: st.judged ?? 'person', label: 'Who judges the briefs', options: [{ value: 'person', label: 'I do, without seeing whose work it is' }, { value: 'ai', label: 'The model chosen below, as a judge' }], onchange: (v) => { st.judged = v; redraw() } })}</div>` : ''}
      ${st.said ? html`<p class=${`sm xb-v${st.bad ? ' xb-bad' : ''}`} role=${st.bad ? 'alert' : 'status'}>${st.said}</p>` : ''}
      <div class="xb-s lbr"><span class="lab" aria-hidden="true">How often each task is taken</span>${pick({ value: String(st.times), label: 'How often each task is taken', options: [{ value: '1', label: 'Once: a first look' }, { value: '3', label: 'Three times' }, { value: '5', label: 'Five times: the surest' }], onchange: (v) => { st.times = Number(v); redraw() } })}</div>
      <div class="xb-s">${brainPick(models, redraw)}</div>
      <p class="sm xb-s" role="status">${!n ? 'Choose at least one.' : n > 20 ? 'At most 20 at once.' : `${answers} ${b.work ? 'pieces of work' : 'answers'} in all, with those of the model alone.${b.briefs ? ` And ${b.briefs} briefs, done once by each${(st.judged ?? 'person') === 'person' ? `: ${n * b.briefs} pairs for you to judge, twice each.` : `, read twice by the judge.`}` : ''}${st.times === 1 ? ' Taken once, it does not say how steady somebody is.' : ''}`}</p>
      <div class="dlb"><button type="button" class="btn" onclick=${() => close()}>Not now</button><button type="button" class="btn pri" ?disabled=${!n || n > 20} onclick=${async (e, btn) => { const r = await begin(btn, '/trials', { kind: 'bench', bench: st.bench, model: brainOf(models), who: [...st.who].map((creature) => ({ creature })), times: st.times, ...(b.briefs && st.judged === 'ai' ? { judged: 'ai', judge: brainOf(models) } : {}) }, 'Start it'); if (r) close(r) }}>Start it</button></div>`
  } })
  if (run) { cx.state.run = null; void cx.reload() }
}
