// One draft: who it would be, what it can do, and everything for waking it in one place.   #/draft/<its mark>
// How it is trained is its second tab, and each task has a page (draft-training.js).
import { get, of, post } from '../lib/api.js'
import { byId, refresh } from '../lib/house.js'
import { chip, empty, utabs } from '../lib/parts.js'
import { pickOfDraft, signOf } from '../lib/purpose.js'
import { when } from '../lib/time.js'
import { atWork, lineOf } from '../lib/trainings.js'
import { dialog, did, icon, pick, say, toggle } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { cannot } from './birth.js'
import { askShared, askToTrain, bring, colourFor, drafted, inShort, madeBy, measure, partsIn, readAll, sharedAs } from './draft-parts.js'
import { allow, askFiles, filesCard, filesPage, inWords, look } from './draft-files.js'
import { buttons, load as loadTraining, stateChip, task, training } from './draft-training.js'
import { letIt } from './on-task.js'
import { go as toPublish } from './publish-parts.js'

/** "today at 10:12", "yesterday 10:12" */
const at = (ms) => { const w = when(ms); return /^\d/.test(w) && w.length === 5 ? `today at ${w}` : w }
const LONG = [[30, '30 days'], [90, '90 days'], [365, 'A year'], [null, 'No set end']]
const and = (l) => l.join(', ').replace(/, ([^,]*)$/, ' and $1')
const COUNT = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine']
const quiet = (p) => p.catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return null })

/** What the person chose, else what the draft asks for. The internet is only asked for: no file switches it on. */
function chosen(cx) {
  const s = cx.state, d = cx.data, n = d.genome.needs ?? {}, ok = d.models.filter((m) => !cannot(m))
  return { comes: s.comes ?? true, days: s.days === undefined ? 90 : s.days, prog: s.prog ?? !!(s.files || n.programs?.length || n.may?.includes('commands')), asks: !!n.may?.includes('internet'), net: s.net ?? false, memory: Number(s.memory ?? (n.memory > 2 ? 4 : 2)), model: ok.find((m) => m.id === s.model) ?? ok.find((m) => m.id === 'claude') ?? ok[0] ?? null, ok }
}
const why = (n) => (n?.internet ? `“${n.internet}”` : '')
async function wake(cx) {
  const s = cx.state, { draft } = cx.data, c = chosen(cx), m = c.model
  if (s.busy || !m) return
  if (c.asks && s.net === undefined) {
    const how = await dialog({ label: `${draft.name} asks for the internet`, view: (close) => html`<h2 class="dlh">${draft.name} asks for the internet</h2><p class="dlt">${why(cx.data.genome.needs) || 'It doesn’t say why.'}</p><p class="sm">Without it, it can’t do that part of its work. You can change it later in its settings.</p><div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Not now</button><button type="button" class="btn" onclick=${() => close('no')}>Wake it without</button><button type="button" class="btn pri" onclick=${() => close('yes')}>Allow it and wake</button></div>` })
    if (!how) return
    c.net = how === 'yes'
    cx.set({ net: c.net })
  }
  if (cx.data.genome.files?.length && s.files === undefined) {
    cx.set({ busy: 'files', wrong: '' })
    let how
    try {
      const b = await look(cx)
      // files of somebody else have a page and a stricter yes of their own
      if (!b.ours) { cx.set({ busy: null }); return cx.go('brings', { sub: b.id }) }
      how = await askFiles(cx)
    } catch (err) { if (err.status !== 401) cx.set({ busy: null, wrong: err.message }); return }
    cx.set({ busy: null })
    if (how === 'see') cx.go('draft', { sub: [draft.id, 'files'] })
    if (how === null || how === 'see') return
    if (how === 'yes') allow(cx); else cx.set({ files: null })
  }
  cx.set({ busy: 'wake', wrong: '' })
  let id
  try {
    const g = await bring(draft.id)
    id = (await post('/creatures', { runtime: 'container', mode: 'with', lifespanDays: c.comes ? null : c.days, name: draft.name, colour: colourFor(draft.name), from: { genome: g.id, ...(s.files ? { files: s.files } : {}) }, may: [...(c.net ? ['internet'] : []), ...(c.prog ? ['commands'] : [])],
      ...(m.id === 'claude' ? {} : { model: m.id, limit: m.money ? { kind: 'money', day: null, week: null } : { kind: 'time', minutesPerDay: 240 } }) })).creatureId
  } catch (err) { if (err.status !== 401) cx.set({ busy: null, wrong: err.message }); return }
  // it lives from here on: what could not be set is said, and can be set on its page
  const left = []
  if (c.comes) await letIt(id, 15, true).catch((err) => left.push(`It lives here for now: ${err.message}`))
  if (c.memory > 2) await of(id).put('/creature/room', { memory: c.memory }).catch((err) => left.push(`It has 2 GB of memory: ${err.message}`))
  await refresh()
  if (left.length) say(left.join(' '), { bad: true }); else if (c.comes) say(`${draft.name} gets ready. You can give it a task already.`)
  if (!cx.signal.aborted) { if (c.comes) cx.go('home', { c: id }); else cx.go('newborn', { sub: ['born', id] }) }
}
async function first(cx, step) {
  if (cx.state.busy) return
  cx.set({ busy: 'measure' })
  try { await step(await bring(cx.data.draft.id)) } catch (err) { if (err.status !== 401) say(err.message, { bad: true }) }
  cx.set({ busy: null })
}

// ---- its earlier drafts
/** The lines that one has and the other has not. */
export function between(older, newer) {
  const lines = (g) => partsIn(g).flatMap((p) => p.lines.map((l) => ({ title: p.title, text: l.text }))), a = lines(older), b = lines(newer), has = (l, x) => l.some((y) => y.text === x.text && y.title === x.title)
  return { came: b.filter((x) => !has(a, x)), went: a.filter((x) => !has(b, x)) }
}
async function compare(cx) {
  const { draft, genome } = cx.data, st = { id: draft.older[0].id, other: null, wrong: '' }
  let redraw
  const load = async (id) => { st.id = id; st.other = null; st.wrong = ''; redraw?.(); try { const r = await get(`/drafts/${id}`); if (st.id === id) st.other = r } catch (err) { st.wrong = err.message } redraw?.() }
  void load(st.id)
  await dialog({ label: 'Compare the drafts', wide: true, view: (close, draw) => {
    redraw = draw
    const earlier = st.other && st.other.draft.at <= draft.at, d = st.other && (earlier ? between(st.other.genome.genes, genome.genes) : between(genome.genes, st.other.genome.genes))
    if (d) { const [a, b] = earlier ? [st.other.genome, genome] : [genome, st.other.genome], had = (g, f) => g.files?.some((x) => x.path === f.path && x.sha256 === f.sha256), line = (f) => ({ title: 'File', text: f.path }); d.came.push(...(b.files ?? []).filter((f) => !had(a, f)).map(line)); d.went.push(...(a.files ?? []).filter((f) => !had(b, f)).map(line)) }
    const side = (title, l, none, cls) => html`<section class=${`dr-df ${cls}`}><h3>${title}</h3>${l.length ? l.map((x) => html`<p><span class="sm">${x.title}</span><span class="sf">${x.text}</span></p>`) : html`<p class="sm">${none}</p>`}</section>`
    return html`<h2 class="dlh">Two drafts of ${draft.name}</h2><div class="dr-pk"><span class="lab" aria-hidden="true">This one, from ${at(draft.at)}, beside</span>${pick({ value: st.id, label: 'The other draft', options: draft.older.map((o) => ({ value: o.id, label: `The one from ${at(o.at)}` })), onchange: (v) => void load(v) })}</div>
${st.wrong ? html`<p role="alert">${st.wrong}</p>` : !d ? html`<p class="sm" role="status">Reading it.</p>` : html`${side('Only in the newer one', d.came, 'Nothing was added.', 'y')}${side('Only in the older one', d.went, 'Nothing was taken out.', 'n')}`}
<div class="dlb"><button type="button" class="btn" onclick=${() => { close(); cx.go('draft', { sub: st.id }) }}>Open the other one</button><button type="button" class="btn pri" data-safe onclick=${() => close()}>Done</button></div>`
  } })
}
function others(cx) {
  const d = cx.data.draft, n = d.older.length + 1, newer = d.older.filter((o) => o.at > d.at).length
  if (n === 1) return ''
  return html`<section class="k-card dr-old">${icon('M10 3a7 7 0 1 0 .1 0M10 6v4l3 2', 20)}<div><b>${COUNT[n] ?? n} drafts, ${newer ? 'and this is an older one' : 'this is the newest'}</b><span class="sm">${newer ? html`<a href=${cx.href('draft', { sub: d.older[0].id })}>Open the newest one</a>, from ${at(d.older[0].at)}` : `The ${n === 2 ? 'other one is' : 'last one before it is'} from ${at(d.older[0].at)}.`}</span></div><button type="button" class="btn" onclick=${() => void compare(cx)}>Compare them</button></section>`
}

// ---- drawing
/** Its own files: off until they were seen and allowed. */
function filesNeed(cx) {
  const s = cx.state, l = cx.data.genome.files
  if (!l?.length) return ''
  return html`<div class="dr-nd"><span><b>Its own files</b><span class="sm">${s.files ? `${s.files.take.length} of ${l.length} allowed` : `${inWords(l)}. ${s.files === null ? 'It wakes without them' : 'Off until you allow them'}`}</span></span>${toggle({ on: !!s.files, label: 'Its own files', onchange: (v) => { if (v) cx.go('draft', { sub: [cx.data.draft.id, 'files'] }); else cx.set({ files: null }) } })}</div>`
}
function wakeCard(cx) {
  const d = cx.data, c = chosen(cx), n = d.genome.needs ?? {}, s = cx.state, name = d.draft.name
  const way = (on, title, line, v) => html`<button type="button" class="nv-opt" role="radio" aria-checked=${String(on)} onclick=${() => cx.set({ comes: v })}><i aria-hidden="true"></i><span><b>${title}</b><span class="sm">${line}</span></span></button>`
  const need = (key, title, line) => html`<div class="dr-nd"><span><b>${title}</b><span class="sm">${line}</span></span>${toggle({ on: c[key], label: title, onchange: (v) => cx.set({ [key]: v }) })}</div>`
  // one from before drafts said it, or written by hand: nobody knows, and without what its work takes it can't do it
  const silent = !Object.keys(n).length, quietly = silent ? 'It doesn’t say' : 'Not asked for. You can switch it on later'
  const programs = n.programs?.length ? `It works with ${and(n.programs)} on its computer` : n.may?.includes('commands') ? 'It asks for that' : quietly
  return html`<section class="k-card dr-wake"><h2>Wake ${name}</h2><div class="nv-opts" role="radiogroup" aria-label="How should it live?">${way(c.comes, 'Comes for a task', 'Starts when called, hands in and is gone again', true)}${way(!c.comes, 'Lives here', 'Has days of its own, and remembers', false)}</div>
${c.comes ? '' : html`<div class="dr-nd"><b>How long it lives</b>${pick({ label: 'How long it lives', value: String(c.days), options: LONG.map(([v, label]) => ({ value: String(v), label })), onchange: (v) => cx.set({ days: v === 'null' ? null : Number(v) }) })}</div>`}
<h3 class="k-lb">What the draft says it needs</h3>${silent ? html`<p class="dr-odd">${icon('warn', 18)}<span>This draft doesn’t say what it needs. If its work takes programs or the internet, switch them on before you wake it.</span></p>` : ''}${filesNeed(cx)}${need('prog', 'Programs', programs)}${need('net', 'Internet', c.asks ? `It asks for that${n.internet ? `: “${n.internet.replace(/\.$/, '')}”` : ''}${c.net ? '' : '. Off until you allow it'}` : quietly)}
<div class="dr-nd"><span><b>Memory of its computer</b>${n.memory > 2 ? html`<span class="sm">Its work needs ${n.memory} GB</span>` : ''}</span>${pick({ label: 'Memory of its computer', value: String(c.memory), options: [{ value: '2', label: '2 GB' }, { value: '4', label: '4 GB' }], onchange: (v) => cx.set({ memory: v }) })}</div>
<div class="dr-nd"><b>Thinks with</b>${c.ok.length ? pick({ label: 'Thinks with', value: c.model.id, options: c.ok.map((m) => ({ value: m.id, label: m.id === 'claude' ? 'Your Claude plan' : m.name })), onchange: (v) => cx.set({ model: v }) }) : html`<a class="tx" href=${cx.href('models')}>Connect a model</a>`}</div>
${n.connections?.length || n.references?.length ? html`<p class="sm">${[n.connections?.length && `It works with ${and(n.connections)}: you connect that on its page.`, n.references?.length && `With a task it wants from you: ${n.references.join('; ')}.`].filter(Boolean).join(' ')}</p>` : ''}
${s.wrong ? html`<p class="dr-bad" role="alert">${s.wrong}</p>` : ''}<button type="button" class="btn pri go" ?disabled=${!!s.busy || !c.model} onclick=${() => void wake(cx)}>${s.busy === 'wake' ? 'Making it ready…' : `Wake ${name}`}</button><p class="sm dr-mid">You can change all of this later in its settings.</p></section>`
}

export default {
  css: true, every: 4000,
  async load(cx) {
    // while it is trained the page is asked anew every few seconds; what stands in the draft itself never changes
    if (cx.data && !cx.data.none && !cx.again && cx.state.of === cx.sub[0]) return (cx.sub[1] && cx.sub[1] !== 'files') || cx.data.line ? { ...cx.data, ...await loadTraining(cx, cx.data.draft, lineOf) } : cx.data
    cx.state.of = cx.sub[0]
    // whether it is public already is asked beside the rest, and said once it is known
    void askShared().then(() => cx.draw(), () => {})
    const [d, models] = await Promise.all([get(`/drafts/${encodeURIComponent(cx.sub[0] ?? '')}`, cx.signal).catch((err) => { if (err.status === 404) return null; throw err }), quiet(get('/models', cx.signal))])
    return d ? { ...d, models: models?.models ?? [], ...await loadTraining(cx, d.draft, lineOf) } : { none: true }
  },
  // from one tab to the other the draft is known already
  turn(cx) { if (cx.state.of !== cx.sub[0]) { cx.data = null; cx.state = {} } else cx.set({ all: false }); cx.el.scrollTop = 0; void cx.reload() },
  view(cx) {
    const d = cx.data, back = cx.sub[1] ? html`<a class="tx dr-bk" href=${cx.href('untried')}>${icon('back', 16)}Lab</a>` : html`<a class="tx dr-bk" href=${cx.href('agents', { sub: 'drafts' })}>${icon('back', 16)}Drafts</a>`
    if (!d) return ''
    if (d.none) return html`<div class="mainx">${back}<h1 class="vh">A draft</h1>${empty('This draft is not here any more', 'Its file was changed or deleted. The newest ones are in the list.', html`<a class="btn pri" href=${cx.href('agents', { sub: 'drafts' })}>To the drafts</a>`)}</div>`
    if (cx.sub[1] === 'files') return filesPage(cx)
    if (cx.sub[1] === 'task') return task(cx, d.draft, d.line, d.run)
    const { draft, genome, line } = d, tab = cx.sub[1] === 'training', parts = partsIn(genome.genes, d.odd), skills = parts.find((p) => p.gene === 'skills')?.lines ?? [], more = parts.reduce((n, p) => n + p.lines.length, 0) > Math.min(3, skills.length) + (genome.genes.self ? 1 : 0), all = !!cx.state.all, writer = draft.by && byId(draft.by.id), pub = sharedAs(draft.name)
    return html`<div class="mainx dr-pg">${back}<header class="dr-h">${drafted(draft.name, 64, genome.genes.look)}<div><div class="dr-t"><h1>${draft.name}</h1>${line && atWork(line) ? stateChip(line) : html`${chip('Draft')}${pub ? chip(pub.state === 'waits' ? 'Sent to evoflock.com' : 'Published', 'ok') : ''}${line ? stateChip(line) : ''}`}</div><p>${writer ? html`Written by <a href=${cx.href('home', { c: writer.id })}>${madeBy(draft).replace('Written by ', '')}</a>` : madeBy(draft)}, last changed ${at(draft.at)}</p>${pub ? html`<p class="sm dr-pub">${pub.state === 'waits' ? 'It is on evoflock.com, where somebody looks at it before others see it.' : `It is public on evoflock.com, version ${pub.latest}.`} It stays a draft here until you wake it. <a class="tx" href=${cx.href('manage', { sub: pub.slug })}>Manage it there</a></p>` : ''}${draft.category ? html`<div class="ppk">${signOf(draft)}${pickOfDraft(draft, () => { cx.state.of = null; return cx.reload() })}</div>` : ''}</div><div class="tg">${tab && line ? buttons(cx, line) : html`<button type="button" class="btn" ?disabled=${!!cx.state.busy} onclick=${() => void first(cx, (g) => measure(cx, g.id, draft.name))}>Measure it first</button>${line ? '' : html`<button type="button" class="btn" ?disabled=${!!cx.state.busy} onclick=${() => void did(() => askToTrain(cx, draft))}>Train it</button>`}<button type="button" class="btn" onclick=${() => toPublish(cx, 'draft', draft.id)}>${pub ? 'Publish a new version' : 'Publish it'}</button>`}</div></header>${utabs([{ name: 'Read and wake', to: cx.href('draft', { sub: draft.id }), on: !tab }, { name: 'Training', to: cx.href('draft', { sub: [draft.id, 'training'] }), on: tab }], `Pages of ${draft.name}`)}
${draft.prepared?.state === 'waiting' ? html`<section class="pb-by" role="note">${icon('pen', 18)}<div><b>${writer ? madeBy(draft).replace('Written by ', '') : 'Its writer'} prepared its publication</b><p class="sm">What its page on evoflock.com says is written and waits for you. Nothing is public until you publish it.</p></div><button type="button" class="btn" onclick=${() => toPublish(cx, 'draft', draft.id)}>Review it</button></section>` : ''}${tab ? training(cx, draft, line, d.run, { compare: draft.older.length ? () => void compare(cx) : null }) : html`<div class="dr-two"><div class="dr-col">${all ? html`<section class="k-card">${readAll(parts)}<button type="button" class="btn dr-less" onclick=${() => cx.set({ all: false })}>Show less</button></section>`
    : html`${genome.genes.self ? html`<section class="k-card"><h2 class="k-lb">Who it would be</h2><p class="k-vo dr-self">“${genome.genes.self}”</p></section>` : ''}<section class="k-card"><div class="dr-ch"><h2>What it can do</h2>${more ? html`<button type="button" class="btn" onclick=${() => cx.set({ all: true })}>Read all of it</button>` : ''}</div>${skills.length ? html`<ul class="dr-can">${skills.slice(0, 3).map((l) => html`<li class="k-vo">${l.text}</li>`)}</ul>` : html`<p class="sm">It names no skills. ${inShort(genome.genes.self, draft.name) ? 'What it does stands above.' : ''}</p>`}</section>`}
${filesCard(cx)}${d.odd.length ? html`<p class="dr-odd">${icon('warn', 18)}<span>${d.odd.length === 1 ? 'One line is' : `${d.odd.length} lines are`} marked: a command, a link or something like an order. Read ${d.odd.length === 1 ? 'it' : 'them'} before you wake it.</span></p>` : ''}${others(cx)}<button type="button" class="tx dr-less" onclick=${() => void did(async () => { const g = await bring(draft.id), a = document.createElement('a'); a.href = `/api/genomes/${g.id}/file`; a.download = ''; a.click() })}>${icon('save', 16)}Save it as a file</button></div>${wakeCard(cx)}</div>`}</div>`
  },
}
