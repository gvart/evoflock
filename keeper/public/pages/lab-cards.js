// What goes on in the lab, each thing as one card (the look in CLAUDE.md): a draft in training, a blind choice, a practice, a
// benchmark, a goal that is bred for, an experiment. The first page of the lab shows them together (lab-now.js), and the
// pages Training and Experiments show their own of them, so that a thing looks the same wherever it stands. A page that uses
// them has `@import url("lab-cards.css");` in its own css.
import { creature, drafted } from '../lib/creature.js'
import { askTraining, byId, house, nameOf } from '../lib/house.js'
import { roomWith } from '../lib/chat.js'
import { media } from '../lib/media.js'
import { chip, curve2, bars, live, num, says, segs, steps, whose } from '../lib/parts.js'
import { ago } from '../lib/time.js'
import { average, choiceOf, chooseLink, doing, newest, perRound, right, scored, usedOf, whose as whoMade } from '../lib/trainings.js'
import { icon, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { judged, KINDS, liveWorks, offLine } from '../lib/works.js'
import { stopTraining } from './draft-training.js'
import { answer, answering, rowsOf } from './home-needs.js'

/** Such a list of numbers side by side, and one line under a drawing: what it says at the left, more at the right. */
const nums = (...l) => html`<div class="k-nums">${l}</div>`
const under = (a, b = '') => html`<p class="lcx-u"><span>${a}</span>${b ? html`<span>${b}</span>` : ''}</p>`
const card = (key, label, inside, cls = '') => html`<section class=${`k-up lcx-c ${cls}`} key=${key} aria-label=${label}><div class="k-in">${inside}</div></section>`
const sign = (pic) => html`<span class="lcx-i">${icon(pic, 18)}</span>`
const round1 = (n) => Math.round(n * 10) / 10
/** Against the model alone, or against what was before: "3 more than ...", "as many as ...". */
const than = (by, what) => (by === 0 ? `as many as ${what}` : `${round1(Math.abs(by))} ${by > 0 ? 'more' : 'fewer'} than ${what}`)
const TONE = { better: 'ok', worse: 'need' }

// ---- a draft that is trained right now
/** Which task or pair it is at. */
const place = (l, n, of) => (n?.works ? `Pair ${n.works.pair} of ${n.works.of}` : n?.doing === 'writing' ? 'Writes the exam' : !of || !n ? 'Begins' : n.doing === 'own' ? `Task ${Math.min(n.own.filter((x) => x !== null).length + 1, of)} of ${of}` : `Task ${Math.min(n.done + 1, n.of)} of ${n.of}`)
/** `d`: its draft, which has the page to watch it on; `t`: what the house says of all training. */
export function trainingCard(cx, l, d, t) {
  const v = newest(l), n = l.now, s = scored(l), w = l.work ? judged(l) : null, of = l.tests?.asked ?? 0, lane = n?.doing === 'alone' ? n.alone : n?.own ?? [], done = lane.filter((x) => x !== null).length, at = lane.findIndex((x) => x === null)
  const marks = Array.from({ length: of }, (_, i) => (lane[i] === 1 ? 'ok' : lane[i] === 0 ? 'no' : i === (at < 0 ? lane.length : at) && ['own', 'alone'].includes(n?.doing) ? 'go' : ''))
  // both took the same tasks, so what counts is how the model alone did with those that are done
  const same = n?.doing === 'own' && done && lane.every((x, i) => x === null || (n.alone[i] ?? null) !== null) ? right(n.alone.filter((_, i) => lane[i] !== null && lane[i] !== undefined)) : null
  const past = l.versions.filter((x) => x.own && !x.past && x.whole !== false).slice(-8), part = (x, marks_) => average(x, marks_) / perRound(x)
  const to = d ? cx.href('draft', { sub: [d.id, 'training'] }) : null, trainer = byId(l.by)
  const stop = html`<button type="button" class="btn xs qt" aria-label=${`Stop training ${l.name}`} onclick=${() => void stopTraining(l, () => cx.reload())}>Stop training</button>`
  return card(l.id, `${l.name}, at work`, html`${whose({ sign: drafted(l.name, 24), name: l.name, from: `version ${v.n}${l.trainer ? `, by ${l.trainer}` : ''}`, right: live(place(l, n, of)) })}
<h3 class="lcx-t">${l.skill}</h3>
${nums(s ? num(`Version ${s.n}`, `${average(s)} of ${perRound(s)}`, than(average(s) - average(s, s.alone), 'the model alone'), TONE[s.against?.word] ?? '') : '',
    w && w.tally.own + w.tally.alone ? num(`Version ${w.n}`, `${w.tally.own} of ${w.tally.own + w.tally.alone}`, 'pairs, by your choice', TONE[w.tally.word] ?? '') : '',
    same !== null ? num('Now', `${right(lane)} of ${done}`, `the model alone had ${same} of these`) : '',
    t?.limits ? num('Plan today', `${usedOf(t)}%`, 'of the part for training') : '')}
${past.length > 1 ? html`<div>${curve2(past.map((x) => part(x)), { than: past.map((x) => part(x, x.alone)), top: 1, height: 72, label: past.map((x) => `Version ${x.n}: ${average(x)} of ${perRound(x)}, the model alone ${average(x, x.alone)}`).join('. ') })}${under(`version ${past[0].n}`, html`dashed: the model alone<b>${past.at(-1).n}</b>`)}</div>` : ''}
${of ? html`<div>${segs(marks, `${n?.doing === 'alone' ? 'The model alone: ' : ''}${right(lane)} of ${of} tasks right, ${done} done`)}${under(done ? html`<b>${right(lane)} of ${done}</b> right${n?.doing === 'alone' ? ' by the model alone' : ' so far'}` : '', doing(l))}</div>` : html`${liveWorks(l)}${under(doing(l))}`}
${n?.task ? html`<p class="lcx-q"><span>Now</span> ${n.task}</p>` : ''}
${v.note && trainer ? says(creature(trainer, 26, { awake: true }), l.trainer ?? nameOf(trainer), v.note) : ''}
<div class="k-acts">${to ? html`<a class="btn xs" href=${to} aria-label=${`Watch ${l.name}`}>Watch it</a>` : ''}${to ? stop : html`<span>${stop}</span>`}</div>`)
}

// ---- two works, and nobody says whose is whose
/** The question in the talk with its trainer that this choice answers: one question, wherever it is looked at. */
const itemOf = (pick) => rowsOf(house.needs).flatMap((r) => r.items).find((it) => it.wait?.which === pick.id) ?? null
export function choiceCard(cx, l) {
  const c = choiceOf(l), room = roomWith(l.by), it = c && itemOf(c.pick), w = it?.wait
  if (!c || (!room && !it)) return ''
  const pairs = l.versions.find((v) => v.works?.some((x) => x.id === c.pick.id)), n = pairs ? Math.max(pairs.want ?? 0, pairs.works.length) : 0, chose = pairs?.works.filter((x) => x.chosen).length ?? 0
  const marks = Array.from({ length: n }, (_, i) => { const x = pairs.works[i]; return x?.chosen ? 'ok' : x && ['asks', 'ready'].includes(x.state) ? 'need' : '' })
  const choose = (x) => answer(cx, it, { text: x }, '', { done: async () => { await askTraining(); say(whoMade(c.pick.id) || `${it.name} has your answer: ${x}.`); void cx.reload() } })
  const two = w?.files?.[0] && w.files[1] && w.options?.length >= 2, b = (x, cls) => html`<button type="button" class=${`btn xs ${cls}`} ?disabled=${answering(it)} onclick=${(e) => { if (e.detail < 2) void choose(x) }}>${x}</button>`
  return card(`${l.id} choice`, `${l.name}, a choice for you`, html`${whose({ sign: creature(byId(l.by), 24, { awake: true }), name: l.trainer ?? nameOf(byId(l.by) ?? { id: l.by }), from: `trains ${l.name}, blind`, right: chip('Needs you', 'need') })}
<h3 class="lcx-t">Which ${l.work ? KINDS[l.work.kind][0].toLowerCase() : 'one'} is better?</h3>${c.pick.brief ? html`<p class="sf lcx-b">“${c.pick.brief}”</p>` : ''}
${two ? html`<div class="ab2">${[0, 1].map((i) => html`<div key=${i}>${media([w.files[i]])}<span class="k-tag lcx-a">${'AB'[i]}</span>${offLine(w.pair?.off, i)}</div>`)}</div>` : ''}
<div>${n > 1 ? segs(marks, `${chose} of ${n} pairs judged`) : ''}<p class="lcx-u"><span>One is by the draft, one by the model alone. You learn which after you choose.${n > 1 ? ` ${chose} of ${n} pairs judged.` : ''}</span></p></div>
<div class="k-acts">${two ? html`${w.options.slice(0, 2).map((x) => b(x, 'pri'))}${w.options.slice(2).map((x) => b(x, ''))}<a class="k-out lcx-o" href=${cx.href('talk', { sub: [room?.id ?? w.room, w.id] })}>Say why in Talk${icon('next', 14)}</a>` : chooseLink(cx.href, l, room)}</div>`, 'need')
}

// ---- one who lives here, at practice
/** `r`: a run of the list of trials. */
export function practiceCard(cx, r) {
  const c = byId(r.creature), on = r.state === 'running', known = r.right !== undefined && r.of
  return card(r.id, `${nameOf(c) || 'Practice'}: ${r.test}`, html`${whose({ sign: c ? creature(c, 24, { awake: on }) : sign('lab'), name: nameOf(c) || 'Practice', from: 'practises', right: on ? live(r.step.total ? `${r.step.done} of ${r.step.total}` : 'Begins') : chip('Needs you', 'need') })}
<h3 class="lcx-t">${r.test}</h3>${known ? nums(num('Right now', `${r.right} of ${r.of}`, r.before === undefined ? '' : than(r.right - r.before, 'before'), r.before !== undefined && r.right > r.before ? 'ok' : ''), r.goal ? num('Its goal', `${r.goal} of ${r.of}`, r.right >= r.goal ? 'reached' : `${r.goal - r.right} still missing`) : '') : ''}
${known ? segs(Array.from({ length: r.of }, (_, i) => (i < r.right ? 'ok' : '')), `${r.right} of ${r.of} right`) : ''}
${on ? r.step.say ? html`<p class="lcx-u"><span>${r.step.say}</span></p>` : '' : html`<p class="lcx-u"><span>It is over. You say what stays of it.</span></p>`}
<div class="k-acts"><a class="btn xs" href=${cx.href('train', { sub: r.id })}>${on ? 'Watch it' : 'Look, and decide'}</a></div>`, on ? '' : 'need')
}

// ---- tests
/** From so many points on somebody can do what a test asks, as on the page Tests. */
const CAN = 80
export function testCard(cx, r) {
  const on = r.state === 'running', rows = r.who.map((w, i) => ({ w, got: (r.cells[i] ?? []).filter(Boolean) })), n = r.tests.length, all = rows.filter((x) => x.got.length === n), names = rows.map((x) => x.w.name ?? 'No name')
  const more = names.length - 3, title = more > 0 ? `${names.slice(0, 3).join(', ')} and ${more} more` : names.join(', '), at = rows.findIndex((x) => x.got.length < n), what = n === 1 ? r.tests[0].name : `${n} tests`
  return card(r.id, `Tests: ${title}`, html`${whose({ sign: sign('check'), name: 'Tests', from: what, right: on ? live(r.step.total ? `${r.step.done} of ${r.step.total}` : 'Begins') : html`<small class="lcx-w">${ago(r.at)}</small>` })}
<h3 class="lcx-t">${title}</h3>
${all.length ? nums(all.slice(0, 3).map((x) => { const can = x.got.filter((c) => c.points >= CAN).length; return n === 1 ? num(x.w.name ?? 'No name', `${x.got[0].points} of 100`, can ? 'it can do this' : 'not good enough yet', can ? 'ok' : '') : num(x.w.name ?? 'No name', `${can} of ${n}`, 'tests it is good at') })) : ''}
${on ? html`<div>${segs(rows.map((x, i) => (x.got.length === n ? 'ok' : i === at ? 'go' : '')), `${all.length} of ${rows.length} are done`)}${under(`${all.length} of ${rows.length} are done`, 'copies take them')}</div>` : r.state === 'done' ? '' : html`<p class="lcx-u"><span>${r.why ?? 'It stopped before all were done.'}</span></p>`}
<div class="k-acts"><a class="btn xs" href=${cx.href('tests')}>${on ? 'Watch it' : 'Test by test'}</a></div>`)
}

// ---- a benchmark
const SAYS = { better: (a) => `${a.adds} points over the model alone, give or take ${Math.max(a.high - a.adds, a.adds - a.low)}`, worse: (a) => `${-a.adds} points under the model alone, give or take ${Math.max(a.high - a.adds, a.adds - a.low)}`, 'about the same': (a) => `No clear difference to the model alone, between ${a.low} and ${a.high} points` }
export function benchCard(cx, r) {
  const on = r.state === 'running', l = r.who.map((w, i) => ({ w, g: r.grades.who[i] })), top = l.filter((x) => x.g.all).sort((a, b) => (b.g.adds?.adds ?? -999) - (a.g.adds?.adds ?? -999) || b.g.all.points - a.g.all.points)[0], alone = r.grades.bare
  const c = top && byId(top.w.parents[0]?.creature), name = top?.w.name ?? 'No name', share = (g) => (g && g.of ? g.right / g.of : null)
  const rows = top ? r.parts.map((p, k) => ({ name: p.name, own: top.g.parts[k], alone: alone?.parts[k] ?? null })).filter((x) => x.own) : [], worse = rows.filter((x) => share(x.alone) !== null && share(x.own) < share(x.alone))
  return card(r.id, `Benchmark ${r.bench.name}`, html`${whose({ sign: c ? creature(c, 24, { awake: false }) : sign('star'), name: 'Benchmark', from: `${r.bench.name}, ${r.times === 1 ? 'taken once' : `taken ${r.times} times`}`, right: on ? live(r.step.total ? `${r.step.done} of ${r.step.total}` : 'Begins') : html`<small class="lcx-w">${ago(r.at)}</small>` })}
${top ? html`<div class="lcx-h"><h3>${name}, ${top.g.all.points} of 100</h3><p class=${TONE[top.g.adds?.word] ?? ''}>${top.g.adds ? SAYS[top.g.adds.word](top.g.adds) : 'The model did not take it alone, so nobody knows what it adds'}</p></div>` : html`<h3 class="lcx-t">${r.who.map((w) => w.name ?? 'No name').join(', ')}</h3>`}
${rows.length ? html`<ul class="lcx-p">${rows.slice(0, 6).map((x) => html`<li><span>${x.name}</span><b>${x.own.right} of ${x.own.of}</b>${x.alone ? html`<span>alone ${x.alone.right}</span>` : html`<span></span>`}<span class="lcx-l" aria-hidden="true"><i style=${`width:${share(x.own) * 100}%`}></i>${x.alone ? html`<u style=${`left:${Math.min(99, share(x.alone) * 100)}%`}></u>` : ''}</span></li>`)}</ul>${alone ? html`<p class="lcx-u"><span>The line is the model alone, on the same tasks.${worse.length ? ` ${worse.map((x) => x.name).join(', ')}: worse with ${name} than without.` : ''} Our own view of what is good.</span></p>` : ''}`
    : on ? html`<p class="lcx-u"><span>The first part is not done yet.</span></p>` : html`<p class="lcx-u"><span>${r.why ?? 'It stopped before a part was done.'}</span></p>`}
<div class="k-acts"><a class="btn xs" href=${cx.href('benchmarks')}>${on ? 'Watch it' : 'Task by task'}</a></div>`)
}

// ---- a goal that is bred for
/** A child has no body yet: a plain one, in a colour of its own. */
const body = (r, k, w) => creature((k.round ? null : byId(r.who[k.n]?.parents[0]?.creature)) ?? { id: 20 + k.n, alive: true, lifeId: 1 }, w, { awake: false })
export function breedCard(cx, r) {
  const on = r.state === 'running', done = r.kids.filter((k) => k.points !== null), top = (l) => l.reduce((a, b) => (!a || b.points > a.points ? b : a), null), olds = r.kids.filter((k) => !k.round), young = r.kids.filter((k) => k.round)
  const won = r.won === null ? null : r.kids.find((k) => k.n === r.won), best = won ?? top(done), child = won?.round ? won : top(young.filter((k) => k.points !== null)) ?? young[0], rounds = [...new Set(done.map((k) => k.round))].sort((a, b) => a - b).map((n) => top(done.filter((k) => k.round === n)).points), parent = top(olds.filter((k) => k.points !== null))
  const tried = olds.length > 0 && olds.every((k) => k.points !== null), now = (is) => (is && on ? 'go' : '')
  return card(r.id, `Breeding: ${r.goal}`, html`${whose({ sign: sign('M4 3c0 7 12 7 12 14M16 3c0 7-12 7-12 14M5.500 6h9M5.500 14h9'), name: 'Breeding', from: young.length ? young.length === 1 ? 'one child so far' : `${young.length} children so far` : 'the parents first', right: on ? live(r.step.total ? `${r.step.done} of ${r.step.total}` : 'Begins') : html`<small class="lcx-w">${ago(r.at)}</small>` })}
<div class="lcx-f" aria-hidden="true">${olds.slice(0, 2).map((k, i) => html`${i ? icon('plus', 18) : ''}${body(r, k, 46)}`)}${icon('next', 18)}${child ? body(r, child, 54) : html`<i></i>`}</div>
<h3 class="lcx-t">${r.goal}</h3>
${best ? nums(num(won ? 'Reached' : 'Best so far', `${best.points} of 100`, `${won ? 'you asked for' : 'your goal is'} ${r.want}`, won ? 'ok' : ''), child?.points != null && parent && child.points !== parent.points ? num(child.points > parent.points ? 'Over its parents' : 'Under its parents', `${Math.abs(child.points - parent.points)}`, `points, the best parent has ${parent.points}`, child.points > parent.points ? 'ok' : 'need') : '') : ''}
${rounds.length > 1 ? html`<div>${curve2(rounds, { than: rounds.map(() => r.want), top: 100, height: 64, label: `The best of each generation: ${rounds.join(', ')}. Your goal: ${r.want}` })}${under('parents', html`dashed: your goal<b>generation ${rounds.length - 1}</b>`)}</div>` : ''}
${steps([{ name: 'Parents', state: tried ? 'ok' : now(true) }, { name: 'Children', state: won ? 'ok' : now(tried) }, { name: 'Goal', state: won ? 'ok' : '' }])}
${on ? '' : won ? '' : html`<p class="lcx-u"><span>${r.why ?? 'It stopped before one was good enough. Nothing is lost.'}</span></p>`}
<div class="k-acts">${won?.round ? html`<a class="btn xs" href=${cx.href('newborn', { sub: ['trial', r.id, won.n] })}>Wake the best one</a>` : ''}<a class="btn xs" href=${cx.href('lab', { sub: r.id })}>${on ? 'Watch it' : 'All generations'}</a></div>`)
}

// ---- an experiment
/** `r`: one of the list, or all there is to it. Only a task has sides that can be drawn. */
export function experimentCard(cx, r) {
  const over = ['done', 'stopped', 'failed'].includes(r.state), sides = r.kind === 'task' ? r.sides : null, rounds = (r.rounds ?? []).filter((x) => x.sides?.some((s) => s.said)), met = sides && r.compared?.rows.length ? [0, 1].map((i) => r.compared.rows.filter((x) => x.met[i] === 'yes').length) : null
  const word = r.kind === 'village' ? 'Day' : 'Round', to = cx.href(r.kind === 'village' ? 'village' : 'experiments', { sub: String(r.id) }), state = r.state === 'checking' ? 'Compares both' : r.state === 'waiting' ? 'Waits' : r.day ? `${word} ${r.day}, at most ${r.days}` : 'Begins'
  return card(`x${r.id}`, `Experiment: ${r.question}`, html`${whose({ sign: sign('eye'), name: r.kind === 'village' ? 'Village' : 'Experiment', from: r.no > 1 ? `run ${r.no}` : over ? 'with copies' : '', right: over ? html`<small class="lcx-w">${ago(r.endedAt ?? r.madeAt)}</small>` : r.state === 'waiting' || r.held ? chip(r.held ? 'Held' : 'Waits') : live(state) })}
<h3 class="lcx-t">${r.question}</h3>
${sides ? nums(sides.map((s, i) => (met ? num(`${'AB'[i]}, ${s.name}`, `${met[i]} of ${r.compared.rows.length}`, r.better === i ? 'what you asked for, better' : 'what you asked for', r.better === i ? 'ok' : '') : num(`${'AB'[i]}, ${s.name}`, `${s.messages}`, s.messages === 1 ? 'message' : 'messages')))) : ''}
${sides && rounds.length ? html`<div>${bars(rounds.flatMap((x) => [{ value: x.sides[0].said, state: 'calm' }, { value: x.sides[1].said }]), { height: 40, label: rounds.map((x) => `Round ${x.round}: A ${x.sides[0].said}, B ${x.sides[1].said} messages`).join('. ') })}${under('grey: A, blue: B', 'messages in each round')}</div>`
    : r.days && r.day ? segs(Array.from({ length: r.days }, (_, i) => (i + 1 < r.day || over ? 'ok' : i + 1 === r.day ? 'go' : '')), `${word} ${r.day} of ${r.days}`) : ''}
${r.held || r.line || r.why ? html`<p class="lcx-u lcx-z"><span>${r.held ?? (r.state === 'failed' ? r.why : r.line) ?? ''}</span></p>` : ''}
<div class="k-acts"><a class="btn xs" href=${to}>${over ? 'What came of it' : 'Watch it'}</a></div>`)
}
