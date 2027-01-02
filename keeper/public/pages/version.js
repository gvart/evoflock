// A new version of an agent, in three steps: where it starts from, practice and a benchmark, and giving it away.
// #/version/new/<creature> for one who lives, #/version/new/<creature>/<life> for a life that is over,
// #/version/new/g/<file> for a file that lies here, #/version/new/@maker/agent for one that is only on evoflock.com.
// Nobody is woken and nobody who lives is changed: the practice runs apart, and what it keeps is a file here.
import { wakeFrom } from './brings.js'
import { forAll } from './draft-files.js'
import { get, of, post, put } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, nameOf } from '../lib/house.js'
import { inTurn } from '../lib/in-turn.js'
import { chip, empty, head, note, seg } from '../lib/parts.js'
import { date } from '../lib/time.js'
import { did, icon, pick, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { begin, brainOf, brainPick, brains } from './lab-parts.js'

const STEPS = [['start', 'Start from'], ['train', 'Train and measure'], ['release', 'Release']]
const LICENCES = { 'cc0-1.0': 'CC0 1.0, no conditions', 'cc-by-4.0': 'CC BY 4.0, name the maker', 'cc-by-sa-4.0': 'CC BY-SA 4.0, name the maker and share alike', 'cc-by-nc-4.0': 'CC BY-NC 4.0, not for business' }
const GIVEN = 'look,nature,voice,self,beliefs,skills', NOTES = 500, PRACTICE = 3
const kept = (k) => { try { return localStorage.getItem(k) ?? '' } catch { return '' } }
const keep = (k, v) => { try { localStorage.setItem(k, v) } catch { /* private window */ } }
const quiet = (p) => p.catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })
const newest = (l) => [...l].sort((a, b) => b.at - a.at)

/** What the address names: one who lives, a life that is over, a file here, or an agent on evoflock.com. */
function named(cx) {
  const [, a, b] = cx.sub
  if (a === 'g' && /^[a-z0-9]{12}$/.test(b ?? '')) return { file: b }
  if (/^@[\w.-]+$/.test(a ?? '') && /^[\w.-]+$/.test(b ?? '')) return { at: `${a}/${b}`, maker: a.slice(1), agent: b }
  if (/^\d+$/.test(a ?? '')) return { creature: Number(a), ...(/^\d+$/.test(b ?? '') ? { life: Number(b) } : {}) }
  return null
}
/** Everything the three steps go by. `root`: whether a taker of a run is what the address names. `draft`: the newest file that
 *  grew from it here, through one practice or several. */
function sorted(n, d) {
  const runs = new Map(d.runs.map((r) => [r.id, r])), files = new Map(d.genomes.map((g) => [g.id, g]))
  const c = n.creature === undefined ? null : byId(n.creature), life = n.life ?? c?.lifeId ?? null
  const person = n.creature === undefined ? null : d.people?.find((p) => p.creature === n.creature && p.life === life) ?? null
  const over = n.creature !== undefined && (person ? !!person.died : !c?.alive)
  const brought = n.at ? newest(d.genomes.filter((g) => !g.grown && g.from?.maker === n.maker && g.from?.agent === n.agent))[0] ?? null : n.file ? files.get(n.file) ?? null : null
  const isRoot = (key) => (n.creature !== undefined ? key.startsWith(`c ${n.creature} ${life} `) : !!brought && key === `g ${brought.id}`)
  const rootOf = (key, deep = 0) => { const g = key.startsWith('g ') ? files.get(key.slice(2)) : null, r = g?.grown ? runs.get(g.grown) : null; return r?.takers?.[0] && deep < 50 ? rootOf(r.takers[0], deep + 1) : key }
  const mine = (key) => isRoot(rootOf(key))
  const drafts = newest(d.genomes.filter((g) => g.grown && mine(`g ${g.id}`))), draft = drafts[0] ?? null
  const trains = newest(d.runs.filter((r) => r.kind === 'train' && r.apart && r.takers?.[0] && mine(r.takers[0])))
  const benched = (ok) => newest(d.runs.filter((r) => r.kind === 'bench' && r.state === 'done' && r.points !== undefined && r.takers?.length === 1 && ok(r.takers[0])))[0] ?? null
  const name = person?.name ?? (c ? nameOf(c) : null) ?? brought?.name ?? draft?.name ?? (n.agent ?? 'this agent')
  return { c, life, person, over, brought, name, drafts, draft, trains, open: trains.find((r) => !r.kept && r.thrown === undefined) ?? null,
    // only a run that one took alone: the list has the best number of a run, not whose it is
    after: draft ? benched((k) => k === `g ${draft.id}`) : null, before: benched((k) => isRoot(k)), running: d.runs.find((r) => r.kind === 'bench' && r.state === 'running' && r.takers?.some((k) => mine(k))) ?? null }
}
/** Whom the next practice or benchmark takes: the file that grew here, or what was chosen to start from. */
function whoOf(cx, n, s) {
  if (s.draft) return { who: { genome: s.draft.id } }
  if (n.creature === undefined) return s.brought ? { who: { genome: s.brought.id } } : null
  if (s.over) return { who: { creature: n.creature, life: s.life } }
  const v = cx.state.from ?? 'now'
  return v === 'now' ? { who: { creature: n.creature }, apart: true } : { who: { creature: n.creature, version: v } }
}
const pic = (s, w) => html`<span class="k-seat nv-seat" style=${`width:${Math.round(w * 1.3)}px;height:${Math.round(w * 1.2)}px`}>${creature(s.over || !s.c ? null : s.c, w, { awake: false })}</span>`

export default {
  css: true, every: 3000, fresh: true,
  async load(cx) {
    const n = named(cx)
    if (!n) return { n: null }
    const [t, models, g, account, versions, family] = await Promise.all([get('/trials', cx.signal), cx.data?.models ?? brains(cx.signal), get('/genomes', cx.signal), quiet(get('/evoflock', cx.signal)),
      n.creature !== undefined ? quiet(of(n.creature).get('/versions', cx.signal)) : null, n.creature !== undefined ? quiet(get('/family', cx.signal)) : null])
    const d = { n, runs: t.runs ?? [], tests: (t.tests ?? []).filter((x) => x.more >= PRACTICE && !x.work), benches: (t.benches ?? []).filter((b) => !b.work), models, genomes: g.genomes ?? [], account, versions: versions?.versions?.filter((v) => !v.gone) ?? [], people: family?.people ?? [] }
    // a life that was brought back goes on in a later one: the new version starts from that, which knows more
    let on = n.life === undefined ? null : d.people.find((p) => p.creature === n.creature && p.life === n.life)
    for (let i = 0; on?.goesOn && i < 20; i++) on = d.people.find((p) => p.id === on.goesOn) ?? { ...on, goesOn: null }
    if (on && (on.creature !== n.creature || on.life !== n.life)) { cx.go('version', { sub: on.died ? ['new', on.creature, on.life] : ['new', on.creature] }); return d }
    const s = sorted(n, d)
    // what it learned, to choose from: only of the practice that waits
    d.full = s.open && s.open.state !== 'running' ? cx.data?.full?.id === s.open.id && cx.data.full.state === s.open.state ? cx.data.full : (await quiet(get(`/trials/${s.open.id}`, cx.signal)))?.run ?? null : null
    d.shared = account?.state === 'in' ? cx.data?.shared ?? (await quiet(get('/evoflock/mine', cx.signal)))?.agents ?? null : null
    if (n.at && !s.brought) d.there = cx.data?.there ?? (await quiet(get(`/evoflock/agent?at=${encodeURIComponent(n.at)}`, cx.signal)))
    return d
  },
  view(cx) {
    const d = cx.data, n = d.n
    if (!n) return html`${head({ title: 'New version' })}<div class="mainx">${empty('Nobody was named', 'A new version begins on an agent’s Versions page, or on a life that is over.', html`<a class="btn pri" href=${cx.href('agents')}>To your agents</a>`)}</div>`
    const s = sorted(n, d)
    if (n.creature !== undefined && !s.c && !s.person) return html`${head({ title: 'New version' })}<div class="mainx">${empty('Nobody of this number lived here', 'It may have lived on another computer. Its file on evoflock.com can be the start then.', html`<a class="btn pri" href=${cx.href('shared')}>To the shared agents</a>`)}</div>`
    if (n.at && !s.brought) return absent(cx, n, d)
    if (n.file && !s.brought) return html`${head({ title: 'New version' })}<div class="mainx">${empty('This file is not here any more', 'It was removed from the files that were brought.', html`<a class="btn pri" href=${cx.href('genome', { sub: 'brought' })}>To the files</a>`)}</div>`
    const step = cx.state.step ?? (s.trains.length || s.draft ? 'train' : 'start')
    const state = s.over ? chip(`Life ended ${s.person?.died ? date(s.person.died) : ''}`.trim()) : n.creature === undefined ? chip(s.brought.from ? 'From evoflock.com' : 'A file here') : chip('Lives here', 'ok', 'dot')
    const right = html`<span class="sm nv-calm">${icon('moon', 16)}Nobody is woken for this</span>`
    const steps = seg(STEPS.map(([id, name], i) => ({ name: `${i + 1}. ${name}`, on: id === step, onclick: () => cx.set({ step: id }) })), 'Steps')
    const body = step === 'start' ? start(cx, n, d, s) : step === 'train' ? train(cx, n, d, s) : release(cx, n, d, s)
    return html`${head({ title: html`<span class="nv-ttl">${pic(s, 34)}<span>New version of ${s.name}</span>${state}</span>`, right, stays: false })}<div class="mainx nv">${steps}${body}</div>`
  },
}

// ---- 1. where it starts from
function start(cx, n, d, s) {
  const at = cx.state.from ?? 'now'
  const opt = (value, title, line, when, on, mark = '') => html`<button type="button" class="nv-opt" role="radio" aria-checked=${String(on)} ?disabled=${!!s.draft} onclick=${() => cx.set({ from: value })}><i aria-hidden="true"></i><span class="nv-ot"><b>${title}${mark}</b><span class="sm">${line}</span></span><span class="sm">${when}</span></button>`
  const list = s.draft ? [opt('draft', 'The version you are making', `With what it kept of ${s.drafts.length === 1 ? 'one practice' : `${s.drafts.length} practices`}.`, date(s.draft.at), true, chip('Going on', 'on'))]
    : n.creature === undefined ? [opt('file', s.brought.from ? `Version ${s.brought.from.version}, as people have it today` : 'The file as it lies here', 'A file has no memories and no dreams of its own house.', date(s.brought.at), true)]
    : s.over ? [opt('end', 'As it was at its end', 'Its whole mind, as its life left it.', s.person?.died ? date(s.person.died) : '', true)]
    : [opt('now', 'As it is now', `A copy of its mind today. ${s.name} goes on with its day and notices nothing.`, 'Today', at === 'now', chip('Suggested', 'ok')), ...newest(d.versions).slice(0, 5).map((v) => opt(v.id, v.name || 'A saved version', v.star ? 'You kept this one.' : 'Saved on that day.', date(v.at), at === v.id))]
  const there = shared(d, s)
  return html`<div class="nv-two"><section class="nv-col"><div><h2>Which ${s.name} do you go on from?</h2><p class="sm">${s.over ? `Everything ${s.name} was is kept on this computer.` : n.creature === undefined ? 'The practice starts from this file.' : 'Pick the moment the new version grows from.'}</p></div>
    <div class="nv-opts" role="radiogroup" aria-label="Start from">${list}</div>
    ${s.over ? html`<p class="sm">An earlier night of a life that is over can’t be chosen yet. Its end has everything it learned.</p>` : ''}
    ${note('setup', `${s.name} ${s.over ? 'stays ended' : n.creature === undefined ? 'is not woken' : 'is not interrupted'}.`, { pic: 'moon', more: 'The practice runs on a copy in the lab: no day plan, no wakes, nothing in Talk.' })}</section>
    <section class="k-card nv-side"><span class="k-lb">Out there now</span>${there ? html`<h2>${there.name}, version ${there.latest}</h2><div class="nv-nums"><div><span class="k-lb">Brought in</span><span class="k-num">${there.downloads}</span><span class="sm">times</span></div>${there.stars ? html`<div><span class="k-lb">Stars</span><span class="k-num">${there.stars.stars}</span><span class="sm">from ${there.stars.from}</span></div>` : ''}</div><a class="tx" href=${there.page} target="_blank" rel="noopener">Open its page on evoflock.com</a>`
      : d.account?.state === 'in' ? html`<h2>Not shared yet</h2><p class="sm">Nothing called ${s.name} is among what you shared. The release makes its first version there.</p>` : html`<h2>Only here so far</h2><p class="sm">With an Evoflock account the new version can go to evoflock.com. Without one it stays a file on this computer.</p><a class="tx" href=${cx.href('account', { sub: ['then', location.hash] })}>Sign in</a>`}</section></div>
    <div class="nv-foot"><span class="sm">Step 1 of 3</span><button type="button" class="btn pri go" onclick=${() => cx.set({ step: 'train' })}>Go on to training</button></div>`
}
/** What is on evoflock.com under this name, of what this person shared. */
const shared = (d, s) => d.shared?.find((a) => (s.brought?.from ? a.slug === s.brought.from.agent : s.draft?.from ? a.slug === s.draft.from.agent : a.name === s.name)) ?? null

// ---- 2. practice, and a benchmark
function train(cx, n, d, s) {
  const st = cx.state, who = whoOf(cx, n, s), r = s.open, test = d.tests.find((t) => t.id === st.test) ?? d.tests[0]
  const go = async (btn) => { const x = await begin(btn, '/trials', { kind: 'train', model: brainOf(d.models), test: test.id, ...who }, 'Start the practice'); if (x) void cx.reload() }
  const practice = !d.models.length ? note('failed', 'The lab needs a model.', { action: html`<a class="btn" href=${cx.href('models')}>Connect a model</a>` })
    : r?.state === 'running' ? html`<div class="nv-run" role="status">${chip('Practising', 'on', 'dot')}<span><b>${r.test}</b><span class="sm">${r.step.total ? `${r.step.done} of ${r.step.total} answers are in.` : 'It begins.'} You can leave this page, it goes on by itself.</span></span><button type="button" class="btn" onclick=${() => did(() => post(`/trials/${r.id}/stop`), 'Stopped. What is done stays.').then(() => cx.reload())}>Stop here</button></div>`
    : r ? learned(cx, r, d.full)
    : !d.tests.length ? html`<p class="sm">There is no test with tasks for practice yet. <a class="tx" href=${cx.href('train')}>Write one in your own words</a></p>`
    : html`<p class="sm">It practises with tasks of one test, gets habits from a trainer, and you keep the habits you like.</p>
      <div class="nv-pick"><span class="k-lb" aria-hidden="true">What it should get better at</span>${pick({ value: test.id, label: 'What it should get better at', options: d.tests.map((t) => ({ value: t.id, label: t.name })), onchange: (v) => cx.set({ test: v }) })}</div>
      <p class="sm">${test.about ?? ''} Something new, in your own words? <a class="tx" href=${cx.href('train')}>Write a test for it</a></p>
      ${brainPick(d.models, () => cx.draw())}
      <div><button type="button" class="btn pri" onclick=${(_e, b) => go(b)}>Start the practice</button></div>`
  const done = s.trains.filter((x) => x.kept)
  const b = d.benches[0], measure = async (btn) => { const x = await begin(btn, '/trials', { kind: 'bench', bench: b.id, model: brainOf(d.models), who: [who.who], times: 3 }, 'Measure it'); if (x) void cx.reload() }
  const num = s.after ?? (s.draft ? null : s.before)
  const bench = html`<section class="k-card nv-side"><span class="k-lb">Benchmark${b ? ` ${b.name}` : ''}</span><h2>${s.draft ? 'Measured with what it keeps' : 'How good it is before'}</h2>
    ${num ? html`<p class="nv-big"><b class="k-num">${num.points}</b><span class="sm">of 100${s.after && s.before ? `, ${s.after.points - s.before.points >= 0 ? '+' : ''}${s.after.points - s.before.points} since the start` : ''}</span></p>` : html`<p class="sm">${s.draft ? 'The new version has not taken it yet.' : 'It has not taken it yet. Measured now and again after practice, the two numbers show what the practice added.'}</p>`}
    ${s.draft && s.before && !s.after ? html`<p class="sm">Before the practice: ${s.before.points} of 100.</p>` : ''}
    ${s.running ? html`<p class="sm" role="status">${chip('Running', 'on', 'dot')} ${s.running.step.total ? `${s.running.step.done} of ${s.running.step.total} answers are in.` : ''}</p>` : b && d.models.length && who ? html`<div><button type="button" class="btn" ?disabled=${r?.state === 'running'} onclick=${(_e, btn) => measure(btn)}>${num ? 'Measure it again' : 'Measure it'}</button></div>` : ''}
    <p class="sm">New tasks are made for every run, each is taken three times, and the model takes them alone too. It goes out as “Measured by its maker”.</p>
    ${num ? html`<a class="tx" href=${cx.href('benchmarks')}>Every task and answer</a>` : ''}</section>`
  return html`<div class="nv-two"><section class="k-card nv-main"><span class="k-lb">Practice</span><h2>What should ${s.name} get better at?</h2>${practice}
      ${done.length ? html`<div class="nv-kept"><span class="k-lb">Kept so far</span>${done.map((x) => html`<p key=${x.id}>${icon('check', 16)}<span>${x.test}: ${x.before ?? 0} of ${x.of ?? 10} right before, ${x.right ?? 0} after</span></p>`)}</div>` : ''}</section>${bench}</div>
    <div class="nv-foot"><span class="sm">Step 2 of 3${s.draft ? '' : '. A release needs at least one practice that you kept.'}</span><button type="button" class="btn bk" onclick=${() => cx.set({ step: 'start' })}>Back</button><button type="button" class="btn pri go" ?disabled=${!s.draft} onclick=${() => cx.set({ step: 'release' })}>Go on to release</button></div>`
}
/** A practice that is over: how it went, and the habits to choose from. */
function learned(cx, r, full) {
  if (r.state !== 'done' && !full?.lessons?.length) return html`${note('failed', r.state === 'failed' ? 'The practice could not go on.' : 'The practice stopped.', { more: r.why ?? '' })}<div class="nv-row"><button type="button" class="btn" onclick=${(_e, b) => begin(b, `/trials/${r.id}/more`, {}, 'Go on').then((x) => x && cx.reload())}>Go on</button><button type="button" class="btn qt" onclick=${() => did(() => post(`/trials/${r.id}/throw`), 'Thrown away.').then(() => cx.reload())}>Throw it away</button></div>`
  const l = full?.lessons ?? [], on = l.filter((x) => !x.off)
  const flip = (x) => did(() => inTurn(async () => put(`/trials/${r.id}`, { off: ((await get(`/trials/${r.id}`)).run?.lessons ?? l).filter((y) => (y.id === x.id ? !x.off : y.off)).map((y) => y.id) }))).then(() => cx.reload())
  const keepIt = () => did(() => post(`/trials/${r.id}/keep`), 'Kept. The new version has it now.').then((ok) => ok && cx.reload())
  return html`<p><b>${r.test}</b>: ${r.before ?? 0} of ${r.of ?? 10} right before, <b>${r.right ?? r.before ?? 0}</b> with its new habits.</p>
    ${l.length ? html`<div class="nv-habits" role="group" aria-label="Habits it picked up"><span class="k-lb">Habits it picked up. Keep the ones you like</span>${l.map((x) => html`<label key=${x.id}><input type="checkbox" ?checked=${!x.off} onchange=${() => flip(x)}><span class="k-vo">“${x.text}”</span>${x.up ? chip(`+${x.up} right`, 'ok') : chip('no change')}</label>`)}</div>` : html`<p class="sm">It picked up no habit that helped.</p>`}
    <div class="nv-row"><button type="button" class="btn pri" ?disabled=${!on.length} onclick=${keepIt}>Keep ${on.length === 1 ? 'this habit' : `these ${on.length || ''} habits`}</button><button type="button" class="btn qt" onclick=${() => did(() => post(`/trials/${r.id}/throw`), 'Thrown away. Nothing of it stays.').then(() => cx.reload())}>Throw it away</button></div>`
}

// ---- 3. giving it away
function release(cx, n, d, s) {
  if (!s.draft) return html`${empty('Nothing to release yet', 'A new version is what a practice kept. Keep at least one habit first.', html`<button type="button" class="btn pri" onclick=${() => cx.set({ step: 'train' })}>To the practice</button>`)}`
  const st = cx.state, there = shared(d, s), signedIn = d.account?.state === 'in', as = st.as ?? there?.slug ?? '', target = d.shared?.find((a) => a.slug === as) ?? null
  const by = st.by ?? (kept('genome-by') || d.account?.username || ''), lic = st.licence ?? (kept('genome-licence') || 'cc-by-4.0'), notes = st.notes ?? ''
  const kept_ = s.trains.filter((x) => x.kept)
  const send = async () => {
    cx.set({ busy: true })
    try {
      const q = new URLSearchParams({ with: GIVEN, name: s.name, licence: lic, ...(by.trim() ? { by: by.trim() } : {}), ...(target ? { edition: String(target.latest + 1) } : {}) })
      if (s.draft.files) { const b = await forAll(s.draft.id); if (b?.files) q.set('files', b.files) }
      const { genome } = await get(`/genomes/${s.draft.id}/give?${q}`)
      const { review } = await post(`/evoflock/share${as ? `?agent=${encodeURIComponent(as)}` : ''}`, notes.trim() ? { genome, story: { about: '' }, notes: as ? notes : '' } : genome)
      keep('genome-by', by.trim()); keep('genome-licence', lic)
      cx.set({ busy: false, review })
    } catch (err) { cx.set({ busy: false }); if (err.status !== 401) say(err instanceof TypeError ? 'Evoflock can’t be reached.' : err.message, { bad: true }) }
  }
  const out = st.review ? html`${note('setup', 'It is there as a draft that only you see.', { pic: 'check', more: 'Read it there and publish it. Nothing is public before.' })}<a class="btn pri" href=${st.review} target="_blank" rel="noopener">Read and publish it on evoflock.com</a>`
    : signedIn ? html`<div class="nv-pick"><span class="k-lb" aria-hidden="true">Which agent there</span>${pick({ value: as, label: 'Which agent there', options: [...(d.shared ?? []).map((a) => ({ value: a.slug, label: `${a.name}, as version ${a.latest + 1}` })), { value: '', label: 'A new agent, version 1' }], onchange: (v) => cx.set({ as: v }) })}</div>
        <button type="button" class="btn pri go" ?disabled=${!!st.busy} onclick=${send}>${st.busy ? 'Sending it' : target ? `Share version ${target.latest + 1} on evoflock.com` : 'Share it on evoflock.com'}</button><p class="sm">It arrives there as a draft only you see. You read it and publish it there.</p>`
      : html`<a class="btn pri" href=${cx.href('account', { sub: ['then', location.hash] })}>Sign in to share it</a><p class="sm">Sharing needs an Evoflock account. The file stays here either way.</p>`
  return html`<div class="nv-two"><section class="k-card nv-main"><span class="k-lb">The new version</span><h2>What is new</h2>
      <div class="nv-new">${kept_.map((x) => html`<p key=${x.id}>${chip('Practised', 'ok')}<span>${x.test}: ${x.before ?? 0} of ${x.of ?? 10} right before, ${x.right ?? 0} after</span></p>`)}
        ${s.after ? html`<p>${chip(s.before ? `${s.before.points} to ${s.after.points}` : `${s.after.points} of 100`, 'ok')}<span>Benchmark, measured by you</span></p>` : html`<p>${chip('Not measured')}<span>It goes out without a benchmark. <button type="button" class="tx" onclick=${() => cx.set({ step: 'train' })}>Measure it first</button></span></p>`}</div>
      <div class="nv-form"><label class="k-lb" for="nvn">Your note for people who have ${s.name}</label><textarea id="nvn" class="fd" rows="3" maxlength=${NOTES} placeholder="What is new, in a sentence or two" ?disabled=${!as || !!st.review} oninput=${(_e, f) => cx.set({ notes: f.value })}>${notes}</textarea>${as ? html`<span class="sm">${notes.length} of ${NOTES}</span>` : html`<span class="sm">A first version has no note about what is new.</span>`}</div>
      <div class="nv-by"><div><label class="k-lb" for="nvb">Made by</label><input id="nvb" class="fd" maxlength="80" autocomplete="off" value=${by} oninput=${(_e, f) => cx.set({ by: f.value })}></div><div><span class="k-lb" aria-hidden="true">Others may</span>${pick({ value: lic, label: 'Others may', options: Object.entries(LICENCES).map(([value, label]) => ({ value, label })), onchange: (v) => cx.set({ licence: v }) })}</div></div>
      ${note('setup', 'Memories and dreams never leave this computer.', { pic: 'lock', more: 'The file has the six other genes, and this house signs it.' })}</section>
    <section class="k-card nv-side"><span class="k-lb">Where it goes</span><h2>${target ? `${target.name}, after version ${target.latest}` : `${s.name}, from here on`}</h2>${out}
      <div class="nv-more"><a class="tx" href=${`/api/genomes/${s.draft.id}/file`} download>Save it as a file</a><a class="tx" href=${wakeFrom(cx, s.draft)}>Wake someone new from it</a></div></section></div>
    <div class="nv-foot"><span class="sm">Step 3 of 3</span><button type="button" class="btn bk" onclick=${() => cx.set({ step: 'train' })}>Back</button></div>`
}

// ---- only on evoflock.com: nothing of it is on this computer
function absent(cx, n, d) {
  const t = d.there?.agent ?? d.there, bring = () => did(() => post('/evoflock/bring', { at: n.at })).then((ok) => ok && cx.reload())
  return html`${head({ title: `New version of ${t?.name ?? n.agent}`, stays: false })}<div class="mainx nv"><div class="nv-two"><section class="nv-col nv-none"><span class="k-seat" style="width:124px;height:114px">${creature(null, 92, { awake: false })}</span>
      <h2>${t?.name ?? n.agent} is not on this computer.</h2><p>So the new version starts from the file on evoflock.com${t?.latest ? `, version ${t.latest}` : ''}.</p>
      ${t ? html`<div><button type="button" class="btn pri go" onclick=${bring}>Bring ${t.latest ? `version ${t.latest}` : 'it'} in and go on</button></div>` : note('failed', 'Evoflock can’t be reached, or has no such agent.', { action: html`<button type="button" class="btn" onclick=${() => cx.reload()}>Try again</button>` })}
      <a class="tx" href=${cx.href('arrive')}>Start from a backup of that house</a></section>
    <section class="k-card nv-side"><span class="k-lb">What the file carries</span><h2>Six of its eight genes</h2><ul class="nv-genes">${['Look', 'Nature', 'Voice', 'Who it is', 'Beliefs', 'What it can do'].map((g) => html`<li>${icon('check', 16)}<b>${g}</b></li>`)}${['Memories', 'Dreams'].map((g) => html`<li class="no"><i aria-hidden="true"></i><span>${g}</span><span class="sm">never sent</span></li>`)}</ul>
      <p class="sm">Practice and the benchmark work the same. What it remembered stays where it lived. A backup of that house brings it along.</p></section></div></div>`
}
