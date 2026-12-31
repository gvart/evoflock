// The Training tab of a draft, and one task of it:   #/draft/<its mark>/training   #/draft/<its mark>/task/<version>/<number of the task>
// Every version takes the same tasks, and the model alone takes them too, so that the line shows what the writing adds.
import { get, post } from '../lib/api.js'
import { roomWith } from '../lib/chat.js'
import { drafted } from '../lib/creature.js'
import { byId, nameOf, takeTraining } from '../lib/house.js'
import { chip, empty } from '../lib/parts.js'
import { atWork, average, canAgain, choiceOf, chooseLink, doing, inTurn, newest, perRound, pips, right, roundsOf, scored, standing, verdict } from '../lib/trainings.js'
import { ask, did, icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { board, liveWorks, pairs, scoreOf } from '../lib/works.js'
import { askToTrain, trainerOf } from './draft-parts.js'

const MOST = 8
/** What the runs say of a version, task by task: { asked, own, alone } with what was said and why it is right or not. */
export async function runOf(cx, v) { const id = v?.state === 'runs' && v.more ? v.more.run : v?.run; return id ? (await get(`/trials/${id}`, cx.signal).catch((err) => { if (err.status === 404) return null; throw err }))?.run ?? null : null }
/** The two sides of a run, also of one that is under way. */
export const sidesOf = (r) => { const side = (k) => r[k] ?? (r.now?.doing === k ? r.now : null); return { own: side('own'), alone: side('alone') } }
const mark = (side, i) => { const s = side?.scores[i]; return s === null || s === undefined ? null : s >= 0.7 }
const word = (m, on) => (m === null ? on ? 'At work' : 'Not yet' : m ? 'Right' : 'Not right')

/** Stops one after asking; `then` once it is stopped. */
export async function stopTraining(l, then) { if (await ask({ title: `Stop training ${l.name}?`, text: `${l.trainer ?? 'Its trainer'} is told, and trains it no further until you let it. What was measured stays.`, yes: 'Stop training', no: 'Let it go on' })) await did(() => post(`/training/${l.id}/stop`, {}), 'Stopped.').then(then) }
/** What the person can do with the training: stop it, let it go on, or say something to the one that trains it. */
export function buttons(cx, l) {
  const c = byId(l.by), again = () => cx.reload(), v = newest(l), off = l.stopped || v.state === 'failed' || v.state === 'stopped'
  return html`${off ? html`<button type="button" class="btn" onclick=${() => void did(() => post(`/training/${l.id}/go`, {}), 'It goes on.').then(again)}>${l.stopped ? 'Let it go on' : 'Try it again'}</button>` : html`<button type="button" class="btn" onclick=${() => void stopTraining(l, again)}>Stop training</button>`}${c?.alive ? html`<button type="button" class="btn" onclick=${() => cx.talkTo({ creature: c.id, about: `the training of ${l.name}` })}>${icon('talk', 18)}Tell ${nameOf(c)} something</button>` : ''}`
}
export const stateChip = (l) => (atWork(l) ? chip('In training', 'on', 'dot') : l.stopped ? chip('Training stopped') : inTurn(l) ? chip('Waits for its turn') : '')

/** The versions as a line, and the model alone as a dotted one. */
function chart(l) {
  const v = l.versions.filter((x) => !x.past).slice(-MOST), s = scored(l), of = perRound(s), got = v.filter((x) => x.own), alone = average(s, s.alone), low = Math.max(0, Math.floor(Math.min(alone, ...got.map((x) => average(x)))) - Math.ceil(of / 8)), y = (n) => 88 - ((n - low) / (of - low || 1)) * 76, x = (i) => (v.length === 1 ? 50 : 7 + (i / (v.length - 1)) * 86)
  const d = v.flatMap((e, i) => (e.own ? [[x(i), y((average(e) / perRound(e)) * of)]] : [])), grid = [...new Set([low, Math.round((low + of) / 2), of])]
  return html`<div class="dt-ch" role="img" aria-label=${`${got.map((e) => `Version ${e.n}: ${average(e)} of ${perRound(e)}`).join(', ')}. The model alone: ${alone} of ${of}`}><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${grid.map((n) => html`<path class="g" d=${`M0 ${y(n)}H100`}></path>`)}<path class="a" d=${`M0 ${y(alone)}H100`}></path><path class="l" d=${d.map(([a, b], i) => `${i ? 'L' : 'M'}${a} ${b}`).join('')}></path></svg>
${grid.map((n) => html`<span class="gy" style=${`top:${y(n)}%`}>${n}</span>`)}<span class="ga" style=${`top:${y(alone)}%`}>The model alone, ${alone}</span>${v.map((e, i) => html`<span class="gx" style=${`left:${x(i)}%`}>${v.length > 5 ? e.n : `Version ${e.n}`}</span>${e.own ? html`<i class=${e === s ? 'last' : ''} style=${`left:${x(i)}%;top:${y((average(e) / perRound(e)) * of)}%`}></i><b style=${`left:${x(i)}%;top:${y((average(e) / perRound(e)) * of)}%`}>${average(e)}</b>` : e.state === 'runs' ? html`<i class="on" style=${`left:${x(i)}%;top:${y(Math.min(of, Math.max(average(s), alone + of / 8)))}%`}></i>` : ''}`)}</div>`
}
/** What the score means, in a sentence that promises no more than it shows. */
const means = (s) => { const a = right(s.own), b = right(s.alone); return s.against?.word === 'better' ? `${a} against ${b}: more than luck. Both take the same tasks.` : s.against?.word === 'worse' ? `${a} against ${b}: the model does better without it. Both take the same tasks.` : `${a} against ${b} can still be luck. Both take the same tasks.` }
/** Both sides, task by task: only where they differ does one stand out. */
const sides = (l, s) => html`<dl class="dt-fo"><div class="me"><dt>Only ${l.name} right</dt><dd>${s.sure.own}</dd></div><div><dt>Only the model alone</dt><dd>${s.sure.alone}</dd></div><div><dt>Both</dt><dd>${s.sure.both}</dd></div><div><dt>Neither</dt><dd>${s.sure.neither}</dd></div></dl>`
const again = (cx, l, s) => (canAgain(l) && newest(l) === s ? html`<div class="dt-ag"><button type="button" class="btn" onclick=${() => void did(() => post(`/training/${l.id}/again`, {}), 'It is measured again when its turn comes.').then(() => cx.reload())}>Measure again</button><span class="sm">The same ${perRound(s)} tasks, ${perRound(s) * 2} fresh answers. The results are added up.</span></div>` : '')
/** What the model alone can do, before anybody looks at the draft. */
const before = (l) => (l.hardly || l.tried ? html`<p class=${`dt-be ${l.hardly ? 'on' : ''}`}>${l.hardly ? html`<b>The model alone can already do this. A draft will hardly help here.</b> ` : ''}${l.tried ? html`<span class="sm">Before ${l.name} was measured, the model alone tried ${l.tried.of} other tasks of this exam and had ${l.tried.right} right.</span>` : ''}</p>` : '')
function scores(cx, l) {
  const s = scored(l)
  if (!s) return ''
  return html`<section class="k-card"><div class="dr-ch"><h2>Tasks done right, of ${perRound(s)}</h2>${verdict(s)}</div><p class="sm">${s.sure ? html`${right(s.own)} against ${right(s.alone)}${roundsOf(s) > 1 ? `, of ${s.own.length} answers each in ${roundsOf(s)} rounds` : ''}. ${s.sure.says}` : means(s)}</p>${chart(l)}${s.sure ? sides(l, s) : ''}${again(cx, l, s)}</section>`
}
/** The tasks of the version that is measured, or of the last one that was. */
function tasks(cx, l, run) {
  const v = atWork(l) ? newest(l) : scored(l)
  if (atWork(l) && l.now?.doing === 'writing') return html`<section class="k-card"><h2>Version ${v.n}, right now</h2><p class="tnw"><i aria-hidden="true"></i>${doing(l)}</p><p class="sm">Twenty tasks that count, which ${l.trainer ?? 'its trainer'} never sees, and ten for practice.</p></section>`
  if (!v || !run?.asked) return !v || atWork(l) ? html`<section class="k-card"><h2>Version ${newest(l).n}</h2><p class=${`tnw ${atWork(l) ? '' : 'off'}`}><i aria-hidden="true"></i>${standing(l)}</p></section>` : ''
  const first = !atWork(l) && roundsOf(v) > 1, { own, alone } = sidesOf(run), all = !!cx.state.all, at = own ? run.asked.findIndex((_, i) => mark(own, i) === null) : -1, on = atWork(l), known = run.asked.map((ask_, i) => ({ ask: ask_, i })).filter(({ i }) => all || !on || i <= Math.max(at, 0)), list = all ? known : on ? known.slice(-4).reverse() : known.slice(0, 5)
  return html`<section class="k-card"><div class="dr-ch"><h2>Version ${v.n}${on ? ', right now' : ''}</h2></div>${on ? html`<p class="tnw"><i aria-hidden="true"></i>${doing(l)}</p>` : first ? html`<p class="sm">The answers of the first of ${roundsOf(v)} rounds.</p>` : ''}
<div class="dt-tk" role="table" aria-label="The tasks that count"><div role="row" class="h"><span role="columnheader"><span class="vh">Task</span></span><span role="columnheader">${l.name}</span><span role="columnheader">Alone</span></div>${list.map(({ ask: a, i }) => html`<div role="row" key=${i}><span role="cell"><i>${i + 1}</i><span><a href=${cx.href('draft', { sub: [cx.sub[0], 'task', v.n, i + 1] })}><span class="cl">${a}</span></a>${mark(own, i) === false && own.why?.[i] ? html`<span class="sm cl">${own.why[i]}</span>` : ''}</span></span><span role="cell" class=${mark(own, i) === false ? 'no' : 'me'}>${word(mark(own, i), on && l.now?.doing === 'own' && i === at)}</span><span role="cell" class=${mark(alone, i) === false ? 'no' : ''}>${word(mark(alone, i), false)}</span></div>`)}</div>
${run.asked.length > list.length || all ? html`<button type="button" class="tx dr-less" onclick=${() => cx.set({ all: !all })}>${all ? 'Show fewer' : `All ${run.asked.length} tasks`}</button>` : ''}</section>`
}
/** What was chosen in Talk, and what waits there. */
function picks(cx, l) {
  const all = l.versions.flatMap((v) => (v.picks ?? []).map((p) => ({ ...p, n: v.n }))).reverse(), room = roomWith(l.by)
  if (!all.length) return ''
  const by = { own: l.name, alone: 'The model alone', same: 'Both the same', none: 'Neither was good', words: 'You answered in words' }
  return html`<section class="k-card"><div class="dr-ch"><h2>You chose</h2>${choiceOf(l) && room ? chooseLink(cx.href, l, room) : ''}</div><ul class="dt-pk">${all.map((p) => html`<li key=${p.id}><span><b class="sf">“${p.brief}”</b><span class="sm">Version ${p.n}${p.why ? `. You said: “${p.why}”` : ''}</span></span><span>${p.chosen ? by[p.chosen] : 'Waits for you'}</span></li>`)}</ul></section>`
}
function changes(cx, l, compare) {
  const list = l.versions.toReversed(), was = (v) => l.versions.findLast((x) => x.n < v.n && x.own && !x.past)
  const score = (v) => { if (l.work && !v.own) return scoreOf(v, l); if (!v.own) return v.state === 'runs' ? 'at work' : v.state === 'waits' ? 'waits' : 'not measured'; const a = average(v); if (v.whole === false) return `${a}, does not count`; if (v.past) return `${a} in an earlier exam`; const b = was(v) && average(was(v)); return b === undefined ? `${a}` : a === b ? `${a}, as before` : `${a}, ${a > b ? 'up' : 'down'} from ${b}` }
  return html`<section class="k-card dt-wh"><h2>What changed</h2>${list.map((v) => html`<div class="dt-v" key=${v.n}><p><b>Version ${v.n}</b>${v.state === 'runs' ? chip('now', 'on') : ''}<span>${score(v)}</span></p>${v.whole === false ? html`<p class="sm">The lab had cut off a part of the tasks or of the draft, so this score says nothing.</p>` : ''}${v.note ? html`<p class="sm">${v.note}</p>` : ''}${v.added.map((x) => html`<p class="ad"><b>Added</b> <span class="sf">${x}</span></p>`)}${v.removed.map((x) => html`<p class="rm"><b>Taken out</b> <span class="sf">${x}</span></p>`)}${!v.note && !v.added.length && !v.removed.length ? html`<p class="sm">${v.n === 1 ? 'The first one' : 'No line changed'}</p>` : ''}</div>`)}${compare ? html`<button type="button" class="btn" onclick=${compare}>Compare two versions</button>` : ''}</section>`
}
/** One that is trained by its work: what is made now, what was chosen, and each pair. */
const byWork = (cx, l) => html`${atWork(l) || inTurn(l) || newest(l).state === 'failed' ? html`<section class="k-card"><h2>Version ${newest(l).n}${l.now?.works ? `, pair ${l.now.works.pair} of ${l.now.works.of}` : ''}${atWork(l) ? ', right now' : ''}</h2>${l.now?.task ? html`<p class="sf">“${l.now.task}”</p>` : ''}${liveWorks(l)}<p class=${`tnw ${atWork(l) ? '' : 'off'}`}><i aria-hidden="true"></i>${standing(l)}</p></section>` : ''}${board(cx, l)}${pairs(l)}`
/** The tab. `compare`: opens the box that shows two versions side by side, where there are two files. */
export function training(cx, d, l, run, { compare }) {
  if (!l) { const c = trainerOf(d); return empty(`${d.name} was not trained here yet`, c ? `Ask ${nameOf(c)} to train it. You then see each task, both answers, and what every version adds to the model alone.` : 'The agent that wrote it does not live here. You can train it yourself in the lab.', html`<button type="button" class="btn pri" onclick=${() => void did(() => askToTrain(cx, d))}>Train it</button>`) }
  return html`<p class="dt-aim"><span class="sm">It has to be good at</span><span class="sf">${l.skill}</span></p>${before(l)}<div class="dr-two dt-two"><div class="dr-col">${l.work ? byWork(cx, l) : ''}${scores(cx, l)}${l.work ? '' : tasks(cx, l, run)}${picks(cx, l)}</div>${changes(cx, l, compare)}</div>`
}

// ---- one task, with both answers
export const taskOf = (cx) => ({ n: Number(cx.sub[2]), i: Number(cx.sub[3]) - 1 })
export function task(cx, d, l, run) {
  const { n, i } = taskOf(cx), v = l?.versions.find((x) => x.n === n), back = html`<a class="tx dr-bk" href=${cx.href('draft', { sub: [cx.sub[0], 'training'] })}>${icon('back', 16)}${d.name}, version ${n}</a>`
  if (!v || !run?.asked?.[i]) return html`<div class="mainx dr-pg">${back}<h1 class="vh">One task</h1>${empty('This task is not here any more', 'The lab keeps the tasks of the newest runs. The others are on the page of the draft.')}</div>`
  const { own, alone } = sidesOf(run), of = run.asked.length, to = (k) => cx.href('draft', { sub: [cx.sub[0], 'task', n, k + 1] })
  const side = (face, name, s) => { const m = mark(s, i), said = s?.said[i]; return html`<section class="k-card dt-sd"><header>${face}<h2 class="el">${name}</h2>${chip(word(m, atWork(l)), m === null ? '' : m ? 'ok' : 'need')}</header>${said ? html`<p class="dt-an">${said}</p>` : html`<p class="sm">${m === null ? 'Its answer comes when it is done.' : 'It gave no answer.'}</p>`}${s?.why?.[i] ? html`<p><b>Why</b> ${s.why[i]}</p>` : m === null ? '' : html`<p class="sm">Whoever marked it gave no reason.</p>`}</section>` }
  return html`<div class="mainx dr-pg dt-pg">${back}<header class="dr-h"><div><h1>Task ${i + 1} of ${of}</h1><p>${l.trainer ?? 'Its trainer'} never sees these ${of}. It practises with others, and is told the score.</p></div><div class="tg">${i > 0 ? html`<a class="btn" href=${to(i - 1)}>${icon('back', 16)}Task before</a>` : ''}${i < of - 1 ? html`<a class="btn" href=${to(i + 1)}>Next task</a>` : ''}</div></header>
<p class="sf dt-q">“${run.asked[i]}”</p><div class="tr-2">${side(drafted(d.name, 40), `${d.name}, version ${n}`, own)}${side(html`<span class="dt-al">${icon('M10 2.500c.8 4.500 3 6.700 7.500 7.500-4.500.8-6.700 3-7.500 7.500-.8-4.500-3-6.700-7.500-7.500 4.500-.8 6.700-3 7.500-7.500z', 20)}</span>`, 'The model alone', alone)}</div>
<section class="k-card"><h2>Who says what is right</h2><p class="sm">Whether an answer is right was written down before anybody began. The lab goes by that for both sides alike, and does not know whose answer it reads.</p></section>
<p class="dt-all">${pips(own?.scores.map((x) => (x === null ? null : x >= 0.7 ? 1 : 0)) ?? [], of)}</p></div>`
}
/** What both views need besides the draft: how the training stands, and the run that is shown. */
export async function load(cx, d, lineOf) {
  const t = await get('/training', cx.signal).catch((err) => { if (err.status === 404) return null; throw err }), l = t && lineOf(d, t.lines)
  takeTraining(t)
  if (!l) return { line: null, run: null }
  const v = cx.sub[1] === 'task' ? l.versions.find((x) => x.n === taskOf(cx).n) : atWork(l) ? newest(l) : scored(l)
  return { line: l, run: cx.sub[1] ? await runOf(cx, v) : null }
}
