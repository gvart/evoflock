// Publishing one agent on evoflock.com, in three steps: what goes public, its page there, and proof that it works.
//   #/publish/draft/<mark>     a draft
//   #/publish/agent/<number>   one that lives here, as it is now
//   #/publish/file/<number>    a file of the lab that was made here
// A further part names the published agent it is a new version of, or "new". The house leaves the file at the site, where nobody
// but its owner sees it; the site takes out what is private; the desktop app reads the rest from the site and shows it here,
// and only the press at the end makes that very file public.
import { get, of, post } from '../lib/api.js'
import { byId, nameOf } from '../lib/house.js'
import { empty } from '../lib/parts.js'
import { rich } from '../lib/rich.js'
import { date } from '../lib/time.js'
import { icon, pick, say, whole } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { answerOf } from './genome-card.js'
import { askShared, bring, colourFor, measure, partsIn, readAll } from './draft-parts.js'
import { creature } from '../lib/creature.js'
import { brainOf, brains } from './lab-parts.js'
import { CATEGORIES, CATEGORY_TILES, CHOOSER, CHOSEN, cut, desk, deskState, labelOf, leave, LICENCES, MOST, theYes, there, wasPressed } from './publish-parts.js'
import { addsLine } from '../lib/adds.js'
import { filmWrong, fromLab, labWorks, mediaFrom, showPicture } from './publish-media.js'
import { askTraining, house } from '../lib/house.js'
import { forAll, publicCard } from './draft-files.js'

const GIVEN = 'look,nature,voice,self,beliefs,skills'
const kept = () => { try { return localStorage.getItem('genome-licence') } catch { return null } }
const keep = (v) => { try { localStorage.setItem('genome-licence', v) } catch { /* private window */ } }

/** Who it is about: {kind, id, name, creature, genome (its number in the lab)} */
async function source(cx) {
  const [kind, id] = cx.sub
  if (kind === 'draft') { const { draft, prepared } = await get(`/drafts/${encodeURIComponent(id ?? '')}`, cx.signal); return { kind, id, by: draft.by, ...(prepared && prepared.state !== 'done' ? { prepared } : {}), name: draft.name, category: draft.category, genome: draft.genome, files: draft.files ?? 0, back: { to: cx.href('draft', { sub: id }), name: draft.name } } }
  if (kind === 'agent') { const c = byId(id); return c && !c.host ? { kind, id, name: CHOSEN.get(String(id))?.name ?? nameOf(c), category: c.category, creature: c, back: { to: cx.href('home', { c: c.id }), name: nameOf(c) } } : null }
  if (kind === 'file') { const { genome } = await get(`/genomes/${encodeURIComponent(id ?? '')}`, cx.signal); return { kind, id, name: genome.name, genome: id, back: { to: cx.href('genome', { sub: 'bring' }), name: 'Files' } } }
  return null
}
/** What was typed for one and not published, while the app is open: measuring it leads away from here, and back. */
const TYPED = new Map()
/** The same, kept on this computer when somebody chose to publish it later. */
const KEPT = (key) => `publish-form ${key}`
const keptFor = (key) => { try { return JSON.parse(localStorage.getItem(KEPT(key)) ?? 'null') } catch { return null } }
const forget = (key) => { try { localStorage.removeItem(KEPT(key)) } catch { /* private window */ } }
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
  return of(who.id).get(`/genome?${q}`)
}
/** Sends the file there. When no answer came it may lie there already: pressed again, the very same file goes, which the home knows,
 *  and no second one is left on the site. */
async function send(cx, licence, slug) {
  const s = cx.state, key = `${licence} ${slug ?? ''} ${!!s.noFiles}`, held = s.held?.key === key && Date.now() - s.held.at < 600_000 ? s.held.file : null
  s.held = null
  const file = held ?? await fileOf(cx, licence)
  try { return await leave(file, slug) } catch (err) { if (!err.status) s.held = { key, file, at: Date.now() }; throw err }
}
/** The app's key can go while this page is open: the yes was taken back on the site, or the key could not be read after an
 *  update. Then the page asks for the yes again, in place of a line that names no way on. What was typed stays. */
async function unkeyed(cx) {
  if (!cx.data.desk) return false
  const v = await deskState()
  if (!v || (v.state === 'in' && v.username === cx.data.account.username)) return false
  cx.data.desk = v
  cx.set({ busy: false, up: null, wrong: v.trouble ?? '' })
  return true
}
/** Sends it there, and shows what the site made of it. */
/** `again`: only the file is new (its grade came in), so the step, the tick and what was typed stay. True when it is there. */
async function begin(cx, again = false) {
  const s = cx.state
  if (s.busy) return
  cx.set({ busy: true, wrong: '' })
  const old = s.up?.id
  try {
    const t = target(cx), licence = s.form?.licence ?? t?.licence ?? kept() ?? 'cc-by-4.0', { id, review } = await send(cx, LICENCES.some((l) => l.value === licence) ? licence : 'cc-by-4.0', t?.slug)
    if (!cx.data.desk) return cx.set({ busy: false, review })
    const r = await desk('read', { id }), { odd } = await post('/evoflock/marks', { genome: r.genome })
    if (cx.signal.aborted) return void desk('drop', { id }).catch(() => {})
    // what was typed stays when it is sent once more; what it is for here counts more than the guess of the site
    const ours = cx.data.who.category
    const was = s.form ?? TYPED.get(cx.sub.join('/')) ?? keptFor(cx.sub.join('/'))?.form
    // what the agent that wrote it prepared stands in the form; what the person typed since counts more
    const p = cx.data.who.prepared, theirs = p?.state === 'waiting' ? { tagline: p.tagline, ...(p.category ? { category: p.category } : {}), about: p.about, ...(p.example ? p.example : {}), ...(p.notes ? { notes: p.notes } : {}) } : {}
    cx.set({ busy: false, up: { id, r, odd, licence: r.genome.licence }, ...(again && s.up ? {} : { step: 'read', ticked: false, ungraded: false }), form: { ...r.form, ...(ours && ours !== 'other' && !target(cx) ? { category: ours } : {}), licence: r.genome.licence ?? 'cc-by-4.0', ...theirs, ...was } })
    if (old) void desk('drop', { id: old }).catch(() => {})
    return true
  } catch (err) {
    // a site from before there were files
    if (/does not take files/.test(err.message) && !s.noFiles) { Object.assign(s, { noFiles: true, old: true, busy: false }); return begin(cx, again) }
    if (err.status !== 401 && !(await unkeyed(cx))) cx.set({ busy: false, wrong: again ? `Its grade is there, but the file with it could not be sent. ${whole(err.message)}` : err.message })
    return false
  }
}
const lacks = (cx, page = false) => { const f = cx.state.form, n = f.tagline.trim().length; return !page && filmWrong(f.film) ? filmWrong(f.film) : n < 10 ? 'Say in ten letters or more what it is good at.' : !CATEGORIES.some((c) => c.value === f.category) ? 'Choose where people find it.' : !page && !f.job.trim() !== !f.answer.trim() ? 'An example needs the job and what it answered.' : '' }
/** A text that is long, or has parts that the site fills in, is its whole page there; a short one is the note of its maker. */
const isPage = (cx) => { const t = cx.state.form.about; return !cx.state.up.r.page && (t.length > MOST.about || /^::[a-z]/m.test(t)) }
async function publish(cx) {
  const s = cx.state, f = s.form, lack = lacks(cx)
  if (s.busy) return
  if (lack) return cx.set({ wrong: lack })
  // measured here, and the file that would be public knows nothing of it yet
  if (s.ungraded && !(await grade(cx))) return
  cx.set({ busy: true, wrong: '' })
  let id = s.up.id
  try {
    // the licence stands in the file, and the signature covers it: the file is made once more, and must be the same in all else
    if (f.licence !== s.up.licence) id = (await send(cx, f.licence, target(cx)?.slug)).id
    const whole = isPage(cx), x = f.job.trim() ? s.facts : null, show = s.show ?? {}
    const r = await desk('publish', { id, read: s.up.id, form: { ...f, name: s.up.r.genome.name, ...(whole ? { about: '' } : {}), ...(x && show.time && x.took ? { took: String(x.took) } : {}), ...(x && show.time && x.steps ? { steps: String(x.steps) } : {}), ...(x && show.made && x.made.length ? { made: cut(x.made.join(', '), 300) } : {}) } })
    if (id !== s.up.id) void desk('drop', { id: s.up.id }).catch(() => {})
    keep(f.licence); TYPED.delete(s.key); forget(s.key)
    if (cx.data.who.prepared?.state === 'waiting') void post(`/drafts/${cx.data.who.id}/prepared`, { done: true }).catch(() => {})
    clearTimeout(s.timer)
    s.up = null
    let text = ''
    // its text as a whole page, and what the example shows besides words, go in one change after it is there
    const m = f.job.trim() ? s.media : null, film = f.job.trim() ? (f.film ?? '').trim() : '', more = m || film ? { example: { job: f.job, answer: f.answer, model: f.model, ...(film ? { film } : {}), ...(m ? { [m.kind]: m.data } : {}) } } : {}
    if (whole || m || film) try {
      const got = (await desk('change', { slug: r.slug, page: { ...(whole ? { text: f.about } : {}), ...more } }))?.example ?? {}
      // a site that doesn't know them yet says yes and keeps none, so its answer is read
      const lost = [m && got.media?.kind !== m.kind ? `The ${m.kind}` : '', film && !got.film ? 'The film' : ''].filter(Boolean)
      if (lost.length) text = ` ${lost.join(' and ').replace(' and The', ' and the')} of its example ${lost.length > 1 ? 'were' : 'was'} not kept by evoflock.com, so the page shows the example without.`
    } catch (err) { text = ` ${whole ? 'The text of its page' : 'The picture, sound or film of its example'} was not saved (${err.message}); add it under “Manage”.` }
    say(`${r.state === 'waits' ? `${r.name} is there. Somebody at evoflock.com looks at it before others see it.` : `${r.name} is public now.`}${text}`, text ? { bad: true } : undefined)
    void askShared().catch(() => {})
    cx.go('manage', { sub: r.slug })
  } catch (err) { s.unsure = /can’t tell whether/.test(err.message); if (id !== s.up?.id) void desk('drop', { id }).catch(() => {}); if (err.status !== 401 && !(await unkeyed(cx))) cx.set({ busy: false, wrong: err.message }) }
}
/** The agent that wrote the draft hears what to change, and what it prepared waits no more. */
async function sendBack(cx) {
  const s = cx.state, who = cx.data.who, note = (s.back ?? '').trim()
  if (!note) return cx.set({ backWrong: 'Say what it should change.' })
  try { await post(`/drafts/${who.id}/prepared`, { back: note }) } catch (err) { return cx.set({ backWrong: err.message }) }
  TYPED.delete(s.key); forget(s.key)
  say(`Sent back to ${who.by?.name ?? 'the agent that wrote it'}. It is told what you said.`)
  location.hash = who.back.to.replace(/^[^#]*#/, '#')
}
/** Whose words stand in the form, with what that one wants looked at, and the way to send them back. */
function writtenBy(cx) {
  const s = cx.state, who = cx.data.who, p = who.prepared, name = who.by?.name ?? 'The agent that wrote it'
  if (!p) return ''
  if (p.state === 'back') return html`<section class="pb-by" role="note">${icon('undo', 18)}<div><b>You sent back what ${name} prepared</b><p class="sm">${p.said ? `You said: “${p.said}” ` : ''}What it writes next stands here. Until then the form is yours to fill in.</p></div></section>`
  return html`<section class="pb-by" role="note">${icon('pen', 18)}<div><b>Written by ${name}, ${date(p.at)}</b><p class="sm">The words on “Its page” and the example are its draft. Read them and change what you like. Only you can publish.</p>${p.note ? html`<p class="sf">“${p.note}”</p>` : ''}
${s.backOpen ? html`<label class="pb-bk"><span class="k-lb">What should it change?</span><textarea class="fd" rows="2" maxlength="500" oninput=${(e) => { s.back = e.target.value; if (s.backWrong) cx.set({ backWrong: '' }) }}>${s.back ?? ''}</textarea></label>${s.backWrong ? html`<p class="bad sm" role="alert">${s.backWrong}</p>` : ''}<div class="pb-nav"><button class="btn" onclick=${() => void sendBack(cx)}>Send it back</button><button class="tx" onclick=${() => cx.set({ backOpen: false, backWrong: '' })}>Keep reading</button></div>` : ''}</div>
${s.backOpen ? '' : html`<button class="btn sm" onclick=${() => cx.set({ backOpen: true })}>Send back</button>`}</section>`
}
/** Keeps what was filled in on this computer and leaves. Nothing is public, and the file on the site is dropped as on every leaving. */
function later(cx) {
  const s = cx.state
  try { localStorage.setItem(KEPT(s.key), JSON.stringify({ form: s.form, at: Date.now() })) } catch { /* private window: it stays while the app is open */ }
  say(`Saved on this computer. Open “Publish” for ${cx.data.who.name} again to go on.`)
  location.hash = cx.data.who.back.to.replace(/^[^#]*#/, '#')
}

// ---- drawing
const STEPS = [['read', 'What goes public'], ['page', 'Its page'], ['proof', 'Proof it works']]
const steps = (cx, on) => { const at = STEPS.findIndex(([k]) => k === on); return html`<nav class="pb-steps" aria-label="Steps">${STEPS.map(([k, name], i) => { const done = i < at; return html`<button type="button" class=${done ? 'done' : ''} aria-current=${k === on ? 'step' : null} ?disabled=${i > 0 && !cx.state.ticked} onclick=${() => to(cx, k)}><i aria-hidden="true">${done ? icon('check', 14, 2.4) : i + 1}</i>${name}</button>` })}</nav>` }
/** Goes to a step. Past its page only once that says what it is good at and where people find it. */
function to(cx, k) { const lack = k === 'proof' ? lacks(cx, true) : ''; cx.set(lack ? { step: 'page', wrong: lack } : { step: k, wrong: '' }); cx.el.scrollTop = 0 }
const things = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`
const LEFT = { folder: 'that named a folder of yours', secret: 'that looked like a password or a key', memories: 'of its memories' }
function leftOut(out) {
  const l = out.filter((o) => o.why !== 'memories')
  return l.map((o) => html`<li class="ok">${icon('check', 17)}<span>${(o.count ?? 1) > 1 ? `${o.count} lines` : 'One line'} ${LEFT[o.why] ?? 'that is private'}${o.text ? html`: <span class="sf">“${cut(o.text, 120)}”</span>` : '.'}</span></li>`)
}
/** What the file says it has to have: everybody can read that too. */
const needsOf = (n) => (n ? [...(n.programs ?? []).map((t) => `The program ${t}`), ...(n.references ?? []).map((t) => `From whoever gives it work: ${t}`), ...(n.internet ? [`The internet: ${n.internet}`] : []), ...(n.memory ? [`${n.memory} GB of memory`] : [])] : [])
const partsOf = (cx) => { const g = cx.state.up.r.genome, needs = needsOf(g.needs); return [...partsIn(g.genes, cx.state.up.odd), ...(needs.length ? [{ gene: 'needs', title: 'What it needs', lines: needs.map((text) => ({ text, odd: '' })) }] : [])] }
const tile = (label, big, line) => html`<div class="k-card"><h3 class="k-lb">${label}</h3><p class="k-num">${big}</p><p class="sm">${line}</p></div>`
function readStep(cx) {
  const s = cx.state, odd = s.up.odd, out = s.up.r.out ?? [], parts = partsOf(cx), lines = parts.reduce((n, p) => n + p.lines.length, 0), b = cx.data.who.brings, files = b?.files && !s.noFiles ? b.go.length : 0
  const taken = out.filter((o) => o.why !== 'memories').reduce((n, o) => n + (o.count ?? 1), 0), kept = out.filter((o) => o.why === 'memories').reduce((n, o) => n + (o.count ?? 0), 0)
  const q = (s.q ?? '').trim().toLowerCase(), has = (l) => l.text.toLowerCase().includes(q), found = q ? parts.reduce((n, p) => n + p.lines.filter(has).length, 0) : 0
  const part = (p) => { const l = [...p.lines].sort((x, y) => Number(!!y.odd) - Number(!!x.odd)).filter((x) => !q || has(x)), marked = p.lines.some((x) => x.odd)
    return !l.length ? '' : html`<details class="pb-d" key=${p.gene} open=${marked || q ? '' : null}><summary><b>${p.title}</b><span class="sm">${things(p.lines.length, 'line')}</span><span class="pb-d1">${marked ? html`<span class="pb-dw">${icon('warn', 16)}Look at it twice</span>` : cut(p.lines[0].text.replace(/\s+/g, ' '), 90)}</span></summary>
<div>${l.map((x) => html`<p class=${x.odd ? 'odd' : ''}>${x.odd ? icon('warn', 17) : ''}<span class="sf">${x.text}${x.odd ? html`<span class="sm">This ${x.odd}.</span>` : ''}</span></p>`)}</div></details>` }
  return html`<div class="pb-tiles pb-sum">${tile('Goes public', things(lines, 'line'), `in ${things(parts.length, 'part')}${files ? `, and ${things(files, 'file')}` : ''}`)}${tile('Stays here', kept ? kept : 'All', kept ? 'memories and dreams, never sent' : 'memories and dreams never leave this computer')}${tile('Taken out as private', taken ? things(taken, 'line') : 'Nothing', taken ? 'you can read them here' : 'nothing in it looked private')}${tile('Look at twice', odd.length ? things(odd.length, 'line') : 'Nothing', odd.length ? 'a command, a link or an order; people see the mark' : 'no command, link or order in it')}</div>
<div class="dr-two pb-read"><section class="k-card"><div class="pb-rh"><h2>Everything in the file</h2><label class="pb-q">${icon('find', 16)}<span class="vh">Find a name or a word</span><input class="fd" type="search" autocomplete="off" placeholder="Find a name or a word" value=${s.q ?? ''} oninput=${(_e, el) => cx.set({ q: el.value })}></label></div>
${q ? html`<p class="sm" role="status">${found ? `${things(found, 'line')} ${found === 1 ? 'has' : 'have'} “${s.q.trim()}”.` : `No line has “${s.q.trim()}”.`}</p>` : ''}<div class="pb-ds">${parts.map(part)}</div></section>
<div class="dr-col">${b ? html`${publicCard(cx, b, !!s.noFiles || !b.files)}${b.files && !s.old ? html`<button type="button" class="tx" ?disabled=${!!s.busy} onclick=${async () => { const up = s.up; s.noFiles = !s.noFiles; await begin(cx); if (s.up === up) cx.set({ noFiles: !s.noFiles }) }}>${s.busy ? 'Sending it…' : s.noFiles ? 'Publish it with its files' : 'Publish it without its files'}</button>` : s.old ? html`<p class="sm">evoflock.com doesn’t take files yet, so it goes without them.</p>` : ''}` : ''}
<section class="k-card"><h2>Taken out before anybody sees it</h2><ul class="pb-l"><li class="ok">${icon('check', 17)}<span>Memories and dreams. They never leave this computer.</span></li>${leftOut(out)}</ul></section>
<section class="k-card"><p class="sm">The app can’t tell names of people from other words. Search for them.</p><label class="pb-tick"><input type="checkbox" checked=${s.ticked ? '' : null} onchange=${(_e, el) => cx.set({ ticked: el.checked })}><span>I read all of it${files ? ', its files too' : ''}. It is mine to share, and nothing in it is private.</span></label>
<button type="button" class="btn pri go" ?disabled=${!s.ticked || !!s.busy} onclick=${() => to(cx, 'page')}>Go on to its page</button>${s.wrong ? html`<p class="dr-bad" role="alert">${s.wrong}</p>` : ''}</section>
<p class="sm">Step 1 of 3. The file lies on evoflock.com, where only you see it. You can stop at any step, and nothing is published.</p></div></div>`
}

// ---- its page
const SIGNS = { bold: 'M6 4h5a3 3 0 0 1 0 6H6zM6 10h6a3 3 0 0 1 0 6H6z', italic: 'M8 4h6M6 16h6M11.5 4l-3 12', heading: 'M4 4v12M12 4v12M4 10h8M16 9v7', list: 'M8 5h9M8 10h9M8 15h9M3.5 5h.01M3.5 10h.01M3.5 15h.01', quote: 'M4 14c1.7-.8 2.5-2.5 2.5-5H4V5.5h4.5V10c0 2.5-1.7 4-4.500 4zM11.500 14c1.7-.8 2.5-2.5 2.5-5h-2.5V5.5H16V10c0 2.500-1.700 4-4.500 4z', link: 'M8.5 11.5a3.3 3.3 0 0 0 4.7 0l2.5-2.5a3.3 3.300 0 0 0-4.700-4.700l-.8.8M11.500 8.500a3.300 3.300 0 0 0-4.700 0l-2.500 2.500a3.300 3.300 0 0 0 4.700 4.700l.8-.8', out: 'M11 4h5v5M16 4l-7 7M9 5H4v11h11v-5' }
/** What the bar over the text puts around the chosen words, or at the start of their line. */
const MARKS = [['bold', 'Bold', '**', '**', 'important'], ['italic', 'Italic', '*', '*', 'words'], ['heading', 'Heading', '## ', '', 'A heading', true], ['list', 'List', '- ', '', 'One thing', true], ['quote', 'Quote', '> ', '', 'What somebody said', true], ['link', 'Link', '[', '](https://)', 'words']]
/** Parts that evoflock.com fills in by itself, each on a line of its own. */
const BLOCKS = [['example', 'Its example'], ['skills', 'What it can do'], ['nature', 'Its nature'], ['tests', 'Its tests'], ['family', 'Its family']]
function mark(el, [, , before, after, hold, line], put) {
  const t = el.value, a = el.selectionStart ?? t.length, b = el.selectionEnd ?? a, at = line ? t.lastIndexOf('\n', a - 1) + 1 : a, mid = line ? t.slice(at, b) || hold : t.slice(a, b) || hold, lead = line && at > 0 && t[at - 2] !== '\n' && before === '## ' ? '\n' : ''
  put(`${t.slice(0, at)}${lead}${before}${mid}${after}${t.slice(Math.max(b, at))}`.slice(0, MOST.page))
  requestAnimationFrame(() => { el.focus(); const from = at + lead.length + before.length; el.setSelectionRange(from, from + mid.length) })
}
const blockIn = (el, name, put) => { const t = el.value.replace(/\s+$/, ''); put(`${t}${t ? '\n\n' : ''}::${name}\n`.slice(0, MOST.page)) }
/** The text as the site will show it. What the site fills in stands as a grey line. */
function shown(text) {
  const out = []; let words = []
  const flush = () => { if (words.join('').trim()) out.push(rich(words.join('\n'))); words = [] }
  for (const l of text.split('\n')) { const m = /^::([a-z]+)\b/.exec(l), b = m && BLOCKS.find(([k]) => k === m[1]); if (b) { flush(); out.push(html`<p class="pb-bl">${b[1]} stands here</p>`) } else if (!/^(:::|\+\+\+)/.test(l)) words.push(l) }
  flush()
  return out
}
function pageStep(cx) {
  const s = cx.state, f = s.form, d = cx.data, g = s.up.r.genome, t = target(cx), set = (k) => (v) => { f[k] = v; cx.set({ wrong: '' }) }
  const field = (k, label, hint, rows, more = '') => html`<div class="pb-f"><label for=${`pb-${k}`}>${label}</label>${rows ? html`<textarea id=${`pb-${k}`} class="fd" rows=${rows} maxlength=${MOST[k]} placeholder=${hint} value=${f[k]} oninput=${(_e, el) => set(k)(el.value)}></textarea>` : html`<input id=${`pb-${k}`} class="fd" maxlength=${MOST[k]} autocomplete="off" placeholder=${hint} value=${f[k]} oninput=${(_e, el) => set(k)(el.value)}>`}${more ? html`<span class="sm">${more}</span>` : ''}</div>`
  const box = () => cx.el.querySelector('#pb-about'), lic = LICENCES.find((l) => l.value === f.licence)
  const about = s.up.r.page ? html`<p class="sm">Its page on the site has a text of its own. That stays; you can change it under “Manage”.</p>` : html`<div class="pb-f"><div class="pb-fh"><label for="pb-about">About it</label><span class="wseg" role="group" aria-label="Write or preview">${[['Write', false], ['Preview', true]].map(([name, see]) => html`<button type="button" aria-pressed=${String(!!s.see === see)} onclick=${() => cx.set({ see })}>${name}</button>`)}</span></div>
${s.see ? html`<div class="pb-see rch">${f.about.trim() ? shown(f.about) : html`<p class="sm">Nothing is written yet.</p>`}</div>` : html`<div class="pb-ed"><div class="pb-tb" role="toolbar" aria-label="Form of the text">${MARKS.map((m) => html`<button type="button" class="pb-tbb" aria-label=${m[1]} data-tip=${m[1]} onclick=${() => mark(box(), m, set('about'))}>${icon(SIGNS[m[0]], 18)}</button>`)}<span class="pb-tbs" aria-hidden="true"></span>${pick({ label: 'Add a part from Evoflock', value: '', options: [{ value: '', label: 'Add from Evoflock' }, ...BLOCKS.map(([value, label]) => ({ value, label }))], onchange: (v) => { if (v) blockIn(box(), v, set('about')) } })}</div>
<textarea id="pb-about" class="fd" rows="9" maxlength=${MOST.page} placeholder="What it is for, how to ask it, where it is weak" value=${f.about} oninput=${(_e, el) => set('about')(el.value)}></textarea></div>`}
<span class="sm">${f.about.length.toLocaleString('en-GB')} of ${MOST.page.toLocaleString('en-GB')} letters. Markdown works. A part “from Evoflock” is filled in by the site. Pictures are added on evoflock.com.</span></div>`
  return html`<div class="dr-two pb-two"><div class="dr-col">${t ? html`<div class="pb-f"><b>A new version of ${t.name}</b><span class="sm">It becomes version ${t.latest + 1}. Its page, its stars and the earlier versions stay.</span></div>${field('notes', 'What is new?', 'What it does better than before', 2)}` : ''}
${field('tagline', 'What is it good at?', 'Music for scenes, quiet where somebody speaks')}
<div class="pb-f"><span class="pb-lab" id="pb-cat">Where people find it</span><div class="pb-cats" role="radiogroup" aria-labelledby="pb-cat">${CATEGORY_TILES.map((c) => html`<button type="button" role="radio" aria-checked=${String(c.value === f.category)} aria-label=${c.label} onclick=${() => set('category')(c.value)}>${icon(c.sign, 18)}<span>${c.word}</span></button>`)}</div></div>
<div class="pb-f"><div class="pb-fh"><span class="pb-lab" id="pb-lic">Licence</span><a class="tx" href=${CHOOSER} target="_blank" rel="noopener">Help me choose${icon(SIGNS.out, 15)}</a></div><div class="pb-lics" role="radiogroup" aria-labelledby="pb-lic">${LICENCES.map((l) => html`<div class=${l.value === f.licence ? 'on' : ''}><button type="button" role="radio" aria-checked=${String(l.value === f.licence)} onclick=${() => set('licence')(l.value)}><b>${l.label} <span>${l.word}</span></b><span class="sm">${l.says}</span></button><a class="tx" href=${l.link} target="_blank" rel="noopener" aria-label=${`Read the licence ${l.label}`}>Read the licence${icon(SIGNS.out, 15)}</a></div>`)}</div></div>
${about}</div>
<section class="k-card pb-prev"><h2 class="k-lb">So it stands on evoflock.com</h2><div class="pb-card">${creature(d.who.creature ?? null, 76, { ...(d.who.creature ? {} : { colour: colourFor(d.who.name), body: g.genes.look }), awake: true })}<div><b>${g.name}</b><span>${f.tagline.trim() || 'What it is good at stands here'}</span><span class="sm">By @${d.account.username}, version ${(t?.latest ?? 0) + 1}</span><span class="sm">${[CATEGORY_TILES.find((c) => c.value === f.category)?.word, lic?.label].filter(Boolean).join(', ')}</span></div></div>
${!s.up.r.page && f.about.trim() ? html`<div class="pb-see rch">${shown(f.about)}</div>` : ''}
${s.wrong ? html`<p class="dr-bad" role="alert">${s.wrong}</p>` : ''}<div class="pb-nav"><button type="button" class="btn" onclick=${() => to(cx, 'read')}>Back</button><button type="button" class="btn pri go" onclick=${() => to(cx, 'proof')}>Go on to proof</button></div></section></div>`
}

// ---- proof
async function jobsFor(cx) { const r = await get('/jobs', cx.signal).catch(() => null), w = cx.data.who, jobs = r?.jobs ?? []; cx.set({ jobsLost: !r, jobs: jobs.filter((j) => w.creature && String(j.who?.id) === String(w.id) && ['good', 'ready'].includes(j.run?.state) && j.run.result && answerOf(j.run.result)).slice(0, 30) }) }
async function modelsFor(cx) { const l = await brains(cx.signal).catch(() => []); cx.set({ models: l.map((m) => m.name), model: l.find((m) => m.id === brainOf(l))?.name ?? '' }) }
const took = (ms) => { const sec = Math.round(ms / 1000); return sec < 60 ? `${sec} s` : sec < 3600 ? `${Math.floor(sec / 60)} min ${sec % 60} s` : `${Math.floor(sec / 3600)} h ${Math.round((sec % 3600) / 60)} min` }
/** What a finished job says of itself besides its words: how long it took, in how many steps, and what it made. */
const factsOf = (j) => { const r = j.run, ms = r.endedAt && r.takenAt ? r.endedAt - r.takenAt : 0; return { at: r.endedAt ?? r.since, took: ms > 0 ? ms : 0, steps: r.result.how?.length ?? 0, made: (r.result.files ?? []).map((x) => x.name).filter(Boolean) } }
/** The benchmarks of this file that are on their way: asked again while one runs, and the file is made anew when one is done. */
async function watch(cx) {
  const s = cx.state, key = `g ${cx.data.who.genome}`
  clearTimeout(s.timer)
  const { runs } = await get('/trials', cx.signal).catch(() => ({ runs: null }))
  if (cx.signal.aborted || !s.up) return
  // one answer that got lost is no reason to stop looking
  if (!runs) { clearTimeout(s.timer); s.timer = setTimeout(() => void watch(cx), 4000); return }
  const mine = runs.filter((r) => r.kind === 'bench' && r.takers?.includes(key)), going = mine.filter((r) => r.state === 'running' || r.state === 'planned'), was = s.going ?? []
  const ended = was.filter((id) => !going.some((r) => r.id === id)), good = ended.some((id) => mine.find((r) => r.id === id)?.state === 'done'), bad = ended.map((id) => mine.find((r) => r.id === id)).find((r) => r && r.state !== 'done')
  cx.set({ runs: going, going: going.map((r) => r.id), ...(bad ? { wrong: `The benchmark stopped${bad.why ? `: ${bad.why}` : '.'}` } : {}) })
  // its grade stands in the file, so the file is made once more; what was typed and ticked stays
  if (good) { s.ungraded = true; s.held = null }
  if (s.ungraded) await grade(cx)
  clearTimeout(s.timer)
  if (!cx.signal.aborted && s.up && (going.length || s.ungraded)) s.timer = setTimeout(() => void watch(cx), going.length ? 4000 : 10_000)
}
/** The file once more, with its new grade in it. True when that is what would be public. */
async function grade(cx) { if (await begin(cx, true)) cx.state.ungraded = false; return !cx.state.ungraded }
async function measureHere(cx) { const w = cx.data.who; if (await measure(cx, w.genome, w.name, true)) void watch(cx) }
const plus = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0')
function proofStep(cx) {
  const s = cx.state, f = s.form, d = cx.data, g = s.up.r.genome, t = target(cx), set = (k) => (v) => { f[k] = v; cx.set({ wrong: '' }) }, bench = g.benchmarks?.filter((b) => b.adds !== undefined && b.adds !== null) ?? [], going = s.runs ?? []
  if (s.jobs === undefined) { s.jobs = null; void jobsFor(cx) }
  if (s.models === undefined) { s.models = null; void modelsFor(cx) }
  if (s.going === undefined && d.who.genome) { s.going = []; void watch(cx) }
  const field = (k, label, rows) => html`<div class="pb-f"><label for=${`pb-${k}`}>${label}</label>${rows ? html`<textarea id=${`pb-${k}`} class="fd" rows=${rows} maxlength=${MOST[k]} value=${f[k]} oninput=${(_e, el) => set(k)(el.value)}></textarea>` : html`<input id=${`pb-${k}`} class="fd" maxlength=${MOST[k]} autocomplete="off" value=${f[k]} oninput=${(_e, el) => set(k)(el.value)}>`}</div>`
  const take = (id) => { const j = s.jobs.find((x) => String(x.id) === id); Object.assign(f, j ? { job: cut(j.text.replace(/\s+/g, ' ').trim(), MOST.job), answer: cut(answerOf(j.run.result), MOST.answer), model: s.model ?? '' } : { job: '', answer: '', model: id === 'own' ? s.model ?? '' : '' }); cx.set({ own: id !== '', from: id, facts: j ? factsOf(j) : null, show: { time: true, made: true } }) }
  const choices = [{ value: '', label: 'None' }, ...(s.jobs ?? []).map((j) => ({ value: String(j.id), label: cut(j.text.replace(/\s+/g, ' ').trim(), 60) })), { value: 'own', label: 'Write one' }], own = s.own || f.job || f.answer, x = s.facts, show = s.show ?? {}
  const names = [...new Set([...(s.models ?? []), ...bench.map((b) => b.on?.id).filter(Boolean), ...(f.model ? [f.model] : [])])], tick = (k, label) => html`<label class="pb-tk"><input type="checkbox" checked=${show[k] ? '' : null} onchange=${(_e, el) => cx.set({ show: { ...show, [k]: el.checked } })}><span>${label}</span></label>`
  if (s.lab === undefined) { s.lab = true; if (d.who.kind === 'draft' && !house.training) void askTraining().then(() => cx.draw()) }
  const works = d.who.kind === 'draft' ? labWorks({ name: d.who.name, by: d.who.by }).filter((w) => !/^video\//.test(w.type)) : [], m = s.media
  const taken = async (make) => { cx.set({ mediaBusy: true, mediaWrong: '' }); try { const got = await make(); if (s.media?.url) URL.revokeObjectURL(s.media.url); cx.set({ media: got, mediaBusy: false }) } catch (err) { cx.set({ mediaBusy: false, mediaWrong: err.message }) } }
  const shows = html`<div class="pb-f pb-mm"><span class="pb-lab" id="pb-sl">What it made, to show</span>
${m ? html`<div class="pb-mp">${m.kind === 'picture' ? html`<canvas id="pb-cv" role="img" aria-label=${`The picture ${m.name}`}></canvas>` : html`<audio controls preload="metadata" src=${m.url} aria-label=${`The sound ${m.name}`}></audio>`}<div><b class="el">${m.name}</b><button type="button" class="tx" onclick=${() => { if (m.url) URL.revokeObjectURL(m.url); cx.set({ media: null }) }}>Take it out</button></div></div>`
  : html`<div class="pb-ma"><label class="btn">${icon('plus', 16)}${s.mediaBusy ? 'Reading it…' : 'Add a picture or a sound'}<input class="vh" type="file" accept="image/png,image/jpeg,image/webp,audio/mpeg,.mp3" ?disabled=${!!s.mediaBusy} onchange=${(_e, el) => { const file = el.files?.[0]; el.value = ''; if (file) void taken(() => mediaFrom(file, file.name)) }}></label>${works.length ? pick({ label: 'A work from the Lab', value: '', options: [{ value: '', label: 'From the Lab' }, ...works.map((w) => ({ value: w.id, label: `Version ${w.version}: ${w.name}` }))], onchange: (id) => { const w = works.find((y) => y.id === id); if (w) void taken(() => fromLab(w)) } }) : ''}</div>`}
${s.mediaWrong ? html`<p class="dr-bad" role="alert">${s.mediaWrong}</p>` : ''}
<label for="pb-film">A film of it, by its address</label><input id="pb-film" class="fd" type="url" inputmode="url" maxlength="300" autocomplete="off" placeholder="https://" value=${f.film ?? ''} oninput=${(_e, el) => set('film')(el.value)}>
<p class="sm">One picture or one sound is kept on evoflock.com, small and without its hidden notes. A film stays where you put it, such as YouTube, and its page links there.</p></div>`
  const example = html`<section class="k-card"><div class="dr-ch"><h2>An example of its work</h2>${pick({ label: 'An example of its work', value: s.from ?? (own ? 'own' : ''), options: choices, onchange: take })}</div>
${own ? html`${x ? html`<ul class="pb-fx">${[['day', date(x.at)], ...(x.took ? [['pause', `Took ${took(x.took)}`]] : []), ...(x.steps ? [['lines', things(x.steps, 'step')]] : []), ...(x.made.length ? [['file', `Made ${things(x.made.length, 'file')}`]] : [])].map(([pic, words]) => html`<li>${icon(pic, 16)}${words}</li>`)}</ul>` : ''}
${field('job', 'The job you gave it', 2)}${field('answer', 'What it answered', 6)}${x?.made.length ? html`<ul class="pb-mk" aria-label="What it made">${x.made.map((n) => html`<li>${icon('file', 15)}${n}</li>`)}</ul>` : ''}
<div class="pb-f pb-md"><span class="pb-lab" id="pb-ml">The model it thought with</span>${names.length ? pick({ id: 'pb-model', label: 'The model it thought with', value: f.model, options: [{ value: '', label: 'Not said' }, ...names], onchange: set('model') }) : html`<span class="sm">No model is connected here, so none is named.</span>`}</div>
${shows}${x && (x.took || x.steps || x.made.length) ? html`<div class="pb-tks"><span class="k-lb">Show on its page</span>${x.took || x.steps ? tick('time', 'Time and steps') : ''}${x.made.length ? tick('made', 'Names of the files it made') : ''}</div>` : ''}<p class="sm">Everybody will read this. Take out names and anything private.</p>` : s.jobsLost ? html`<p class="sm" role="status">The jobs it did could not be read, so none can be chosen now. <button type="button" class="tx" onclick=${() => void jobsFor(cx)}>Try again</button></p>` : html`<p class="sm">None yet. One job with its answer says more than any description.</p>`}</section>`
  const grade = html`<section class="k-card"><div class="dr-ch"><h2>Its grade</h2>${d.who.genome ? html`<button type="button" class="btn" onclick=${() => void measureHere(cx)}>${bench.length || going.length ? 'Measure with another model' : 'Measure it now'}</button>` : html`<a class="btn" href=${cx.href('benchmarks')}>To the benchmarks</a>`}</div>
${bench.length ? html`<ul class="pb-g">${bench.map((b) => html`<li><span><b>${b.name}</b><span class="sm">${addsLine(b)}${b.on ? `, with ${b.on.id}` : ''}</span></span><strong class="k-num">${plus(b.adds)}</strong></li>`)}</ul>` : ''}
${going.map((r) => html`<div class="pb-run" role="status"><div><b>${r.title}</b><span class="sm">${r.step.total ? `${r.step.done} of ${r.step.total} answers are in` : r.step.say || 'It begins'}</span></div><div class="pb-bar"><i style=${`width:${r.step.total ? Math.round((r.step.done / r.step.total) * 100) : 3}%`}></i></div></div>`)}
<p class="sm">${going.length ? 'It is measured right here, and you can go on meanwhile. The grade is added as soon as it is done.' : bench.length ? 'A grade stays with the draft, so it is still here next time.' : d.who.genome ? 'Not measured. Its page will say so. It is measured right here, and you stay on this page.' : 'Not measured. Its page will say so. An agent that lives here is measured on the page Benchmarks; what you filled in here is kept.'}</p></section>`
  const done = (ok, title, line) => html`<li class=${ok ? 'ok' : ''}>${icon(ok ? 'check' : 'more', 17)}<span><b>${title}</b><span class="sm">${line}</span></span></li>`, lines = partsOf(cx).reduce((n, p) => n + p.lines.length, 0)
  return html`<div class="dr-two pb-two"><div class="dr-col">${example}${grade}</div>
<section class="k-card pb-prev"><h2>Ready to publish</h2><ul class="pb-l pb-ok">${done(true, 'Looked through', things(lines, 'line'))}${done(true, 'Its page', [labelOf(CATEGORIES, f.category), LICENCES.find((l) => l.value === f.licence)?.label, s.up.r.page ? 'its text stays' : f.about.trim() ? `${things(f.about.trim().length, 'letter')} about it` : 'no text about it'].filter(Boolean).join(', '))}${done(!!(f.job.trim() && f.answer.trim()), 'Example', f.job.trim() && f.answer.trim() ? cut(f.job.trim(), 60) : 'None. Its page will have none.')}${done(bench.length > 0, 'Grade', bench.length ? `${plus(bench[0].adds)} in ${bench[0].name}${going.length ? ', one more is running' : ''}` : going.length ? 'It is being measured' : 'Not measured. Its page will say so.')}</ul>
<div class="pb-card">${creature(d.who.creature ?? null, 56, { ...(d.who.creature ? {} : { colour: colourFor(d.who.name), body: g.genes.look }), awake: true })}<div><b>${g.name}</b><span class="sm">By @${d.account.username}, version ${(t?.latest ?? 0) + 1}</span></div></div>
<ul class="pb-l">${[['eye', 'Everybody can see it and take it home.'], ['lock', 'It is signed, so nobody can change it under your name.'], ['undo', 'You can take it off again. Copies that others took stay with them.']].map(([pic, words]) => html`<li>${icon(pic, 17)}<span>${words}</span></li>`)}</ul>
${s.wrong ? html`<p class="dr-bad" role="alert">${s.wrong}</p>` : ''}<button type="button" class="btn pri go" ?disabled=${!!s.busy} onclick=${() => void publish(cx)}>${s.busy ? 'Publishing it…' : `Publish ${g.name}`}</button><button type="button" class="btn" onclick=${() => later(cx)}>Save and publish later</button><p class="sm dr-mid">${s.up.r.waits ? 'Somebody at evoflock.com looks at your first agent before others see it.' : 'It is public at once.'}</p></section></div>`
}
/** What is still missing before anything can be shown: an account, or this computer's yes. */
function gate(cx) {
  const { account, desk: v, who } = cx.data, s = cx.state, card = (title, text, action) => html`<section class="k-card pb-gate"><h2>${title}</h2><p>${text}</p>${s.wrong ? html`<p class="dr-bad" role="alert">${s.wrong}</p>` : ''}<div class="tg">${action}</div></section>`
  if (cx.data.away) return card('evoflock.com can’t be asked now', whole(cx.data.away), html`<button type="button" class="btn pri" onclick=${() => void cx.reload()}>Try again</button>`)
  if (account.state !== 'in') return card('Sign in to evoflock.com first', 'An agent is published under your name there. Signing in takes a minute, and you come back here.', html`<a class="btn pri" href=${cx.href('account', { sub: ['then', location.hash] })}>Sign in</a>`)
  if (!v) return s.review ? card('It lies on evoflock.com now', 'Only you can see it. Read it there once more, then publish it.', html`<a class="btn pri" href=${s.review} target="_blank" rel="noopener">Read and publish it</a>`)
    : card('Here you can only send it', 'Publishing from the app needs the Evoflock app on your computer, because the key for it lies there. From here the file goes to evoflock.com, where only you see it until you read and publish it.', html`<button type="button" class="btn pri" ?disabled=${s.busy} onclick=${() => void begin(cx)}>${s.busy ? 'Sending it…' : 'Send it there'}</button>`)
  if (v.state !== 'in' || v.username !== account.username) return card(s.wrong ? 'This computer needs your yes again' : 'This computer needs your yes once', 'evoflock.com asks you whether the app on this computer may publish for you. Until then it can only leave files there.', html`<button type="button" class="btn pri" onclick=${async () => { if (await theYes(account.username)) { cx.data.desk = await deskState(); void begin(cx) } }}>Go on</button>`)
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
    showPicture(s.media)
    if (!d || d.none || s.begun) return
    s.begun = true; s.key = cx.sub.join('/')
    // pressed for this on another page, and nothing is missing: the file goes without another question
    if (wasPressed(cx.sub) && d.account.state === 'in' && d.desk?.state === 'in' && d.desk.username === d.account.username) void begin(cx)
  },
  // a file that was read and not published does not stay there
  leave(cx) { const up = cx.state.up; clearTimeout(cx.state.timer); if (up) TYPED.set(cx.state.key, cx.state.form); cx.state.up = null; if (up) void desk('drop', { id: up.id }).catch(() => {}) },
  turn(cx) { this.leave(cx); cx.data = null; cx.state = {}; void cx.reload() },
  view(cx) {
    const d = cx.data, s = cx.state
    if (!d) return ''
    if (d.none) return html`<div class="mainx"><h1 class="vh">Publish</h1>${empty('There is nothing to publish here', 'This agent or draft is not here any more.', html`<a class="btn pri" href=${cx.href('agents', { sub: 'drafts' })}>To the drafts</a>`)}</div>`
    const on = s.up ? s.step : null, t = on ? target(cx) : null
    return html`<div class="mainx dr-pg"><a class="tx dr-bk" href=${d.who.back.to}>${icon('back', 16)}${d.who.back.name}</a><header class="dr-h">${creature(d.who.creature ?? null, 48, d.who.creature ? {} : { colour: colourFor(d.who.name), awake: false })}<div><h1>Publish ${t ? `a new version of ${t.name}` : d.who.name}</h1></div><span class="pb-no">${s.unsure ? html`${icon('warn', 16)}It may be public already` : html`${icon('lock', 16)}Nothing is public yet`}</span></header>${on ? steps(cx, on) : ''}
${on ? writtenBy(cx) : ''}${on === 'read' ? readStep(cx) : on === 'page' ? pageStep(cx) : on === 'proof' ? proofStep(cx) : gate(cx)}</div>`
  },
}
