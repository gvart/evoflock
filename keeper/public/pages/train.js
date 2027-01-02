// Get better at one thing: what to practise, how it goes while it goes, and what of it may stay.
import { get, of, post, put } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { isFar } from '../lib/from-afar.js'
import { byId, nameOf, refresh } from '../lib/house.js'
import { empty } from '../lib/parts.js'
import { when } from '../lib/time.js'
import { ask, did, icon } from '../lib/ui.js'
import { html, raw } from '../lib/view.js'
import { anew, around, begin, brainOf, brainPick, brains, coming, head, here, labPage, lamps, noBrain, note, paced, soon, turned } from './lab-parts.js'
import { whos } from './who-pick.js'

const HILLS = raw('<svg aria-hidden="true" class="tr-hl" viewBox="0 0 100 40" preserveAspectRatio="none"><path d="M0 14Q22 2 46 12T100 8V40H0z" fill="rgb(38,34,70)"></path><path d="M0 24Q30 14 58 22T100 20V40H0z" fill="rgb(24,24,48)"></path></svg>')
/** So often it gets new habits and tries again, when its goal is not reached before. */
const ROUNDS = 5
/** The lock of the one that would practise; asked once. */
function lockOf(cx, me) {
  const l = (cx.state.locks ??= {})
  if (!(me.id in l)) { l[me.id] = null; of(me.id).get('/now', cx.signal).then((n) => { if (n.lock) { l[me.id] = n.lock; cx.draw() } }, () => { delete l[me.id] }) }
  return l[me.id]
}
const HELPER = { id: 5, alive: true, lifeId: 1 }
const helper = (w) => creature(HELPER, w, { awake: true })
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
/** How many tasks a test has, in words. */
const many = (n) => WORDS[n] ?? `${n}`
/** So many tasks beside those that count it takes to practise. */
const PRACTICE = 3
const isRun = (cx) => /^[a-f0-9]{12}$/.test(cx.sub[0] ?? '')
const nm = (r) => nameOf(byId(r.creature ?? r.of?.[0])) || r.who?.[0]?.name || 'It'
const newest = (l) => [...l].sort((a, b) => b.at - a.at)

export default {
  css: true, around: around('train'), every: 1500, turn: turned,
  load: (cx) => paced(cx, async () => {
    if (isRun(cx)) return { run: (await get(`/trials/${cx.sub[0]}`, cx.signal)).run }
    const had = cx.data?.full ?? new Map(), [{ runs, tests: all }, models, shown] = await Promise.all([get('/trials', cx.signal), cx.data?.models ?? brains(cx.signal), cx.data?.shown ?? get('/trials/progress', cx.signal).catch(() => null)]), tests = all.filter((t) => t.more >= PRACTICE)
    // the last answers of each, so that it can be said how good it is today
    const full = new Map(await Promise.all(newest(runs.filter((r) => r.kind === 'test' && r.state !== 'running')).slice(0, 8).map(async (r) => [r.id, had.get(r.id) ?? (await get(`/trials/${r.id}`, cx.signal)).run])))
    return { tests, models, shown, full, trains: newest(runs.filter((r) => r.kind === 'train')), writes: newest(runs.filter((r) => r.kind === 'write')) }
  }, (d) => (d.run ? d.run.state === 'running' : [...d.trains, ...d.writes].some((r) => r.state === 'running'))),
  view(cx) { return !cx.data ? labPage(cx, 'train', coming(), null, { deep: isRun(cx) }) : cx.data.run ? running(cx, cx.data.run) : choosing(cx, cx.data) },
  drawn(cx) {
    written(cx)
    howLong(cx)
    const id = cx.state.want
    if (!id || cx.state.asks?.[id]) return
    cx.state.asks = { ...cx.state.asks, [id]: [] }
    get(`/trials/tests/${id}`, cx.signal).then((r) => { cx.state.asks[id] = r.test.tasks.map((t) => t.ask); cx.draw() }, () => { delete cx.state.asks[id] })
  },
}

/** Ten tasks in the person's own words are there: they are chosen, and shown before anything starts. */
function written(cx) {
  const r = cx.state.wrote && cx.data?.writes?.find((x) => x.id === cx.state.wrote)
  if (!r || r.state === 'running') return
  cx.state.wrote = null
  if (r.state !== 'done') return cx.set({ failed: r.why ?? 'The tasks could not be written.' })
  get(`/trials/${r.id}`, cx.signal).then(({ run }) => cx.set({ words: '', test: run.test, own: false, open: true }), () => {})
}

/** Asks how long what is chosen would take; asking starts nothing. */
function howLong(cx) {
  const b = cx.state.plan, key = b && JSON.stringify(b)
  if (!key || cx.state.took?.[key] !== undefined) return
  cx.state.took = { ...cx.state.took, [key]: null }
  post('/trials', b).then((r) => { if (cx.signal.aborted || !cx.state.took) return; cx.state.took[key] = r.estimate.time ?? null; cx.draw() }, () => {})
}
/** In words; `usual`: that model has not done it here before, so it is a guess. */
function lasts(t) {
  if (!t) return ''
  const h = t.most >= 90, to = (n) => Math.max(1, Math.round(h ? n / 60 : n)), a = to(t.least), b = to(t.most), unit = h ? (b === 1 ? 'hour' : 'hours') : b === 1 ? 'minute' : 'minutes'
  return `${t.from === 'usual' ? 'Usually' : 'About'} ${a === b ? a : `${a} to ${b}`} ${unit}. `
}

// ---- what to practise
/** The newest answers of one in one test, and how many were right; null when it never took it. */
function lastOf(full, c, test) {
  for (const r of newest([...full.values()])) {
    const i = r.who.findIndex((w) => w.key === `c ${c.id} ${c.lifeId} now`), k = r.tests.findIndex((t) => t.id === test.id), cell = r.cells[i]?.[k]
    if (cell) return { right: cell.right ?? cell.scores.filter((s) => s >= 0.7).length, of: cell.scores.length, cell }
  }
  return null
}
/** A small picture for each of the app's own tests, by the first word of its id. */
const dashes = (right, of) => html`<span class="tr-ds"><span aria-hidden="true">${Array.from({ length: of }, (_, i) => html`<i class=${i < right ? 'y' : ''}></i>`)}</span><b>${right} of ${of}</b></span>`

function choosing(cx, { tests, models, shown, full, trains }) {
  const all = here(), st = cx.state, far = cx.sub[0] === 'new' && isFar(cx.sub[1]) ? byId(cx.sub[1]) : null
  if (!all.length) return labPage(cx, 'train', [head({ title: 'What should it get better at?' }), empty('Nobody lives here yet', 'As soon as somebody does, it can practise here.', html`<a class="btn pri" href=${cx.href('birth')}>Wake the first one</a>`)])
  const me = all.find((c) => String(c.id) === String(st.who ?? (cx.sub[0] === 'new' ? cx.sub[1] : cx.creature?.id))) ?? all[0], name = nameOf(me)
  const wrote = !!st.wrote, words = st.words ?? ''
  const test = words.trim() ? null : tests.find((t) => t.id === (st.test ?? (cx.sub[0] === 'new' ? cx.sub[2] : null))) ?? tests[0], of = test?.tasks ?? 10, goal = Math.min(st.goal ?? Math.ceil(of * 0.9), of), asked = shown?.progress?.find((p) => p.creature === me.id)?.jobs?.changed ?? []
  const last = test && lastOf(full, me, test), asks = st.asks?.[test?.id] ?? [], miss = last ? last.cell.scores.findIndex((s, i) => s !== null && s < 0.7 && last.cell.said[i]) : -1
  st.want = test?.id
  const go = trains.filter((r) => r.state === 'running'), waits = trains.filter((r) => r.waits), later = trains.filter((r) => r.state === 'planned')
  const body = () => ({ kind: 'train', model: brainOf(models), who: { creature: me.id }, test: test.id, goal, rounds: ROUNDS })
  st.plan = test && models.length ? body() : null
  const time = st.plan && st.took?.[JSON.stringify(st.plan)]
  const start = async (e, b) => {
    if (words.trim()) { const r = await begin(b, '/trials', { kind: 'write', model: brainOf(models), wish: words.trim() }, 'Write the tasks'); if (r) { cx.set({ wrote: r.run.id }); void anew(cx) } return }
    const r = await begin(b, '/trials', body(), 'Start practising')
    if (r) cx.go('train', { sub: r.run.id })
  }
  const tonight = async (e, b) => { const r = await begin(b, '/trials', { ...body(), when: 'tonight' }, 'Do it tonight'); if (r) cx.go('train', { sub: r.run.id }) }
  const own = st.own || !!words.trim(), many10 = many(of), tile = (key, on, name, below, press) => html`<button type="button" key=${key} aria-pressed=${String(on)} onclick=${press}><b>${name}</b>${below}</button>`
  return labPage(cx, 'train', [
    far ? note(html`<b>${nameOf(far)}</b> lives on another computer, so only a copy of it can practise here.`, html`<a class="btn" href=${cx.href('practice', { c: far.id })}>Take a copy</a>`) : '',
    whos({ at: st, one: true, label: 'Who practises', items: all.map((c) => ({ value: c.id, name: nameOf(c), pic: (w) => creature(c, w, { awake: true }), sub: test && lastOf(full, c, test) ? `${lastOf(full, c, test).right} of ${lastOf(full, c, test).of}` : '' })), on: (id) => id === me.id, onpick: (id) => cx.set({ who: id }), redraw: cx.draw }),
    models.length ? '' : noBrain(),
    lockOf(cx, me) ? note(html`<b>${name} is locked,</b> so it can practise but keep nothing of it until you unlock it.`, html`<a class="btn" href=${cx.href('versions', { c: me.id })}>Unlock it</a>`, true) : '',
    go.map((r) => note(html`<b>${nm(r)}</b> is practising right now: ${r.test}.`, html`<a class="btn" href=${cx.href('train', { sub: r.id })}>Watch</a>`)),
    later.map((r) => note(html`<b>${nm(r)}</b> will practise ${soon(r.when)}: ${r.test}.${r.why ? ` ${r.why}` : ''}`, html`<a class="btn" href=${cx.href('train', { sub: r.id })}>Look at it</a>`)),
    waits.map((r) => note(html`<b>${nm(r)} has practised.</b> You haven’t said yet if it may keep it.`, html`<a class="btn" href=${cx.href('train', { sub: r.id })}>Look at it</a>`)),
    st.failed ? note(st.failed, html`<button type="button" class="tx" onclick=${() => cx.set({ failed: null })}>All right</button>`, true) : '',
    html`<h2 class="tr-ti">What should ${name} get better at?</h2>`,
    html`<div class="tr-sk">${tests.map((t) => { const l = lastOf(full, me, t); return tile(t.id, t === test && !own, t.name, l ? dashes(l.right, l.of) : html`<span class="tr-ds sm">Not tried yet</span>`, () => cx.set({ test: t.id, words: '', own: false, open: false })) })}${tile('own', own, 'Something else', html`<span class="tr-ds sm">In your own words</span>`, () => { cx.set({ own: true }); cx.el.querySelector('#tro')?.focus() })}</div>`,
    own ? html`<div class="tr-ow"><label class="vh" for="tro">Say it in your words</label><input id="tro" class="fd tr-o" maxlength="300" value=${words} oninput=${(e, i) => cx.set({ words: i.value })} placeholder="Write shorter mails"><p class="sm" role="status">${!words.trim() ? 'Ten small tasks are written for it. You see them before anything starts.' : wrote ? `Ten small tasks for “${words.trim()}” are being written.` : `First ten small tasks are written for “${words.trim()}”. You see them before anything starts.`}</p></div>` : '',
    html`<div class="tr-go"><button type="button" class="btn pri lbg" ?disabled=${!models.length || wrote || (own && !words.trim())} onclick=${start}>${own ? wrote ? 'Writing ten tasks' : 'Write the ten tasks' : 'Start practising'}</button>${own ? '' : html`<button type="button" class="btn" aria-expanded=${String(!!st.how)} onclick=${() => cx.set({ how: !st.how })}>Change</button><button type="button" class="btn" aria-expanded=${String(!!st.open)} onclick=${() => cx.set({ open: !st.open })}>See the tasks</button>`}</div>${own ? '' : html`<p class="sm tr-ln_">Until ${goal} of ${of} are right. ${lasts(time)}You can leave, it goes on.</p>`}`,
    !own && st.how ? html`<div class="tr-2 tr-hw"><section><h3 class="tr-h">Stop when ${goal} of ${of} are right</h3><div class="tr-gl" role="group" aria-label=${`How many of ${many10} tasks must be right`}>${Array.from({ length: of }, (_, i) => html`<button type="button" class=${last && i < last.right ? 'y' : i < goal ? 'g' : ''} aria-pressed=${String(i + 1 === goal)} aria-label=${`${i + 1} of ${of}`} onclick=${() => cx.set({ goal: i + 1 })}><i>${i + 1}</i></button>`)}</div>${last ? html`<p class="sm">Today ${last.right} of ${last.of}</p>` : ''}${asked.length ? html`<p class="sm">In its jobs you asked for: ${asked.slice(0, 2).map((x) => `“${x}”`).join(', ')}. The helper knows this.</p>` : ''}</section><section>${brainPick(models, cx.draw)}<button type="button" class="tx" ?disabled=${!models.length} onclick=${tonight}>Tonight, while you sleep</button></section></div>` : '',
    !own && st.open ? html`<section class="tr-ex" aria-live="polite"><h3>${test.about}</h3>${last ? html`<div class="tr-b">${creature(me, 62, { awake: true })}<div><h3>${miss < 0 ? icon('check', 16, 2.4) : icon('close', 16, 2.4)}Today, “${asks[Math.max(0, miss)] ?? ''}”</h3><p class="tr-bb">${last.cell.said[Math.max(0, miss)] ?? 'Its answer is not kept.'}</p></div></div>${miss >= 0 && last.cell.why?.[miss] ? html`<p class="tr-w">${last.cell.why[miss]}</p>` : ''}` : html`<p>${name} has not tried this yet. That comes first.</p>`}<h3>The ${many10} tasks</h3><ol class="tr-all">${asks.map((a) => html`<li>${a}</li>`)}</ol></section>` : '',
    trains.some((r) => !['running', 'planned'].includes(r.state) && !r.waits) ? html`<section><h3 class="tr-h">Earlier practice</h3>${trains.filter((r) => !['running', 'planned'].includes(r.state) && !r.waits).slice(0, 12).map((r) => html`<a class="rw" key=${r.id} href=${cx.href('train', { sub: r.id })} style="--c:minmax(0,1fr) auto 110px"><span><b>${nm(r)}</b> <span class="sm">${r.test}</span></span><span>${r.before !== undefined && r.right !== undefined ? `${r.before}, then ${r.right} of ${r.of}` : r.state === 'done' ? '' : 'Stopped'}</span><span class="sm dk">${when(r.at)}</span></a>`)}</section>` : '',
  ])
}

// ---- one training, while it goes on and after it
const DOING = { before: 'It tries the tasks as it is today.', practice: 'It practises with other small tasks.', habits: 'The helper looks at what went wrong, and writes it a habit.', test: 'It tries the tasks again, with its new habits.', retest: 'It tries again with only these habits.', writing: '30 new tasks are being written.', 'fresh-before': '30 new tasks, without the habits.', 'fresh-after': 'The same 30 new tasks, with the habits.' }

function planned(cx, r) {
  const name = nm({ creature: r.of[0], who: r.who }), c = byId(r.of[0])
  return labPage(cx, 'train', [
    head({ back: { to: cx.href('train'), name: 'Train' }, title: `${name} will practise ${soon(r.when)}`, line: `${r.tests[0].name}, until ${r.goal} of ${r.tasks} ${r.work ? '' : 'small '}tasks are right. Then it waits for you to decide.` }),
    r.why ? note(r.why, '', true) : '',
    html`<div class="tr-b">${c ? creature(c, 62) : ''}<p class="tr-bb">Nothing happens before that. A copy practises, and ${name} just lives on.</p></div>`,
    html`<div class="tg"><button type="button" class="btn pri lbg" onclick=${async (e, b) => { if (await begin(b, `/trials/${r.id}/more`, {}, 'Begin now')) void anew(cx) }}>Begin now</button><button type="button" class="btn" onclick=${() => did(() => post(`/trials/${r.id}/stop`), 'Called off.').then((x) => { if (x) cx.go('train') })}>Call it off</button></div>`,
  ], null, { deep: true })
}
function running(cx, r) {
  if (r.state === 'planned') return planned(cx, r)
  const st = cx.state, on = r.state === 'running', c = byId(r.of[0]), name = nm({ creature: r.of[0], who: r.who }), over = !!(r.kept || r.thrown), before = r.rounds[0], res = r.result
  // what the lamps show: what goes on now, or a round that was picked
  const views = [...r.rounds.map((x, i) => ({ id: `r${i}`, name: i ? `Round ${i}` : 'Before', ...x })), ...r.tries.map((x, i) => ({ id: `t${i}`, name: `With ${x.with?.length ?? 0} of its habits`, ...x })), ...(r.fresh?.after ? [{ id: 'f', name: 'New tasks', ...r.fresh.after }] : [])]
  const live = on && r.now && !st.pick, at = live ? null : views.find((v) => v.id === st.pick) ?? views.at(-1) ?? null, tasks = live ? r.now.tasks : at?.tasks ?? Array.from({ length: r.tasks }, () => ({ right: null }))
  const n = live ? tasks.findLastIndex((t) => t.said !== null) : -1, k = st.task ?? (live ? n : tasks.findIndex((t) => t.right === false)), t = tasks[k >= 0 && k < tasks.length ? k : on ? -1 : 0]
  const right = tasks.filter((x) => x.right).length, best = res?.right, fresh = on ? null : r.fresh, new1 = live ? r.now.habits : []
  const picked = r.lessons.filter((l) => !l.off), can = !on && !over, helped = !!res && !(res.right <= res.before), count = on && r.now ? right : best
  const title = r.kept ? `${name} has it now` : r.thrown ? `${name} stays as it was` : on ? `${name} practises` : r.state === 'failed' ? 'It could not go on' : res ? `Practice is over: ${res.right} of ${res.of}` : r.state === 'stopped' ? 'You stopped it' : 'Practice is over'
  const line = r.kept ? (res ? `It was ${res.before} of ${res.of} before, and ${res.right} with practice.` : 'It keeps what you chose.') : r.thrown ? 'Nothing was kept.' : on ? (r.doing === 'fresh' ? 'It is checked with tasks that nobody has seen. You can leave, it goes on.' : r.doing === 'retest' ? 'It tries with just the habits that you chose.' : `It practises until ${r.goal} of ${r.tasks} ${r.work ? '' : 'small '}tasks are right. You can leave, it goes on.`) : r.state === 'failed' ? `${r.why ?? ''} What it learned so far is still here.` : `${before ? `${res && res.right <= res.before ? `That is ${res.right < res.before ? 'worse than' : 'no better than'} before, when it was ${before.right}.` : `It was ${before.right} before.`} ` : ''}Until you decide, ${name} stays as it was. This waits for you.`
  const step = (path, body, go) => async (e, b) => { const x = await begin(b, `/trials/${r.id}/${path}`, body, go); if (x) { cx.state.pick = null; cx.state.task = null; void anew(cx) } }
  const say = async (path, words) => { if (await did(() => post(`/trials/${r.id}/${path}`), words)) { void refresh(); void anew(cx) } }
  const stage = html`<div class="tr-st"><i class="tr-sr" aria-hidden="true"></i>${HILLS}${lamps({ tasks, at: t ? tasks.indexOf(t) : -1, label: tasks.some((x) => x.right !== null) ? `${right} of ${tasks.length} tasks are right` : 'The tasks, still open', onpick: (i) => cx.set({ task: i }) })}
    <div class="tr-sc"><div class="tr-me">${c ? creature(c, 128, { face: !on && (best ?? 0) >= r.goal ? 'happy' : 'awake', awake: true }) : ''}</div><div class="tr-tk">${new1.length ? html`<p class="tr-hb"><small>${new1.length === 1 ? 'A new habit' : 'New habits'}</small>${new1.map((l) => html`<span>${l}</span>`)}</p>` : ''}${t?.ask ? html`<p class="tr-bb q"><small>Task ${tasks.indexOf(t) + 1}</small>${t.ask}</p>${t.said ? html`<p class="tr-bb">${t.said}</p>` : ''}${t.right === null ? '' : html`<p class=${`tr-w ${t.right ? 'ok' : ''}`}>${icon(t.right ? 'check' : 'close', 16, 2.4)}<b>${t.right ? 'Right' : 'Not enough'}</b> ${t.why ?? ''}</p>`}` : on ? html`<p class="tr-w">The first answers come in a moment.</p>` : ''}</div></div></div>`
  const content = [
    head({ back: { to: cx.href('train'), name: 'Train' }, title, line, right: on ? html`<button type="button" class="btn" onclick=${() => did(() => post(`/trials/${r.id}/stop`), 'Stopped. What it learned so far stays here.').then(() => anew(cx))}>Stop here</button>` : '' }),
    stage,
    on ? html`<p class="tr-ln" role="status">${r.now ? html`${r.now.round && !['retest', 'writing', 'fresh-before', 'fresh-after'].includes(r.now.doing) ? html`<span class="sm">Round ${r.now.round}</span>` : ''}${DOING[r.now.doing] ?? r.step.say}` : 'It begins.'}</p>` : '',
    views.length ? html`<div class="tr-rd" role="group" aria-label="The rounds">${on ? html`<button type="button" aria-pressed=${String(!!live)} onclick=${() => cx.set({ pick: null, task: null })}><b>Now</b><span class="sm">${live ? DOING[r.now.doing] ? 'What it does just now' : '' : 'Go back to it'}</span></button>` : ''}${views.map((v) => html`<button type="button" key=${v.id} aria-pressed=${String(v === at)} onclick=${() => cx.set({ pick: v.id, task: null })}><b>${v.name}</b><span class="sm">${v.right} of ${v.of} right</span></button>`)}</div>` : '',
    !on && !over && r.state === 'done' && !(best >= r.goal) ? html`<p class="sm">Why it stopped: ${r.step.say.startsWith('Its trainer') ? 'the helper had no new habit for it.' : r.step.say.startsWith('It made no') ? 'all its practice tasks were right, so the helper found nothing to teach. The tasks here are harder.' : 'its rounds were over.'}</p>` : '',
    at?.note ? html`<p class="sm">What the helper wrote after it: ${at.note}</p>` : '',
  ]
  const side = html`<section aria-label="What comes of it"><p class="sm">${r.tests[0].name}</p>${count !== undefined && count !== null ? html`<p class="tr-ct"><b>${count}</b><span>of ${on && r.now ? tasks.length : res.of} are right${on ? ' so far' : `, ${res.before} before`}</span></p>` : ''}
    <p class="tr-gg">${icon('star', 18)}Goal: ${r.goal} of ${r.tasks}</p>
    <h3 class="tr-h">What it learned</h3>${r.lessons.length ? html`<div class="tr-ls">${r.lessons.map((l) => html`<label key=${l.id}><input type="checkbox" checked=${l.off ? null : ''} ?disabled=${!can} onchange=${async (e, i) => { const off = r.lessons.filter((x) => (x.id === l.id ? !i.checked : x.off)).map((x) => x.id); await did(() => put(`/trials/${r.id}`, { off })); void anew(cx) }}><span>${l.text}${l.up > 0 ? html`<small class="sm">${l.up === 1 ? 'One more was right' : `${l.up} more were right`} in round ${l.round}</small>` : ''}</span></label>`)}</div>` : html`<p class="sm">${on ? 'Nothing yet. The first habit comes after the first try.' : 'Nothing. It learned no habit that helped.'}</p>`}
    ${on ? r.lessons.length ? html`<p class="sm">When it is over you can take away what it should not keep.</p>` : '' : ''}
    ${can && !res && picked.length ? html`<p class="tr-no">${icon('warn', 18)}Nobody has tried it with only these.</p><button type="button" class="btn" onclick=${step('retest', {}, 'Try it')}>Try it</button>` : ''}
    ${can ? html`<div class="tr-dc">${picked.length ? html`<button type="button" class=${`btn lbg ${helped ? 'pri' : ''}`} onclick=${() => say('keep', `${name} has it from its next wake.`)}>Let ${name} keep ${picked.length === r.lessons.length ? 'it' : 'these'}</button>` : ''}${!(best >= r.goal) || r.state !== 'done' ? html`<button type="button" class=${`btn ${res && !helped ? 'pri lbg' : ''}`} onclick=${step('more', r.state === 'done' ? { rounds: 3 } : {}, 'Go on')}>${r.state === 'done' ? 'Practise three more rounds' : 'Go on'}</button>` : ''}<button type="button" class="tx" onclick=${async () => { if (await ask({ title: 'Throw it away?', text: `What it learned is gone then, and can’t come back. ${name} stays as it is.`, yes: 'Throw it away', no: 'Not now', red: true })) void say('throw', 'Gone.') }}>Throw it away</button></div>` : ''}
    ${can && picked.length && !r.work && (!fresh?.change || fresh.old) ? html`<p class="sm">Ten tasks are few, so some of it can be luck.</p><button type="button" class="tx" onclick=${step('fresh', {}, 'Check it')}>Check with 30 new tasks</button>` : ''}
    ${fresh?.change && !fresh.old ? html`<p class="tr-fr" role="status"><b>${fresh.after.right} of ${fresh.of} new tasks were right, ${fresh.before.right} without the habits.</b> ${fresh.change.word === 'better' ? 'So it was not just luck.' : fresh.change.word === 'worse' ? 'So the habits make it worse.' : fresh.after.right > fresh.before.right ? 'That looks better, but it isn’t certain yet.' : 'That is about the same, so it can have been luck.'}</p>` : ''}
    ${r.kept ? html`<div class="tr-bx" role="status"><b>${name} has it now.</b><p>From its next wake it does this in everything it makes. Don’t like it? Go back to how it was before.</p>${c ? html`<a class="tx" href=${cx.href('versions', { c: c.id })}>See its versions</a>` : ''}</div>` : r.thrown ? html`<p role="status">Gone. ${name} is just as it was.</p>` : ''}</section>`
  return labPage(cx, 'train', content, side, { deep: true })
}
