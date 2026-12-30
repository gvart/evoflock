// Who can do what: a number for whoever took a test, in the colour of how good it is, and those who took none below. A press on
// a number shows what was asked and answered; a press on a gap, or on one of those below, lets that one take the test.
import { get, of, del, post } from '../lib/api.js'
import { colourOf, creature } from '../lib/creature.js'
import { byId, nameOf } from '../lib/house.js'
import { empty } from '../lib/parts.js'
import { date } from '../lib/time.js'
import { ask, dialog, did, icon, isPhone, pick, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { around, begin, brainOf, brainPick, brains, chips, head, here, labPage, lamps, noBrain, note } from './lab-parts.js'
import { whos } from './who-pick.js'

const GOOD = 80, WIDE = 6
/** The tests in groups that fit beside each other: those of the app, real work, and the person's own, the newest first. */
function pagesOf(tests) {
  const parts = (name, l) => Array.from({ length: Math.ceil(l.length / WIDE) }, (_, i) => ({ name: i ? `${name}, older${i > 1 ? ` ${i}` : ''}` : name, list: l.slice(i * WIDE, (i + 1) * WIDE), work: !!l[0].work })), own = tests.filter((t) => t.own).reverse()
  return [...parts('For everyone', tests.filter((t) => !t.own && !t.work)), ...parts('Real work', [...tests.filter((t) => !t.own && t.work), ...own.filter((t) => t.work)]), ...parts('Your own', own.filter((t) => !t.work))]
}
/** The last runs that are looked into: in them is the newest result of whoever took a test. */
const RUNS = 12

/** A row: somebody, and the newest result in each test. */
function rowsOf(runs) {
  const rows = new Map()
  for (const c of here()) rows.set(`c ${c.id} ${c.lifeId} now`, { key: `c ${c.id} ${c.lifeId} now`, name: nameOf(c), line: 'now', creature: c, now: true, cells: {} })
  for (const r of runs) r.who.forEach((w, i) => {
    const [kind, a, b, ...rest] = w.key.split(' '), version = rest.join(' '), c = w.parents[0]?.creature != null ? byId(w.parents[0].creature) : null
    const at = /(\d{4}-\d\d-\d\d)/.exec(version)?.[1]
    if (!rows.has(w.key)) rows.set(w.key, { key: w.key, name: w.name ?? 'No name', creature: c, now: false, cells: {},
      line: kind === 't' ? 'from the lab' : kind === 'g' ? 'from a file' : version === 'now' ? 'an earlier life' : at ? `as on ${date(Date.parse(`${at}T12:00:00Z`))}` : 'an earlier self' })
    r.tests.forEach((t, k) => { const cell = r.cells[i][k]; if (cell && !rows.get(w.key).cells[t.id]) rows.get(w.key).cells[t.id] = { ...cell, at: r.at } })
  })
  return [...rows.values()]
}
const word = (c) => (c.points >= GOOD ? 'It can do this.' : c.points < 50 ? 'It needs practice.' : c.points + c.give >= GOOD ? 'Nearly. Could be chance.' : 'Sometimes.')
const hue = (v) => (v >= GOOD ? 'var(--ok)' : v < 50 ? 'var(--warn)' : 'var(--acc)')
const level = (c) => (c.points >= GOOD ? 'y' : c.points < 50 ? 'n' : 'm')
const says = (row, t) => { const c = row.cells[t.id]; return `${row.name}, ${row.line}, ${t.name}: ${c ? `${c.points} of 100` : 'not asked yet'}` }

export default {
  css: true, around: around('tests'), every: 4000,
  async load(cx) {
    const had = cx.data?.full ?? new Map(), [{ runs, tests }, models, shown] = await Promise.all([get('/trials', cx.signal), cx.data?.models ?? brains(cx.signal), cx.data?.shown ?? get('/trials/progress', cx.signal).catch(() => null)])
    const mine = runs.filter((r) => r.kind === 'test').sort((a, b) => b.at - a.at)
    const full = new Map(await Promise.all(mine.slice(0, RUNS).map(async (r) => [r.id, had.get(r.id)?.state === r.state && r.state !== 'running' ? had.get(r.id) : (await get(`/trials/${r.id}`, cx.signal)).run])))
    return { tests, models, shown, full, last: mine[0] ?? null, writes: runs.filter((r) => r.kind === 'write').sort((a, b) => b.at - a.at) }
  },
  view(cx) {
    const { tests, models, full, last, writes } = cx.data, rows = rowsOf([...full.values()]), st = cx.state
    const pages = pagesOf(tests), at = Math.min(st.page ?? 0, pages.length - 1), { list: shown, work } = pages[at], busy = last?.state === 'running'
    const took = rows.filter((r) => shown.some((t) => r.cells[t.id])), never = rows.filter((r) => r.now && !took.includes(r)), test = shown.find((t) => t.id === st.test) ?? null, row = took.find((r) => r.key === st.row && test && r.cells[test.id]) ?? null
    if (!rows.length) return labPage(cx, 'tests', [head({ title: 'Who can do what?' }), empty('Nobody lives here yet', 'As soon as somebody does, you can see here what it is good at.', html`<a class="btn pri" href=${cx.href('birth')}>Wake the first one</a>`)])
    const fresh = shown.find((t) => t.id === st.fresh && !rows.some((r) => r.cells[t.id]))
    const any = rows.some((r) => Object.keys(r.cells).length), can = !busy && !!models.length
    const right = html`<button type="button" class="btn" aria-expanded=${String(!!st.more)} onclick=${() => cx.set({ more: !st.more })}>More</button><button type="button" class="btn pri" ?disabled=${!can} onclick=${() => take(cx, tests, models, { only: work ? shown.filter((t) => !t.own).map((t) => t.id) : null })}>${busy ? 'They take the tests' : any ? 'Test them again' : 'Test them'}</button>`
    const more = st.more ? html`<div class="tg">${rows.filter((r) => Object.keys(r.cells).length).length > 1 ? html`<button type="button" class="btn" onclick=${() => compareTwo(rows, tests)}>Compare two</button>` : ''}<button type="button" class="btn" ?disabled=${!models.length} onclick=${() => newTest(cx, models)}>New test</button><a class="btn" href=${cx.href('benchmarks')}>Benchmarks</a></div>` : ''
    const writing = writes.find((r) => r.state === 'running'), failed = writes[0]?.state === 'failed' && writes[0].at > Date.now() - 3_600_000 ? writes[0] : null
    /** A number is looked at; a gap is filled. */
    const cell = (r, t) => { const c = r.cells[t.id]; return html`<button type="button" class=${`xt-c ${c ? level(c) : 'no'}`} aria-pressed=${c ? String(r === row && t === test) : null} ?disabled=${!c && (!can || !r.now)} aria-label=${says(r, t)} onclick=${() => (c ? cx.set({ row: r.key, test: t.id, task: 0 }) : take(cx, tests, models, { only: [t.id], who: [r.creature.id] }))}>${c ? c.points : icon('plus', 18)}</button>` }
    const face = (r, w) => (r.creature ? creature(r.creature, w, { awake: !!r.creature.awake && r.now }) : html`<span class="xt-no" aria-hidden="true" style=${`background:${colourOf(null)}`}></span>`), about = (t) => cx.set({ row: null, test: t === test && !row ? null : t.id, task: 0 }), phone = isPhone()
    const some = st.all ? never : never.slice(0, phone ? 11 : 22)
    const content = [
      head({ title: 'Who can do what?', line: work ? 'A copy lives for each task and does it with files and tools. This takes minutes for each.' : '', right }), more,
      models.length ? '' : noBrain(),
      fresh ? note(html`<b>“${fresh.name}” is ready.</b> Here are its tasks. Nobody has taken it yet.`, html`<button type="button" class="btn pri" ?disabled=${busy || !models.length} onclick=${() => take(cx, tests, models, { only: [fresh.id] })}>Let them take it</button>`) : '',
      busy ? note(html`<b>They take the tests.</b> ${last.step.total ? `${last.step.done} of ${last.step.total} tasks are done.` : ''} Only copies take them. The real ones notice nothing.`, html`<button type="button" class="btn" onclick=${() => did(() => post(`/trials/${last.id}/stop`), 'Stopped. What is done stays.').then(() => cx.reload())}>Stop it</button>`)
        : last && last.state !== 'done' ? note(html`<b>${last.state === 'failed' ? 'It could not go on' : 'You stopped it'}.</b> ${last.state === 'failed' ? last.why ?? '' : ''}`, html`<button type="button" class="btn" onclick=${(e, b) => begin(b, `/trials/${last.id}/more`, {}, 'Go on').then((r) => r && cx.reload())}>Go on</button>`, last.state === 'failed') : '',
      writing ? note(html`Ten small tasks are being written for <b>“${writing.title}”</b>.`) : failed ? note(html`The test <b>“${failed.title}”</b> could not be written. ${failed.why ?? ''}`, '', true) : '',
      pages.length > 1 ? html`<div class="sg" role="group" aria-label="Which tests">${pages.map((p, i) => html`<button type="button" class="ch" aria-pressed=${String(i === at)} onclick=${() => cx.set({ page: i, row: null, test: null, task: 0 })}>${p.name}</button>`)}</div>` : '',
      took.length ? html`<div class="xt-tab" style=${`--n:${shown.length}`} tabindex="0" role="region" aria-label="Who can do what"><div class="xt-r xt-h"><span></span>${shown.map((t) => html`<button type="button" key=${t.id} aria-pressed=${String(t === test && !row)} onclick=${() => about(t)}>${t.name}</button>`)}</div>${took.map((r) => html`<div class="xt-r" key=${r.key} role="group" aria-label=${`${r.name}, ${r.line}`}><span class="xt-w">${face(r, 44)}<span><b class="el">${r.name}</b>${r.now ? '' : html`<span class="sm el">${r.line}</span>`}</span></span>${shown.map((t) => cell(r, t))}</div>`)}</div>`
        : html`<div class="xt-ts">${shown.map((t) => html`<button type="button" class="btn" key=${t.id} aria-pressed=${String(t === test)} onclick=${() => about(t)}>${t.name}</button>`)}</div>`,
      never.length ? html`<section><h3 class="xt-nh">${took.length ? `${never.length} never tested` : 'Nobody was tested yet'}</h3><p class="sm">Press one to test it.</p><div class="xt-nv">${some.map((r) => html`<button type="button" key=${r.key} title=${r.name} aria-label=${`Test ${r.name}`} ?disabled=${!can} onclick=${() => take(cx, tests, models, { only: work ? shown.filter((t) => !t.own).map((t) => t.id) : null, who: [r.creature.id] })}>${face(r, 46)}</button>`)}${some.length < never.length ? html`<button type="button" class="btn" onclick=${() => cx.set({ all: true })}>${never.length - some.length} more</button>` : ''}</div></section>` : '',
      work ? jobsOf(cx, rows) : '',
    ]
    return labPage(cx, 'tests', content, test ? one(cx, row, test) : null)
  },
  // the tasks of the test that is looked at; they are not in the list
  drawn(cx) {
    if (cx.sub[0] === 'file' && cx.data && cx.state.file !== cx.sub[1]) { cx.state.file = cx.sub[1]; void takeFile(cx) }
    // the test that was just written is opened
    const wrote = cx.state.wrote && cx.data?.writes.find((r) => r.id === cx.state.wrote)
    if (wrote && wrote.state !== 'running') {
      cx.state.wrote = null
      if (wrote.state === 'done') get(`/trials/${wrote.id}`, cx.signal).then(({ run }) => { open(cx, run.test) }, () => {})
    }
    const id = cx.state.shown
    if (!id || cx.state.tasks?.[id]) return
    cx.state.tasks = { ...cx.state.tasks, [id]: [] }
    get(`/trials/tests/${id}`, cx.signal).then((r) => { cx.state.tasks[id] = r.test.tasks.map((t) => ({ ask: t.ask, files: (t.work?.files ?? []).map((f) => f.name) })); cx.draw() }, () => { delete cx.state.tasks[id] })
  },
}

/** The page with a test that is new. */
const open = (cx, id) => { const page = pagesOf(cx.data.tests).findIndex((p) => p.list.some((t) => t.id === id)); if (page >= 0) cx.set({ page, row: null, test: id, fresh: id, task: 0 }) }
const times = (n, one, many) => (n === 1 ? one : `${n} ${many}`)
/** What the jobs showed that they did for the person, beside what the tests show. */
function jobsOf(cx, rows) {
  const by = new Map((cx.data.shown?.progress ?? []).filter((p) => p.jobs && (p.jobs.good || p.jobs.changed.length || p.jobs.cannot.length)).map((p) => [p.creature, p.jobs])), who = rows.filter((r) => r.now && by.has(r.creature.id)), good = who.reduce((n, r) => n + by.get(r.creature.id).good, 0)
  return html`<section class="xt-jb"><div class="xt-jh"><h3>What their jobs showed</h3>${good ? html`<button type="button" class="btn" onclick=${() => testOfJobs(cx)}>Make a test of your jobs</button>` : ''}</div>${who.length ? html`<p class="sm">A plan for breeding and the helper in practice look at this too.</p>${who.map((r) => { const j = by.get(r.creature.id); return html`<div class="xt-j" key=${r.key}>${creature(r.creature, 42, { awake: !!r.creature.awake })}<div><b>${r.name}</b><p>${j.good ? `You were content with ${times(j.good, 'one job', 'jobs')}, ${j.once === j.good ? j.good === 1 ? 'at once' : 'all at once' : j.once ? `${j.once} of them at once` : 'none of them at once'}.` : 'No job was good yet.'}</p>${j.changed.length ? html`<p class="sm">You asked for: ${j.changed.slice(0, 3).map((x) => `“${x}”`).join(', ')}</p>` : ''}${j.cannot.length ? html`<p class="sm">It couldn’t do: ${j.cannot.slice(0, 2).map((x) => `“${x}”`).join(', ')}</p>` : ''}</div></div>` })}` : html`<p class="sm">Nobody has finished a job yet. Jobs that you were content with can become a test.</p>`}</section>`
}
/** One result: how much, and task by task what was asked, what it said and why that was right or not. */
function one(cx, row, test) {
  cx.state.shown = test.id
  const cell = row?.cells[test.id], asks = cx.state.tasks?.[test.id] ?? [], at = Math.min(cx.state.task ?? 0, (cell?.scores.length ?? 1) - 1), shut = html`<button type="button" class="xt-x" aria-label="Close" onclick=${() => cx.set({ row: null, test: null, fresh: null })}>${icon('close', 20)}</button>`
  const own = test.own ? html`<button type="button" class="tx" onclick=${async () => { if (await ask({ title: `Remove “${test.name}”?`, text: 'Its results go with it.', yes: 'Remove it', no: 'Keep it', red: true }) && await did(() => del(`/trials/tests/${test.id}`), 'Removed.')) { cx.set({ test: null }); void cx.reload() } }}>Remove this test</button>` : ''
  const title = html`${shut}<div>${row ? html`<p class="sm">${row.name}, ${row.line}</p>` : ''}<h2 class="xt-t">${test.name}</h2><p class="sm">${test.about}</p></div>`
  if (!cell) return html`<section class="lqs xt-sd" aria-label="The test">${title}${asks.length ? html`<h3>Its tasks</h3><ol class="xt-all">${asks.map((a) => html`<li>${a.ask}${a.files.length ? html` <span class="sm">With ${a.files.join(', ')}.</span>` : ''}</li>`)}</ol>` : ''}${own}</section>`
  const right = cell.scores.map((s) => s !== null && s >= 0.7), n = cell.right ?? right.filter(Boolean).length
  return html`<section class="lqs xt-sd" aria-label="The result" aria-live="polite">${title}<p class="xt-p"><b>${cell.points}</b><span class="sm">of 100</span><span style=${`color:${hue(cell.points)}`}>${word(cell)}</span></p>
    <p class="sm">${n} of ${cell.scores.length} tasks are right. The same number again could come out ${cell.give} higher or lower.${cell.change ? ` Before, it had ${cell.change.was}: ${cell.change.word}.` : ''}</p>
    ${lamps({ tasks: cell.scores.map((s, i) => ({ right: s === null ? null : right[i] })), at, onpick: (i) => cx.set({ task: i }) })}
    ${asks[at] ? html`<h3>It was asked</h3><p class="xt-q">${asks[at].ask}</p>${asks[at].files.length ? html`<p class="sm">It was given ${asks[at].files.join(', ')}.</p>` : ''}` : ''}<h3>${test.work ? 'It handed in' : 'It said'}</h3>${cell.said[at] ? test.work ? html`<p class="xt-q">${cell.said[at]}</p>` : html`<p class="sf">“${cell.said[at]}”</p>` : html`<p class="sm">Its answer is not kept.</p>`}${cell.why?.[at] ? html`<h3>${right[at] ? 'Why it is right' : 'Why it is wrong'}</h3><p>${cell.why[at]}</p>` : ''}
    ${row.now && test.more >= 3 ? html`<a class="btn xt-go" href=${cx.href('train', { sub: ['new', row.creature.id, test.id] })}>Practise this</a>` : ''}${own}</section>`
}

/** Who takes which tests. */
async function take(cx, tests, models, { only = null, file = null, who = null } = {}) {
  const all = here(), guest = file && { value: `g ${file.id}`, name: `${file.name}, from a file`, pic: (w) => creature({ id: 0 }, w, { awake: false }), whom: { genome: file.id } }
  const st = { who: new Map(guest ? [[guest.value, guest.whom]] : (who ? all.filter((c) => who.includes(c.id)) : all.slice(0, 8)).map((c) => [`${c.id}`, { creature: c.id }])), more: guest ? [guest] : [], tests: new Set(tests.filter((t) => (only ? only.includes(t.id) : !t.own && !t.work)).map((t) => t.id)), of: null, versions: null }
  const flip = (set, k, v) => { if (set.has(k)) set.delete(k); else if (set instanceof Map) set.set(k, v); else set.add(k) }
  const run = await dialog({ label: 'Who takes which tests?', wide: true, view: (close, redraw) => {
    const n = st.who.size, k = st.tests.size, many = n > 20 || k > 20, sum = (work) => n * tests.filter((t) => st.tests.has(t.id) && !!t.work === work).reduce((a, t) => a + t.tasks, 0), small = sum(false), real = sum(true), onpick = (v) => { flip(st.tests, v); redraw() }
    return html`<h2 class="dlh">Who takes which tests?</h2><p class="dlt">Only copies take them. The real ones notice nothing.</p>
      <h3 class="lab xt-l">Who</h3>${whos({ at: st, low: true, label: 'Who', items: [...all.map((c) => ({ value: `${c.id}`, name: nameOf(c), pic: (w) => creature(c, w, { awake: false }) })), ...st.more], on: (v) => st.who.has(v), onpick: (v) => flip(st.who, v, st.more.find((m) => m.value === v)?.whom ?? { creature: all.find((c) => `${c.id}` === v)?.id }), redraw })}
      <div class="tg xt-v">${pick({ value: st.of ?? '', label: 'An earlier self', options: [{ value: '', label: 'Add an earlier self' }, ...all.map((c) => ({ value: c.id, label: `${nameOf(c)}, earlier` }))], onchange: async (id) => { st.of = id || null; st.versions = null; redraw(); if (id) { st.versions = (await of(id).get('/versions').catch(() => ({ versions: [] }))).versions; redraw() } } })}${st.of && st.versions ? st.versions.length ? pick({ value: '', label: 'Which version', options: [{ value: '', label: 'Which one' }, ...st.versions.slice(0, 40).map((v) => ({ value: v.id, label: `${date(v.at)}${v.name ? `, ${v.name}` : ''}` }))], onchange: (id) => { const v = st.versions.find((x) => x.id === id), c = all.find((x) => String(x.id) === String(st.of)), value = `${c.id} ${id}`; if (!st.more.some((m) => m.value === value)) st.more.push({ value, name: `${nameOf(c)}, ${date(v.at)}`, pic: (w) => creature(c, w, { awake: false }), whom: { creature: c.id, version: id } }); st.who.set(value, { creature: c.id, version: id }); st.of = null; redraw() } }) : html`<span class="sm">It has no earlier version yet.</span>` : ''}</div>
      <h3 class="lab xt-l">Which tests</h3>${chips({ label: 'Which tests', items: tests.filter((t) => !t.work).map((t) => ({ value: t.id, name: t.name })), on: (v) => st.tests.has(v), onpick })}
      <h3 class="lab xt-l">Real work</h3>${chips({ label: 'Real work', items: tests.filter((t) => t.work).map((t) => ({ value: t.id, name: t.name })), on: (v) => st.tests.has(v), onpick })}<p class="sm xt-v">A copy lives for each of these tasks and does it with its tools. That takes minutes, and costs far more than a question.</p>
      <div class="xt-l">${brainPick(models, redraw)}</div>
      <p class="sm xt-l" role="status">${many ? 'At most 20 agents and 20 tests at once.' : n && k ? `${[small ? `${small} small tasks` : '', real ? `${real} pieces of real work` : ''].filter(Boolean).join(' and ')} in all.` : 'Choose at least one of each.'}</p>
      <div class="dlb"><button type="button" class="btn" onclick=${() => close()}>Not now</button><button type="button" class="btn pri" ?disabled=${!n || !k || many} onclick=${async (e, b) => { const r = await begin(b, '/trials', { kind: 'test', model: brainOf(models), who: [...st.who.values()], tests: [...st.tests] }, 'Start the tests'); if (r) close(r) }}>Start the tests</button></div>`
  } })
  if (run) void cx.reload()
}

/** #/tests/file/<id>: a file that was brought takes the tests, so that its marks are more than what it says. */
async function takeFile(cx) {
  const id = cx.sub[1], { tests, models } = cx.data
  history.replaceState(null, '', cx.href('tests'))
  const { genomes } = await get('/genomes').catch(() => ({ genomes: [] })), file = genomes.find((g) => g.id === id)
  if (file && models.length) await take(cx, tests, models, { file })
}

/** A test in the person's own words: an AI writes ten tasks for it. */
async function newTest(cx, models) {
  let wish = ''
  const run = await dialog({ label: 'What should they be able to do?', view: (close, redraw) => html`<h2 class="dlh">What should they be able to do?</h2><p class="dlt">Say it in your words. Ten small tasks are written for it.</p><form onsubmit=${async (e, f) => { e.preventDefault(); if (!wish.trim()) return; const r = await begin(f.querySelector('.pri'), '/trials', { kind: 'write', model: brainOf(models), wish: wish.trim() }, 'Write the test'); if (r) close(r) }}><label class="vh" for="xtw">The new test</label><input id="xtw" class="fd xt-f" maxlength="300" value=${wish} oninput=${(e, i) => { wish = i.value; redraw() }} placeholder="Plans a week without help">${models.length > 1 ? html`<div class="xt-l">${brainPick(models, redraw)}</div>` : ''}<div class="dlb"><button type="button" class="btn" onclick=${() => close()}>Not now</button><button type="submit" class="btn pri" ?disabled=${!wish.trim()}>Write the test</button></div></form>` })
  if (run) { cx.state.wrote = run.run.id; void cx.reload() }
}

const NOT = { internet: 'It needed the internet, which a copy in a test does not have.', files: 'It has a file that is no text, or too large.' }
/** A test in which finished jobs are done anew. */
async function testOfJobs(cx) {
  let jobs, name = 'Jobs from me'
  try { jobs = (await get('/trials/jobs', cx.signal)).jobs } catch (err) { if (err.name !== 'AbortError') say(err.message, { bad: true }); return }
  const on = new Set(jobs.filter((j) => !j.not).slice(0, 10).map((j) => j.job))
  const id = await dialog({ label: 'Which jobs become the test?', wide: true, view: (close, redraw) => {
    const n = on.size
    return html`<h2 class="dlh">Which jobs become the test?</h2><p class="dlt">Whoever takes it does these jobs anew. What you asked to be different then is not told, but it counts.</p>
      <label class="lab xt-l" for="xtj">Its name</label><input id="xtj" class="fd xt-f" maxlength="60" value=${name} oninput=${(e, i) => { name = i.value; redraw() }}>
      <div class="xt-js">${jobs.map((j) => html`<label key=${j.job}><input type="checkbox" checked=${on.has(j.job) ? '' : null} ?disabled=${!!j.not || (n >= 20 && !on.has(j.job))} onchange=${() => { if (!on.delete(j.job)) on.add(j.job); redraw() }}><span><span class="xt-jt">${j.text}</span><span class="sm">${j.not ? NOT[j.not] : `${j.who.name ?? 'Somebody'}, ${date(j.at)}${j.changes ? `. You asked for a change${j.changes > 1 ? ` ${j.changes} times` : ''}` : ''}`}</span></span></label>`)}</div>
      <p class="sm xt-l" role="status">${n < 3 ? 'Choose at least three.' : n < 6 ? `${n} jobs. With six or more, somebody can also practise with it.` : `${Math.ceil(n / 2)} jobs count, and ${Math.floor(n / 2)} are for practice.`}</p>
      <div class="dlb"><button type="button" class="btn" onclick=${() => close()}>Not now</button><button type="button" class="btn pri" ?disabled=${n < 3 || !name.trim()} onclick=${async () => { const r = await did(() => post('/trials/tests', { name: name.trim(), jobs: jobs.filter((j) => on.has(j.job)).map((j) => j.job) }), 'The test is ready.'); if (r) close(r.test.id) }}>Make the test</button></div>`
  } })
  if (id) { await cx.reload(); open(cx, id) }
}

/** Two beside each other. Closer than chance could make it is said to be about the same. */
function compareTwo(rows, tests) {
  const who = rows.filter((r) => Object.keys(r.cells).length), at = [who[0].key, who[1].key], full = (r) => (r.now ? r.name : `${r.name}, ${r.line}`)
  void dialog({ label: 'Compare two', wide: true, view: (close, redraw) => {
    const [a, b] = at.map((k) => who.find((r) => r.key === k)), both = tests.filter((t) => a.cells[t.id] && b.cells[t.id])
    return html`<h2 class="dlh">Compare two</h2><div class="xt-2">${[a, b].map((r, i) => html`<div>${pick({ value: r.key, label: i ? 'The second' : 'The first', options: who.map((x) => ({ value: x.key, label: full(x) })), onchange: (v) => { at[i] = v; redraw() }, style: 'width:100%' })}<p class="sm"><i class=${i ? 'xt-b' : 'xt-a'} aria-hidden="true"></i>${i ? 'The square' : 'The circle'}</p></div>`)}</div>
      ${both.length ? both.map((t) => { const x = a.cells[t.id], y = b.cells[t.id], d = x.points - y.points, far = Math.abs(d) > Math.hypot(x.give, y.give); return html`<div class="xt-3"><span>${t.name}</span><span class="xt-ln" role="img" aria-label=${`${x.points} and ${y.points} of 100`}><u style=${`left:${Math.min(x.points, y.points)}%;width:${Math.abs(d)}%`}></u><i class="xt-b" style=${`left:${y.points}%`}></i><i class="xt-a" style=${`left:${x.points}%`}></i></span><span><b class=${far ? '' : 'sm'}>${far ? `${full(d > 0 ? a : b)} is better` : 'About the same'}</b><span class="sm xt-n">${x.points} and ${y.points} of 100</span></span></div>` }) : html`<p class="dlt">They have not taken the same tests yet.</p>`}
      ${both.length ? html`<p class="sm xt-l">A small difference can be chance. Only a clear one is called better.</p>` : ''}<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close()}>Close</button></div>`
  } })
}
