// Breeding towards a goal: who is needed, the plan for it, and one generation after the other until one is good enough.
import { get, post } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, nameOf } from '../lib/house.js'
import { jarPic, usd } from '../lib/jar.js'
import { bar, empty } from '../lib/parts.js'
import { did, icon, isPhone, pick } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { anew, around, begin, brainOf, brainPick, brains, coming, glass, head, here, labPage, noBrain, note, paced, turned } from './lab-parts.js'

const HOUR = 3_600_000, WANT = 90, JARS = [{ v: 2, name: 'Small', y: 34 }, { v: 5, name: 'Medium', y: 24 }, { v: 10, name: 'Large', y: 10 }]
/** Generations: as many as the money lasts for; where nothing costs money, so many. */
const MANY = 20, FREE = 4
const EXAMPLES = ['Someone who checks every fact twice', 'A calm writer for my newsletter', 'A cheerful host for a group']
const newest = (l) => [...l].sort((a, b) => b.at - a.at)
const nth = (n) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
const kidName = (k) => (k.round ? `No. ${k.n}` : k.name ?? 'No name')
/** A child has no body yet: a plain one, in a colour of its own. */
const looks = (r, k, w, o = {}) => { const c = k.round ? null : byId(r.who[k.n]?.parents[0]?.creature); return creature(c ?? { id: 20 + k.n, alive: true, lifeId: 1 }, w, { awake: false, ...o }) }

export default {
  css: true, around: around('lab'), every: 1500, turn: turned,
  load: (cx) => paced(cx, async () => {
    const isNew = cx.sub[0] === 'new', [{ runs, tests }, models] = await Promise.all([get('/trials', cx.signal), cx.data?.models ?? brains(cx.signal)])
    const breeds = newest(runs.filter((r) => r.kind === 'breed')), plans = newest(runs.filter((r) => r.kind === 'plan')), writes = runs.filter((r) => r.kind === 'write')
    const id = isNew ? cx.state.plan ?? (plans[0] && plans[0].at > Math.max(Date.now() - HOUR, breeds[0]?.at ?? 0) && !cx.state.anew ? plans[0].id : null) : breeds.find((r) => r.id === cx.sub[0])?.id ?? breeds[0]?.id
    return { tests, models, breeds, writes, run: id ? (await get(`/trials/${id}`, cx.signal)).run : null }
  }, (d) => d.run?.state === 'running' || d.writes.some((r) => r.state === 'running')),
  view(cx) { return cx.sub[0] === 'new' ? labPage(cx, 'lab', cx.data ? asking(cx, cx.data) : coming(), null, { deep: true }) : !cx.data ? labPage(cx, 'lab', coming()) : cx.data.run ? breeding(cx, cx.data.run, cx.data) : nothing(cx) },
  drawn(cx) { if (cx.sub[0] === 'new' && cx.data) follow(cx) },
}

const nothing = (cx) => labPage(cx, 'lab', [head({ over: 'Breed', title: 'Make a better one', line: 'Say who you need. The best two have children, all of them take the same tests, and the best of those have children again.' }),
  here().length > 1 ? empty('Nothing was bred yet', 'You say in your words what a good one can do. The lab looks for it, and the ones you have stay as they are.', html`<a class="btn pri" href=${cx.href('lab', { sub: 'new' })}>Say who you need</a>`)
    : empty('It takes two', 'Wake one more first. A life that is over, or a file of one, can be a parent too.', html`<div class="tg lb-o"><a class="btn pri" href=${cx.href('birth')}>Wake one more</a><a class="btn" href=${cx.href('lab', { sub: 'new' })}>Say who you need</a></div>`)])

// ---- the generations
function breeding(cx, r, { breeds }) {
  const st = cx.state, on = r.state === 'running', done = r.kids.filter((k) => k.points !== null), best = done.reduce((a, b) => (!a || b.points > a.points ? b : a), null)
  const won = r.won === null ? null : r.kids.find((k) => k.n === r.won), at = r.kids.find((k) => k.n === st.kid) ?? won ?? best ?? r.kids[0], last = Math.max(0, ...r.kids.map((k) => k.round)), open = r.kids.length - done.length
  // the parents, and the last four generations after them
  const rounds = [0, ...Array.from({ length: Math.max(4, Math.min(4, last)) }, (_, i) => Math.max(0, last - 4) + i + 1)], lo = Math.min(40, ...done.map((k) => k.points - 6)), x = (n) => 11 + rounds.indexOf(n) * 19.5, y = (p) => 88 - ((p - lo) / (100 - lo)) * 78
  const seen = done.filter((k) => rounds.includes(k.round)), top = new Map(); for (const k of seen) if (!top.has(k.round) || k.points > top.get(k.round).points) top.set(k.round, k)
  const line = [...top.values()].filter((k) => k.round).sort((a, b) => a.round - b.round).flatMap((k, i, l) => (i ? [l[i - 1]] : seen.filter((p) => p.round === 0)).map((e) => { const a = x(e.round), b = x(k.round), m = (a + b) / 2; return `M${a} ${y(e.points)}C${m} ${y(e.points)} ${m} ${y(k.points)} ${b} ${y(k.points)}` })).join('')
  // whoever would stand on somebody else goes aside: the best of each round first, then the others
  const px = ((isPhone() ? 380 : 430) * 0.78) / (100 - lo), wide = (k) => (k.round === 0 || top.get(k.round) === k ? (isPhone() ? 22 : 30) : 8), placed = []
  for (const k of [...seen].sort((a, b) => wide(b) - wide(a) || b.points - a.points)) {
    const w = wide(k), free = (dx) => placed.every((o) => o.k.round !== k.round || Math.abs(o.dx - dx) >= w + wide(o.k) || Math.abs(o.k.points - k.points) * px >= w + wide(o.k) + (w > 8 && wide(o.k) > 8 ? 16 : 2))
    placed.push({ k, dx: (w > 8 ? [0, 1, 2, 3, 4] : [0, 2, -2, 3, -3, 4, -4]).map((n) => n * (w > 8 ? 17 : 10)).find(free) ?? 0 })
  }
  const aside = (k) => placed.find((o) => o.k === k).dx
  const left = r.most === null ? null : Math.max(0, r.most - r.spent)
  const more = async (e, b) => { const most = left !== null && left < 0.5 ? Math.ceil((r.spent + 2) * 100) / 100 : null; if (await begin(b, `/trials/${r.id}/more`, { rounds: 1, ...(most === null ? {} : { most }) }, 'Breed the next ones')) void anew(cx) }
  const says = won ? `${kidName(won)} reached ${won.points} of 100. That is what you asked for.` : best ? `The best so far has ${best.points} of 100.` : on ? 'The parents take the tests first.' : 'Nobody has taken the tests yet.'
  const content = [
    head({ over: 'Breeding for', title: r.goal, line: 'Each time, the best two have children. All of them take the same tests.', right: html`${breeds.length > 1 ? pick({ value: r.id, label: 'Which goal', options: breeds.slice(0, 30).map((b) => ({ value: b.id, label: b.title.slice(0, 60) })), onchange: (id) => cx.go('lab', { sub: id }), style: 'max-width:200px' }) : ''}<a class="btn" href=${cx.href('lab', { sub: 'new' })}>New goal</a>` }),
    glass(html`<svg aria-hidden="true" class="lb-ln" viewBox="0 0 100 100" preserveAspectRatio="none"><path d=${line || 'M0 0'} fill="none" stroke="var(--acc)" stroke-width="4" stroke-linecap="round" vector-effect="non-scaling-stroke"></path></svg><span class="lb-g" style=${`top:${y(r.want)}%`}><b>Your goal: ${r.want} of 100</b></span>${rounds.map((n, i) => html`<span class="lb-x" style=${`left:${11 + i * 19.5}%`}>${n ? isPhone() || i > 1 ? nth(n) : `${nth(n)} children` : 'Parents'}</span>`)}
      ${seen.map((k) => { const big = k.round === 0 || top.get(k.round) === k; return html`<button type="button" class="lb-k" key=${k.n} aria-pressed=${String(k === at)} aria-label=${`${kidName(k)}, ${k.round ? `${nth(k.round)} children` : 'parent'}, ${k.points} of 100`} onclick=${() => cx.set({ kid: k.n })} style=${`left:calc(${x(k.round)}% + ${aside(k)}px);top:${y(k.points)}%`}>${big ? html`<span class="lb-c">${looks(r, k, isPhone() ? 40 : 54)}</span><b>${k.points}</b>` : html`<span class="lb-d"></span>`}</button>` })}`, { height: isPhone() ? 380 : 430, label: 'The generations, and how good each is' }),
    html`<div class="lb-s"><p role="status"><b>${says}</b><span class="sm">${left === null ? '' : html`<span class="jmi" role="img" aria-label=${`${usd(Math.round(r.spent * 100) / 100)} of ${usd(r.most)} were used for this goal`} data-tip=${`${usd(Math.round(r.spent * 100) / 100)} of ${usd(r.most)} were used for this goal`}>${jarPic(left / r.most, 0, 20)}</span> `}${on ? `${r.step.say}${open ? ` ${open} still wait for their result.` : ''}` : r.state === 'failed' ? `It could not go on. ${r.why ?? ''}` : r.state === 'stopped' ? `Stopped. Nothing is lost. ${r.why ?? ''}` : ''} ${r.kids.length} tried.${best ? ` Give or take ${best.give} points.` : ''} All of them are copies: nobody is woken for it.</span></p>${on ? html`<button type="button" class="btn" onclick=${() => did(() => post(`/trials/${r.id}/stop`), 'Stopped. Nothing is lost.').then(() => anew(cx))}>Stop it</button>` : won ? won.round ? html`<a class="btn pri lbg" href=${cx.href('newborn', { sub: ['trial', r.id, won.n] })}>Wake the best one</a>` : '' : html`<button type="button" class="btn pri lbg" onclick=${more}>Breed the next ones</button>`}</div>`,
  ]
  const parents = at.from?.map((n) => kidName(r.kids.find((k) => k.n === n))).join(' and ')
  const side = html`<section aria-live="polite" aria-label="The one you picked"><div class="lb-h">${looks(r, at, 84)}<div><h2>${kidName(at)}</h2><p class="sm">${at.round ? `${nth(at.round)} children, from ${parents}` : 'Parent'}</p></div><b>${at.points ?? '–'}</b></div>
    ${at.thought ? html`<p class="lb-t sf">“${at.thought}”</p><p class="sm">A thought of its own, which neither parent had.</p>` : at.round ? html`<p class="sm lb-t">Only what its parents had, mixed anew.</p>` : ''}
    <div class="lb-b">${r.tests.map((t, i) => html`<div><span>${t.name}</span><b>${at.cells[i] ? `${at.cells[i].points}` : 'Not yet'}</b>${bar((at.cells[i]?.points ?? 0) / 100)}</div>`)}</div>
    ${at.again?.some(Boolean) ? html`<p class="sm">With other tasks of the same kind: ${at.again.filter(Boolean).map((c) => c.points).join(', ')}.</p>` : ''}
    ${at.round ? html`<a class=${`btn lb-w ${won === at ? 'pri' : ''}`} href=${cx.href('newborn', { sub: ['trial', r.id, at.n] })}>Wake this one</a>` : ''}<div class="lb-m"><a class="tx" href=${cx.href('mix', { sub: ['new', ...(at.round ? [] : [r.who[at.n]?.parents[0]?.creature].filter((c) => byId(c)?.alive))] })}>Mix by hand</a>${at.round ? html`<a class="tx" href=${`/api/trials/${r.id}/${at.n}/file`} download>Give it away</a>` : ''}</div></section>`
  return labPage(cx, 'lab', content, side)
}

// ---- a new goal
/** What was written or planned meanwhile is taken over. */
function follow(cx) {
  const st = cx.state, { run, writes } = cx.data
  if (run?.kind === 'plan' && run.state !== 'running' && st.took !== run.id) {
    const p = run.plan
    cx.set({ took: run.id, plan: run.id, goal: st.goal ?? run.goal, ...(p ? { a: p.a, b: p.b, names: p.names, why: p.why, tests: p.tests.slice(0, 6), wishes: p.wishes ?? [] } : { a: null, b: null, why: null, tests: cx.data.tests.slice(0, 3).map((t) => t.id), wishes: [], failed: run.why ?? 'No plan came of it.' }) })
  }
  const w = st.wrote && writes.find((r) => r.id === st.wrote)
  if (w && w.state !== 'running') {
    st.wrote = null
    if (w.state !== 'done') cx.set({ failed: w.why ?? 'The test could not be written.' })
    else get(`/trials/${w.id}`, cx.signal).then(({ run: r }) => cx.set({ tests: [...(st.tests ?? []), r.test].slice(0, 6) }), () => {})
  }
}
const keyOf = (w) => (w ? 'creature' in w ? `c ${w.creature} ${w.life ?? ''}` : 'genome' in w ? `g ${w.genome}` : `t ${w.trial} ${w.child}` : '')

function asking(cx, { tests, models, run }) {
  const st = cx.state, all = here(), goal = st.goal ?? run?.goal ?? '', thinking = run?.kind === 'plan' && run.state === 'running', planned = st.took && !thinking && !st.edit
  const brain = models.find((m) => m.id === brainOf(models)), free = brain?.money === null, most = st.most ?? 5, chosen = (st.tests ?? []).map((id) => tests.find((t) => t.id === id)).filter(Boolean)
  const plan = async (e, f) => { e?.preventDefault(); if (!goal.trim()) return; const r = await begin(f.closest('form,section').querySelector('button'), '/trials', { kind: 'plan', model: brainOf(models), goal: goal.trim() }, 'Make a plan'); if (r) { cx.set({ plan: r.run.id, edit: false, failed: null }); void anew(cx) } }
  const write = async (b, wish) => { const r = await begin(b, '/trials', { kind: 'write', model: brainOf(models), wish }, 'Write the test'); if (r) { cx.set({ wrote: r.run.id, wish, word: '', wishes: (st.wishes ?? []).filter((w) => w !== wish) }); void anew(cx) } }
  const start = async (e, b) => {
    const r = await begin(b, '/trials', { kind: 'breed', model: brainOf(models), goal: goal.trim(), a: st.a, b: st.b, tests: st.tests, want: WANT, children: st.children ?? 5, rounds: free ? FREE : MANY, ...(free ? {} : { most }) }, 'Start breeding', free ? null : most)
    if (r) cx.go('lab', { sub: r.run.id })
  }
  // who can be a parent: whom the plan named, and everybody who lives here
  const who = [...[st.a, st.b].map((w, i) => (w ? { value: keyOf(w), label: st.names?.[i] ?? 'Somebody', w } : null)), ...all.map((c) => ({ value: keyOf({ creature: c.id }), label: nameOf(c), w: { creature: c.id } }))].filter((x, i, l) => x && l.findIndex((o) => o?.value === x.value) === i)
  const parent = (k, i, label) => pick({ value: keyOf(st[k]), label, options: [...(st[k] ? [] : [{ value: '', label: 'Choose one' }]), ...who], onchange: (v) => { const p = who.find((o) => o.value === v), names = [...(st.names ?? ['', ''])]; names[i] = p.label; cx.set({ [k]: p.w, names, why: null }) } })
  const face = (w) => (w && 'creature' in w && byId(w.creature) ? creature(byId(w.creature), 72, { awake: true }) : creature({ id: 9, alive: true, lifeId: 1 }, 72, { awake: false }))
  const same = keyOf(st.a) === keyOf(st.b), ready = st.a && st.b && !same && chosen.length > 0 && models.length > 0 && goal.trim()
  return [
    html`<form class="lb-q" onsubmit=${plan}><a class="tx lbk" href=${cx.href('lab')}>${icon('back', 18)}Breed</a><h2><label for="lbq">Who do you need?</label></h2><div><input id="lbq" class="fd" maxlength="300" value=${goal} oninput=${(e, i) => cx.set({ goal: i.value, edit: true })} placeholder=${EXAMPLES[0]}><button type="submit" class="btn pri" ?disabled=${!goal.trim() || thinking || !models.length || all.length < 1}>${icon('star', 18)}Make a plan</button></div>${goal.trim() ? '' : html`<div class="tg"><span class="sm">Or</span>${EXAMPLES.map((t) => html`<button type="button" class="ch lb-e" onclick=${() => cx.set({ goal: t, edit: true })}>${t}</button>`)}</div>`}</form>`,
    models.length ? brainPick(models, cx.draw) : noBrain(),
    st.failed ? note(html`${st.failed} You can choose for yourself.`, html`<button type="button" class="tx" onclick=${() => cx.set({ failed: null })}>All right</button>`, true) : '',
    thinking ? html`<div class="lb-tk"><span class="live">${creature({ id: 5, alive: true, lifeId: 1 }, 84, { awake: true })}</span><p role="status" class="sf">All genes are looked through</p></div>` : '',
    planned ? html`<div class="lb-2"><section class="bx"><p class="sm">${st.why ? 'It would start with' : 'Start with'}</p><div class="lb-p">${face(st.a)}${face(st.b)}<b>${st.names?.[0] || '…'} and ${st.names?.[1] || '…'}</b></div>${st.why ? html`<p class="sf lb-y">${st.why}</p>` : ''}<div class="tg">${parent('a', 0, 'The first parent')}${parent('b', 1, 'The second parent')}</div>${same && st.a ? html`<p class="sm">Take two different ones.</p>` : ''}<button type="button" class="tx" onclick=${(e, b) => plan(null, b)}>Suggest two others</button></section>
      <section class="bx"><h3 class="lab">How we know that it is good</h3>${chosen.map((t) => html`<div class="lb-r" key=${t.id}><span>${t.name}</span><button type="button" aria-label=${`Take out: ${t.name}`} onclick=${() => cx.set({ tests: st.tests.filter((id) => id !== t.id) })}>${icon('close', 18)}</button></div>`)}${st.wrote ? html`<p class="lb-r sm" role="status">Ten tasks are being written for “${st.wish}”.</p>` : ''}${chosen.some((t) => t.work) ? html`<p class="sm">${chosen.filter((t) => t.work).map((t) => `“${t.name}”`).join(' and ')} is real work: a copy lives for each task, so it takes far longer and costs more.</p>` : ''}
        ${chosen.length < 6 ? html`${tests.some((t) => t.more >= 3 && !st.tests.includes(t.id)) ? html`<div class="lb-r">${pick({ value: '', label: 'Add a test', options: [{ value: '', label: 'Add a test' }, ...tests.filter((t) => t.more >= 3 && !st.tests.includes(t.id)).map((t) => ({ value: t.id, label: t.name }))], onchange: (id) => cx.set({ tests: [...st.tests, id] }) })}</div>` : ''}${st.wrote ? '' : html`${(st.wishes ?? []).map((w) => html`<div class="lb-r"><span>${w}</span><button type="button" class="tx" onclick=${(e, b) => write(b, w)}>Write it</button></div>`)}<form class="lb-a" onsubmit=${(e, f) => { e.preventDefault(); if (st.word?.trim()) void write(f.querySelector('button'), st.word.trim()) }}><label class="vh" for="lbt">One more test</label><input id="lbt" class="fd" maxlength="300" placeholder="Or one in your words" value=${st.word ?? ''} oninput=${(e, i) => cx.set({ word: i.value })}><button type="submit" class="btn" ?disabled=${!st.word?.trim()}>Add</button></form>`}` : html`<p class="sm">Six tests are the most.</p>`}</section></div>
    <div class="lb-f"><div class="tg"><span>In each generation</span>${pick({ value: st.children ?? 5, label: 'In each generation', options: [3, 5, 8].map((n) => ({ value: n, label: `${n} children` })), onchange: (v) => cx.set({ children: Number(v) }) })}</div>
      ${free ? '' : html`<div class="tg"><span>Spend at most</span><span class="jpk" role="group" aria-label="How much it may use">${JARS.map((j) => html`<button type="button" data-jv=${j.v} aria-pressed=${String(j.v === most)} aria-label=${`${j.name}, at most ${usd(j.v)}`} onclick=${() => cx.set({ most: j.v })}>${jarPic(j.v / 11, 0, 26 + j.v)}${j.name}</button>`)}</span><span class="lb-m2" role="status">at most ${usd(most)}</span></div>`}
      <button type="button" class="btn pri lbg" ?disabled=${!ready} onclick=${start}>Start breeding</button></div>
    <p class="sm">${brain?.plan ? 'It uses your Claude plan. ' : brain?.provider === 'chatgpt' ? 'It uses your ChatGPT plan. ' : free ? 'It thinks on this computer, so it costs nothing. ' : ''}It stops when one reaches ${WANT} of 100, ${free ? `or after ${FREE} generations` : 'or when the money is used'}. The parents stay as they are.</p>` : '',
  ]
}
