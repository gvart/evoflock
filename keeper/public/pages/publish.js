// Publishing one agent on evoflock.com, in two steps: read all of it, then its page there.
//   #/publish/draft/<mark>     a draft
//   #/publish/agent/<number>   one that lives here, as it is now
//   #/publish/file/<number>    a file of the lab that was made here
// A further part names the published agent it is a new version of, or "new". The house leaves the file at the site, where nobody
// but its owner sees it; the site takes out what is private; the desktop app reads the rest from the site and shows it here,
// and only the press at the end makes that very file public.
import { get, of, post } from '../lib/api.js'
import { byId, nameOf } from '../lib/house.js'
import { empty } from '../lib/parts.js'
import { icon, pick, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { answerOf } from './genome-card.js'
import { bring, colourFor, measure, partsIn, readAll } from './draft-parts.js'
import { creature } from '../lib/creature.js'
import { CATEGORIES, CHOSEN, cut, desk, deskState, labelOf, leave, LICENCES, MOST, theYes, there, wasPressed } from './publish-parts.js'
import { addsLine } from '../lib/adds.js'
import { forAll, publicCard } from './draft-files.js'

const GIVEN = 'look,nature,voice,self,beliefs,skills'
const kept = () => { try { return localStorage.getItem('genome-licence') } catch { return null } }
const keep = (v) => { try { localStorage.setItem('genome-licence', v) } catch { /* private window */ } }

/** Who it is about: {kind, id, name, creature, genome (its number in the lab)} */
async function source(cx) {
  const [kind, id] = cx.sub
  if (kind === 'draft') { const { draft } = await get(`/drafts/${encodeURIComponent(id ?? '')}`, cx.signal); return { kind, id, name: draft.name, category: draft.category, genome: draft.genome, files: draft.files ?? 0, back: { to: cx.href('draft', { sub: id }), name: draft.name } } }
  if (kind === 'agent') { const c = byId(id); return c && !c.host ? { kind, id, name: CHOSEN.get(String(id))?.name ?? nameOf(c), category: c.category, creature: c, back: { to: cx.href('home', { c: c.id }), name: nameOf(c) } } : null }
  if (kind === 'file') { const { genome } = await get(`/genomes/${encodeURIComponent(id ?? '')}`, cx.signal); return { kind, id, name: genome.name, genome: id, back: { to: cx.href('genome', { sub: 'bring' }), name: 'Files' } } }
  return null
}
/** What was typed for one and not published, while the app is open: measuring it leads away from here, and back. */
const TYPED = new Map()
const target = (cx) => { const d = cx.data, t = cx.state.as ?? cx.sub[2]; return t === 'new' ? null : d.agents.find((a) => (t ? a.slug === t : a.name.trim().toLowerCase() === d.who.name.trim().toLowerCase())) ?? null }

/** Its file, as this house gives it away. */
async function fileOf(cx, licence) {
  const { who, account } = cx.data, t = target(cx), q = new URLSearchParams({ with: GIVEN, name: t?.name ?? who.name, licence, by: account.username, edition: String((t?.latest ?? 0) + 1) })
  if (who.kind === 'draft' && !who.genome) who.genome = (await bring(who.id)).id
  if (who.kind !== 'agent') {
    if (who.brings === undefined) who.brings = await forAll(who.genome)
    if (who.brings?.files && !cx.state.noFiles) q.set('files', who.brings.files)
    return get(`/genomes/${who.genome}/give?${q}`)
  }
  const choice = CHOSEN.get(String(who.id))
  if (choice) { q.set('with', choice.with); if (choice.version) q.set('version', choice.version) }
  const r = await fetch(of(who.id).url(`/genome?${q}`))
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? 'The file could not be made.')
  return r.json()
}
/** Sends it there, and shows what the site made of it. */
async function begin(cx) {
  const s = cx.state
  if (s.busy) return
  cx.set({ busy: true, wrong: '' })
  const old = s.up?.id
  try {
    const t = target(cx), licence = s.form?.licence ?? t?.licence ?? kept() ?? 'cc-by-4.0', { id, review } = await leave(await fileOf(cx, LICENCES.some((l) => l.value === licence) ? licence : 'cc-by-4.0'), t?.slug)
    if (!cx.data.desk) return cx.set({ busy: false, review })
    const r = await desk('read', { id }), { odd } = await post('/evoflock/marks', { genome: r.genome })
    if (cx.signal.aborted) return void desk('drop', { id }).catch(() => {})
    // what was typed stays when it is sent once more; what it is for here counts more than the guess of the site
    const ours = cx.data.who.category
    cx.set({ busy: false, up: { id, r, odd, licence: r.genome.licence }, step: 'read', ticked: false, form: { ...r.form, ...(ours && ours !== 'other' && !target(cx) ? { category: ours } : {}), licence: r.genome.licence ?? 'cc-by-4.0', ...(s.form ?? TYPED.get(cx.sub.join('/'))) } })
    if (old) void desk('drop', { id: old }).catch(() => {})
  } catch (err) {
    // a site from before there were files
    if (/does not take files/.test(err.message) && !s.noFiles) { Object.assign(s, { noFiles: true, old: true, busy: false }); return begin(cx) }
    if (err.status !== 401) cx.set({ busy: false, wrong: err.message })
  }
}
const lacks = (cx) => { const f = cx.state.form, n = f.tagline.trim().length; return n < 10 ? 'Say in ten letters or more what it is good at.' : !CATEGORIES.some((c) => c.value === f.category) ? 'Choose where people find it.' : !f.job.trim() !== !f.answer.trim() ? 'An example needs the job and what it answered.' : '' }
async function publish(cx) {
  const s = cx.state, f = s.form, lack = lacks(cx)
  if (s.busy) return
  if (lack) return cx.set({ wrong: lack })
  cx.set({ busy: true, wrong: '' })
  let id = s.up.id
  try {
    // the licence stands in the file, and the signature covers it: the file is made once more, and must be the same in all else
    if (f.licence !== s.up.licence) id = (await leave(await fileOf(cx, f.licence), target(cx)?.slug)).id
    const r = await desk('publish', { id, read: s.up.id, form: { ...f, name: s.up.r.genome.name } })
    if (id !== s.up.id) void desk('drop', { id: s.up.id }).catch(() => {})
    keep(f.licence); TYPED.delete(s.key)
    s.up = null
    say(r.state === 'waits' ? `${r.name} is there. Somebody at evoflock.com looks at it before others see it.` : `${r.name} is public now.`)
    cx.go('manage', { sub: r.slug })
  } catch (err) { if (id !== s.up?.id) void desk('drop', { id }).catch(() => {}); if (err.status !== 401) cx.set({ busy: false, wrong: err.message }) }
}

// ---- drawing
const steps = (cx, on) => html`<nav class="pb-steps" aria-label="Steps">${[['read', 'Read all of it'], ['page', 'Its page']].map(([k, name], i) => { const done = on === 'page' && k === 'read'; return html`<button type="button" class=${done ? 'done' : ''} aria-current=${k === on ? 'step' : null} ?disabled=${k === 'page' && !cx.state.ticked} onclick=${() => cx.set({ step: k })}><i aria-hidden="true">${done ? icon('check', 14, 2.4) : i + 1}</i>${name}</button>` })}</nav>`
const LEFT = { folder: 'that named a folder of yours', secret: 'that looked like a password or a key', memories: 'of its memories' }
function leftOut(out) {
  const l = out.filter((o) => o.why !== 'memories')
  return l.map((o) => html`<li class="ok">${icon('check', 17)}<span>${(o.count ?? 1) > 1 ? `${o.count} lines` : 'One line'} ${LEFT[o.why] ?? 'that is private'}${o.text ? html`: <span class="sf">“${cut(o.text, 120)}”</span>` : '.'}</span></li>`)
}
/** What the file says it has to have: everybody can read that too. */
const needsOf = (n) => (n ? [...(n.programs ?? []).map((t) => `The program ${t}`), ...(n.references ?? []).map((t) => `From whoever gives it work: ${t}`), ...(n.internet ? [`The internet: ${n.internet}`] : []), ...(n.memory ? [`${n.memory} GB of memory`] : [])] : [])
function readStep(cx) {
  const s = cx.state, g = s.up.r.genome, odd = s.up.odd, needs = needsOf(g.needs), parts = [...partsIn(g.genes, odd), ...(needs.length ? [{ gene: 'needs', title: 'What it needs', lines: needs.map((text) => ({ text, odd: '' })) }] : [])]
  return html`<div class="dr-two pb-read"><section class="k-card"><div><h2>Everybody will see all of this</h2><p class="sm">Look for names of people. The app can’t tell them from other words.</p></div>${readAll(parts)}</section>
<div class="dr-col">${cx.data.who.brings ? html`${publicCard(cx, cx.data.who.brings, !!s.noFiles || !cx.data.who.brings.files)}${cx.data.who.brings.files && !s.old ? html`<button type="button" class="tx" ?disabled=${!!s.busy} onclick=${async () => { const up = s.up; s.noFiles = !s.noFiles; await begin(cx); if (s.up === up) cx.set({ noFiles: !s.noFiles }) }}>${s.busy ? 'Sending it…' : s.noFiles ? 'Publish it with its files' : 'Publish it without its files'}</button>` : s.old ? html`<p class="sm">evoflock.com doesn’t take files yet, so it goes without them.</p>` : ''}` : ''}<section class="k-card"><h2>Left out for you</h2><ul class="pb-l"><li class="ok">${icon('check', 17)}<span>Memories and dreams. They never leave this computer.</span></li>${leftOut(s.up.r.out ?? [])}</ul></section>
${odd.length ? html`<section class="k-card"><h2 class="pb-w">${icon('warn', 19)}${odd.length === 1 ? 'One line' : `${odd.length} lines`} to look at twice</h2><p class="sm">A command, a link or something like an order. People see this mark too, before they wake it.</p></section>` : ''}
<label class="pb-tick"><input type="checkbox" checked=${s.ticked ? '' : null} onchange=${(_e, el) => cx.set({ ticked: el.checked })}><span>I read all of it${cx.data.who.brings?.files && !s.noFiles ? ', its files too' : ''}. It is mine to share, and nothing in it is private.</span></label>
<button type="button" class="btn pri go" ?disabled=${!s.ticked || !!s.busy} onclick=${() => { cx.set({ step: 'page' }); cx.el.scrollTop = 0 }}>Go on to its page</button>${s.wrong ? html`<p class="dr-bad" role="alert">${s.wrong}</p>` : ''}</div></div>`
}
async function jobsFor(cx) { const { jobs } = await get('/jobs', cx.signal).catch(() => ({ jobs: [] })), w = cx.data.who; cx.set({ jobs: jobs.filter((j) => w.creature && String(j.who?.id) === String(w.id) && ['good', 'ready'].includes(j.run?.state) && j.run.result && answerOf(j.run.result)).slice(0, 30) }) }
function pageStep(cx) {
  const s = cx.state, f = s.form, d = cx.data, g = s.up.r.genome, t = target(cx), set = (k) => (v) => { f[k] = v; cx.set({ wrong: '' }) }, bench = g.benchmarks?.filter((b) => b.adds !== undefined && b.adds !== null) ?? []
  if (s.jobs === undefined) { s.jobs = null; void jobsFor(cx) }
  const field = (k, label, hint, rows, more = '') => html`<div class="pb-f"><label for=${`pb-${k}`}>${label}</label>${rows ? html`<textarea id=${`pb-${k}`} class="fd" rows=${rows} maxlength=${MOST[k]} placeholder=${hint} value=${f[k]} oninput=${(_e, el) => set(k)(el.value)}></textarea>` : html`<input id=${`pb-${k}`} class="fd" maxlength=${MOST[k]} autocomplete="off" placeholder=${hint} value=${f[k]} oninput=${(_e, el) => set(k)(el.value)}>`}${more ? html`<span class="sm">${more}</span>` : ''}</div>`
  const take = (id) => { const j = s.jobs.find((x) => String(x.id) === id); Object.assign(f, j ? { job: cut(j.text.replace(/\s+/g, ' ').trim(), MOST.job), answer: cut(answerOf(j.run.result), MOST.answer), model: '' } : { job: '', answer: '', model: '' }); cx.set({ own: id !== '', from: id }) }
  const choices = [{ value: '', label: 'None' }, ...(s.jobs ?? []).map((j) => ({ value: String(j.id), label: cut(j.text.replace(/\s+/g, ' ').trim(), 60) })), { value: 'own', label: 'Write one' }], own = s.own || f.job || f.answer
  const fact = (pic, words) => html`<li>${icon(pic, 17)}<span>${words}</span></li>`
  return html`<div class="dr-two pb-two"><div class="dr-col">${t ? html`<div class="pb-f"><b>A new version of ${t.name}</b><span class="sm">It becomes version ${t.latest + 1}. Its page, its stars and the earlier versions stay.</span></div>${field('notes', 'What is new?', 'What it does better than before', 2)}` : ''}
${field('tagline', 'What is it good at?', 'Music for scenes, quiet where somebody speaks')}
<div class="pb-pair"><div class="pb-f"><label for="pb-cat">Where people find it</label>${pick({ id: 'pb-cat', label: 'Where people find it', value: f.category, options: CATEGORIES, onchange: set('category'), style: 'width:100%' })}</div><div class="pb-f"><label for="pb-lic">What others may do with it</label>${pick({ id: 'pb-lic', label: 'What others may do with it', value: f.licence, options: LICENCES, onchange: set('licence'), style: 'width:100%' })}</div></div>
${s.up.r.page ? html`<p class="sm">Its page on the site has a text of its own. That stays; you can change it under “Manage”.</p>` : field('about', 'About it', 'What it is for, how to ask it, where it is weak', 4, `Up to ${MOST.about} letters. You can make a whole page of it later.`)}
<section class="k-card"><div class="dr-ch"><h2>An example of its work</h2>${pick({ label: 'An example of its work', value: s.from ?? (own ? 'own' : ''), options: choices, onchange: take })}</div>${own ? html`${field('job', 'The job you gave it', '', 2)}${field('answer', 'What it answered', '', 6)}${field('model', 'The model it thought with', '')}<p class="sm">Everybody will read this. Take out names and anything private.</p>` : html`<p class="sm">None yet. One job with its answer says more than any description.</p>`}</section>
<section class="k-card"><div class="dr-ch"><h2>Its grade</h2>${d.who.genome ? html`<button type="button" class="btn" onclick=${() => void measure(cx, d.who.genome, d.who.name)}>Measure it now</button>` : html`<a class="btn" href=${cx.href('benchmarks')}>To the benchmarks</a>`}</div>${bench.length ? html`<ul class="pb-g">${bench.map((b) => html`<li><b>${b.name}</b><span class="sm">${addsLine(b)}${b.on ? `, with ${b.on.id}` : ''}</span></li>`)}</ul>` : html`<p class="sm">Not measured. Its page will say so. Publish it as it is, or measure it first and come back.</p>`}</section></div>
<section class="k-card pb-prev"><h2 class="k-lb">So it stands on evoflock.com</h2><div class="pb-card">${creature(d.who.creature ?? null, 76, { ...(d.who.creature ? {} : { colour: colourFor(d.who.name), body: g.genes.look }), awake: true })}<div><b>${g.name}</b><span>${f.tagline.trim() || 'What it is good at stands here'}</span><span class="sm">By @${d.account.username}, version ${(t?.latest ?? 0) + 1}</span><span class="sm">${labelOf(CATEGORIES, f.category)}</span></div></div>
<ul class="pb-l">${fact('eye', 'Everybody can see it and take it home.')}${fact('lock', 'It is signed, so nobody can change it under your name.')}${fact('undo', 'You can take it off again. Copies that others took stay with them.')}</ul>
${s.wrong ? html`<p class="dr-bad" role="alert">${s.wrong}</p>` : ''}<button type="button" class="btn pri go" ?disabled=${!!s.busy} onclick=${() => void publish(cx)}>${s.busy ? 'Publishing it…' : `Publish ${g.name}`}</button><p class="sm dr-mid">${s.up.r.waits ? 'Somebody at evoflock.com looks at your first agent before others see it.' : 'It is public at once.'}</p></section></div>`
}
/** What is still missing before anything can be shown: an account, or this computer's yes. */
function gate(cx) {
  const { account, desk: v, who } = cx.data, s = cx.state, card = (title, text, action) => html`<section class="k-card pb-gate"><h2>${title}</h2><p>${text}</p>${s.wrong ? html`<p class="dr-bad" role="alert">${s.wrong}</p>` : ''}<div class="tg">${action}</div></section>`
  if (cx.data.away) return card('evoflock.com can’t be asked now', cx.data.away, html`<button type="button" class="btn pri" onclick=${() => void cx.reload()}>Try again</button>`)
  if (account.state !== 'in') return card('Sign in to evoflock.com first', 'An agent is published under your name there. Signing in takes a minute, and you come back here.', html`<a class="btn pri" href=${cx.href('account', { sub: ['then', location.hash] })}>Sign in</a>`)
  if (!v) return s.review ? card('It lies on evoflock.com now', 'Only you can see it. Read it there once more, then publish it.', html`<a class="btn pri" href=${s.review} target="_blank" rel="noopener">Read and publish it</a>`)
    : card('Here you can only send it', 'Publishing from the app needs the Evoflock app on your computer, because the key for it lies there. From here the file goes to evoflock.com, where only you see it until you read and publish it.', html`<button type="button" class="btn pri" ?disabled=${s.busy} onclick=${() => void begin(cx)}>${s.busy ? 'Sending it…' : 'Send it there'}</button>`)
  if (v.state !== 'in' || v.username !== account.username) return card('This computer needs your yes once', 'evoflock.com asks you whether the app on this computer may publish for you. Until then it can only leave files there.', html`<button type="button" class="btn pri" onclick=${async () => { if (await theYes(account.username)) { cx.data.desk = await deskState(); void begin(cx) } }}>Go on</button>`)
  return s.busy ? html`<p class="sm" role="status">evoflock.com looks through it.</p>` : card('evoflock.com looks through it first', `The file of ${who.name} goes there, and what looks private is taken out. Nobody but you sees it, until you read the rest here and publish it.`, html`<button type="button" class="btn pri" onclick=${() => void begin(cx)}>Go on</button>`)
}

export default {
  css: true,
  async load(cx) {
    const who = await source(cx).catch((err) => { if (err.status === 404 || err.status === 400) return null; throw err })
    if (!who) return { none: true }
    const [t, v] = await Promise.all([there(cx.signal).catch((err) => { if (err.status === 401 || err.name === 'AbortError') throw err; return { account: { state: 'out' }, agents: [], away: err.message } }), deskState()])
    return { who, ...t, desk: v }
  },
  drawn(cx) {
    const d = cx.data, s = cx.state
    if (!d || d.none || s.begun) return
    s.begun = true; s.key = cx.sub.join('/')
    // pressed for this on another page, and nothing is missing: the file goes without another question
    if (wasPressed(cx.sub) && d.account.state === 'in' && d.desk?.state === 'in' && d.desk.username === d.account.username) void begin(cx)
  },
  // a file that was read and not published does not stay there
  leave(cx) { const up = cx.state.up; if (up) TYPED.set(cx.state.key, cx.state.form); cx.state.up = null; if (up) void desk('drop', { id: up.id }).catch(() => {}) },
  turn(cx) { this.leave(cx); cx.data = null; cx.state = {}; void cx.reload() },
  view(cx) {
    const d = cx.data, s = cx.state
    if (!d) return ''
    if (d.none) return html`<div class="mainx"><h1 class="vh">Publish</h1>${empty('There is nothing to publish here', 'This agent or draft is not here any more.', html`<a class="btn pri" href=${cx.href('agents', { sub: 'drafts' })}>To the drafts</a>`)}</div>`
    const on = s.up ? s.step : null, t = on ? target(cx) : null
    return html`<div class="mainx dr-pg"><a class="tx dr-bk" href=${d.who.back.to}>${icon('back', 16)}${d.who.back.name}</a><header class="dr-h">${creature(d.who.creature ?? null, 48, d.who.creature ? {} : { colour: colourFor(d.who.name), awake: false })}<div><h1>Publish ${t ? `a new version of ${t.name}` : d.who.name}</h1></div><span class="pb-no">${icon('lock', 16)}Nothing is public yet</span></header>${on ? steps(cx, on) : ''}
${on === 'read' ? readStep(cx) : on === 'page' ? pageStep(cx) : gate(cx)}</div>`
  },
}
