// Automatic jobs, which begin by themselves: when another program calls, an e-mail comes, an issue is opened on GitHub, or a file is put into a folder.
// #/starts lists them, #/starts/new makes one, #/starts/<number> is one of them. A key is shown once, when it was made.
import { del, get, patch, post } from '../lib/api.js'
import { byId, nameOf, refresh } from '../lib/house.js'
import { when } from '../lib/time.js'
import { ask, icon, pick, say, toggle } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { field, sentence } from './connections-forms.js'
import { able, carry, change, copy, face, short, SPARK } from './jobs-parts.js'

const KINDS = [['call', 'A program calls', 'Your shop, a script, another app'], ['mail', 'A new e-mail', 'In a mailbox of yours'], ['issues', 'A new issue on GitHub', 'In a project of yours'], ['files', 'A new or changed file', 'In a folder on Evoflock’s computer']]
const MOST = [1, 5, 10, 25, 50, 100, 200, 500]
const whatOf = (s) => (s.kind === 'call' ? 'When a program calls' : s.kind === 'mail' ? `When an e-mail comes from ${s.anyone ? 'anybody' : s.from.length === 1 ? s.from[0] : `one of ${s.from.length} senders`}` : s.kind === 'issues' ? `When an issue is opened in ${s.repo}` : `When a file is new or changed${s.folder ? ` in ${s.folder}` : ''}`)
const whoOf = (s) => (s.who === 'fit' ? 'whoever fits best' : s.gone ? 'nobody' : nameOf(byId(s.who)))
const address = (id) => `${location.origin}/api/call/${id}`
const row = (key, title, line, right = '') => html`<div class="asr" key=${key}><span><b>${title}</b>${line ? html`<span class="sm">${line}</span>` : ''}</span>${right}</div>`

// ---- all of them
/** How it stands, and its weight: q needs you, w quiet. */
function stands(s) {
  if (!s.on) return ['w', 'Switched off']
  if (s.gone) return ['q', 'Whoever did this is not there any more. Choose somebody else.']
  if (s.trouble) return ['q', sentence(s.trouble)]
  return ['w', `${whatOf(s)}, ${whoOf(s)} does it. ${s.today ? `${s.today} of ${s.most} today` : s.last.length ? `Last ${when(s.last[0].at)}` : 'Nothing came yet'}`]
}
const flip = (cx, s, on) => change(cx, (b) => patch(`/starts/${s.id}`, b), { body: { on }, words: on ? 'It is on. What comes from now on starts a job.' : 'It is off.' })
function list(cx) {
  const l = cx.data.starts
  return html`<div class="mainx jbp stp" key="all"><header class="hdx"><div><a class="tx" href=${cx.href('jobs')}>${icon('back', 18)}Jobs</a><h1>Automatic jobs</h1><p class="ss">Say once what to do. It starts whenever something happens.</p></div>${l.length ? html`<a class="btn pri" href=${cx.href('starts', { sub: 'new' })}>Add one</a>` : ''}</header>
${l.length ? html`<div class="sts">${l.map((s) => { const [k, words] = stands(s); return html`<div class="stw" key=${s.id}>${s.who === 'fit' || s.gone ? html`<span class="wic">${icon(SPARK, 26)}</span>` : face({ id: s.who }, 48, { awake: s.on })}<a href=${cx.href('starts', { sub: s.id })}><b>${s.name}</b><span class=${`st ${k}`}>${words}</span></a>${toggle({ on: s.on, label: `${s.name} is on`, onchange: (on) => void flip(cx, s, on) })}</div>` })}</div>`
    : html`<div class="none"><h2>No automatic jobs yet</h2><p>A new e-mail, a new issue, a file in a folder or a call from another program can start a job.</p><a class="btn pri" href=${cx.href('starts', { sub: 'new' })}>Add the first one</a></div>`}</div>`
}

// ---- one of them, new or to be changed
const fresh = () => ({ kind: 'call', name: '', text: carry.text, who: carry.who ?? 'fit', most: 10, results: false, connection: null, repo: '', anyone: false, from: '', subject: '', folder: '' })
/** What is typed is kept in the state, so that asking again changes nothing of it. */
function formOf(cx, s) {
  const key = s ? String(s.id) : 'new'
  if (cx.state.form?.key !== key) { cx.state.form = { key, wrong: {}, ...fresh(), ...(s ? { ...s, from: (s.from ?? []).join(', '), who: s.gone ? null : s.who } : {}) }; if (!s) Object.assign(carry, { text: '', who: null }) }
  return cx.state.form
}
/** The connections that this kind can go through. */
const through = (cx, kind) => (cx.data.connections ?? []).filter((c) => c.kind === { mail: 'mail', issues: 'github' }[kind])
const senders = (f) => f.from.split(/[\s,;]+/).map((x) => x.replace(/^@/, '')).filter(Boolean)
async function save(cx, s) {
  const f = cx.state.form, wrong = {}, hub = f.connection ?? through(cx, f.kind)[0]?.id
  if (!f.text.trim()) wrong.text = 'Say what should be done.'
  if (f.who === null) wrong.who = 'Choose who does it.'
  if (f.kind === 'issues' && !/^[\w.-]+\/[\w.-]+$/.test(f.repo.trim().replace(/^https?:\/\/[^/]+\//, '').replace(/(\.git|\/issues)?\/*$/, ''))) wrong.repo = 'Write it like owner/project.'
  if (f.kind === 'mail' && !f.anyone && !senders(f).length) wrong.from = 'Say whose e-mails count.'
  else if (f.kind === 'mail') { const bad = senders(f).find((x) => !/^([^@]{1,64}@)?[^@]+\.[^@]+$/.test(x)); if (bad) wrong.from = `“${short(bad, 40)}” is not an address.` }
  f.wrong = wrong
  if (Object.keys(wrong).length) { cx.draw(); cx.el.querySelector(wrong.repo ? '#sr' : wrong.from ? '#sf' : wrong.text ? '#st' : '#sw')?.focus(); return }
  const name = f.name.trim() || (f.kind === 'call' ? 'A program' : f.kind === 'mail' ? 'New e-mails' : f.kind === 'issues' ? `Issues in ${f.repo.trim().split('/').at(-1)}`.slice(0, 60) : `Files${f.folder ? ` in ${f.folder}` : ''}`.slice(0, 60))
  const body = { ...(s ? {} : { kind: f.kind }), name, text: f.text.trim(), who: f.who, most: f.most, ...(f.kind === 'call' ? { results: f.results } : f.kind === 'mail' ? { connection: hub, from: senders(f), subject: f.subject, anyone: f.anyone } : f.kind === 'issues' ? { connection: hub, repo: f.repo, anyone: f.anyone } : { folder: f.folder }) }
  // it looks at GitHub or into the mailbox first, which can take a moment
  cx.set({ busy: true })
  const r = await change(cx, (b) => (s ? patch(`/starts/${s.id}`, b) : post('/starts', b)), { body, words: s ? 'Changed.' : 'It is on.' })
  cx.set({ busy: false })
  if (!r) return
  cx.state.form = null
  if (!s) { cx.state.key = r.key ? { id: r.start.id, key: r.key } : null; cx.go('starts', { sub: r.start.id }) } else cx.draw()
}
/** What is asked for each kind. */
function where(cx, f, set) {
  if (f.kind === 'call') return row('res', 'It may read the result', 'With its key the program can ask what came of the jobs it started.', toggle({ on: f.results, label: 'The program may read the result', onchange: (v) => set({ results: v }) }))
  const l = through(cx, f.kind), by = l.length > 1 ? row('hub', 'Through', '', pick({ value: f.connection ?? l[0].id, label: 'Through', options: l.map((c) => ({ value: c.id, label: c.name })), onchange: (v) => set({ connection: v }) })) : ''
  if (f.kind === 'mail') {
    if (!l.length) return html`<p class="ain">Connect a mailbox first. <a class="tx" href=${cx.href('connections')}>Open Connections</a></p>`
    return html`${by}${row('any', 'From everybody', f.anyone ? 'Every e-mail starts a job, one from a stranger or an advert too.' : 'Off: only e-mails of the people you name start a job.', toggle({ on: f.anyone, label: 'E-mails from everybody', onchange: (v) => { f.wrong.from = ''; set({ anyone: v }) } }))}
${f.anyone ? '' : field({ id: 'sf', label: 'From whom', value: f.from, holder: 'ann@example.org, example.com', max: 5000, wrong: f.wrong.from, oninput: (v) => { f.wrong.from = ''; set({ from: v }) } })}${field({ id: 'ss', label: 'Only with these words in the subject', value: f.subject, holder: 'Leave it empty for all', max: 200, oninput: (v) => set({ subject: v }) })}
<p class="sm">Only the inbox counts. The e-mails stay unread, and their files go along. A sender can be faked, so a name is no proof.</p>`
  }
  if (f.kind === 'issues') {
    if (!l.length) return html`<p class="ain">Connect GitHub first, with a key that may read the project. <a class="tx" href=${cx.href('connections')}>Open Connections</a></p>`
    return html`${by}${field({ id: 'sr', label: 'The project', value: f.repo, holder: 'owner/project', max: 200, wrong: f.wrong.repo, oninput: (v) => { f.wrong.repo = ''; set({ repo: v }) } })}
${row('any', 'From everybody', f.anyone ? 'Whoever opens an issue there starts a job, strangers too.' : 'Off: only issues of people who belong to the project start a job.', toggle({ on: f.anyone, label: 'Issues from everybody', onchange: (v) => set({ anyone: v }) }))}`
  }
  const all = cx.data.folders
  if (!all) return html`<p class="ain">No folder is watched on Evoflock’s computer. Whoever set Evoflock up there can choose one with <b>WATCH_DIR</b>, as the self-hosting guide says. With the app on this computer that is not possible yet: let a program call instead.</p>`
  return row('dir', 'Which folder', 'Files right in it count. Those in folders further down, hidden ones and links don’t.', pick({ value: f.folder, label: 'Which folder', options: [...new Set([...all, f.folder])].map((v) => ({ value: v, label: v || 'The watched folder itself' })), onchange: (v) => set({ folder: v }) }))
}
const cannot = (cx, f) => (['mail', 'issues'].includes(f.kind) && !through(cx, f.kind).length) || (f.kind === 'files' && !cx.data.folders)
function form(cx, s) {
  const f = formOf(cx, s), set = (o) => { Object.assign(f, o); cx.draw() }, l = able()
  return html`<form key=${`f${f.key}`} novalidate onsubmit=${(e) => { e.preventDefault(); if (!cx.state.busy) void save(cx, s) }}>
<section key="when"><h2>${s ? whatOf(s) : 'When does it start?'}</h2>${s ? '' : html`<div class="aim" role="radiogroup" aria-label="When does it start?">${KINDS.map(([k, name, line]) => html`<button type="button" role="radio" key=${k} aria-checked=${String(f.kind === k)} onclick=${() => set({ kind: k, wrong: {}, connection: null })}><span><b>${name}</b><span class="sm">${line}</span></span></button>`)}</div>`}${where(cx, f, set)}</section>
<section key="what"><h2><label for="st">What should be done?</label></h2><textarea id="st" class="fd" maxlength="4000" placeholder=${{ call: 'For example: check this order, and tell me if something looks odd', mail: 'For example: read the e-mail and write down what I should answer', issues: 'For example: read the issue, find out what is wrong and write down how to fix it', files: 'For example: read the invoice and add it to the list' }[f.kind]} aria-invalid=${f.wrong.text ? 'true' : null} aria-describedby=${f.wrong.text ? 'st-w' : null} value=${f.text} oninput=${(_e, t) => { f.wrong.text = ''; set({ text: t.value }) }}></textarea>${f.wrong.text ? html`<p id="st-w" class="aiw" role="alert">${f.wrong.text}</p>` : ''}<p class="sm">What came goes along with it, marked as coming from outside. They are told to follow only these words of yours. A text from a stranger can still mislead a model, so choose one that can’t do much harm.</p></section>
<section key="who">${row('who', 'Who does it', f.wrong.who ?? '', pick({ value: f.who, id: 'sw', label: 'Who does it', options: [{ value: 'fit', label: 'Whoever fits best' }, ...l.map((c) => ({ value: c.id, label: nameOf(c) }))], onchange: (v) => { f.wrong.who = ''; set({ who: v === 'fit' ? v : Number(v) }) } }))}
${row('most', 'At most in 24 hours', f.kind === 'call' ? 'Every job costs something. Calls beyond that are refused.' : 'Every job costs something. What comes beyond that waits.', pick({ value: f.most, label: 'At most in 24 hours', options: [...new Set([...MOST, f.most])].sort((a, b) => a - b).map((v) => ({ value: v, label: v === 1 ? '1 job' : `${v} jobs` })), onchange: (v) => set({ most: Number(v) }) }))}
${field({ id: 'sn', label: 'What you call it', value: f.name, max: 60, holder: f.kind === 'call' ? 'My shop' : f.kind === 'mail' ? 'E-mails from Ann' : f.kind === 'issues' ? 'New issues' : 'New invoices', oninput: (v) => set({ name: v }) })}</section>
<div class="tg"><button type="submit" class="btn pri big" ?disabled=${cx.state.busy || cannot(cx, f)}>${cx.state.busy ? 'One moment…' : s ? 'Keep it' : 'Switch it on'}</button></div></form>`
}
async function rekey(cx, s) {
  if (!await ask({ title: 'Make a new key?', text: 'The old one opens nothing from then on. Whatever program uses it needs the new one.', yes: 'Make a new key' })) return
  const r = await change(cx, () => post(`/starts/${s.id}/key`, {}))
  if (r) cx.set({ key: { id: s.id, key: r.key } })
}
async function remove(cx, s) {
  if (!await ask({ title: `Delete “${short(s.name, 40)}”?`, text: s.kind === 'call' ? 'Its key opens nothing any more. The jobs it started stay.' : 'The jobs it started stay.', yes: 'Delete it', red: true })) return
  if (await change({ reload: async () => {} }, () => del(`/starts/${s.id}`), { words: 'Deleted.' })) cx.go('starts')
}
/** How a program calls it. Without a key that was just made, its place is shown. */
function how(cx, s) {
  const made = cx.state.key?.id === s.id ? cx.state.key.key : null
  const line = `curl ${address(s.id)} \\\n  -H "Authorization: Bearer ${made ?? 'YOUR_KEY'}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"title": "Order 17", "text": "Two lamps, to Hamburg"}'`
  return html`<section class="stk" key="how">${made ? html`<h2>Its key</h2><p>Copy it now. It is shown only this once.</p><code>${made}</code><div class="tg"><button type="button" class="btn pri" onclick=${() => copy(made)}>Copy the key</button></div>` : ''}<h2>How a program calls it</h2><code tabindex="0" role="region" aria-label="An example">${line}</code><p class="sm">The answer has the number of the job. ${s.results ? `Ask ${address(s.id)}/<number> with the same key for what came of it. ` : ''}The program must be able to reach this address. Whoever has the key can start jobs, and nothing else${s.results ? ' but read their results' : ''}.</p><div class="tg"><button type="button" class="tx" onclick=${() => copy(line)}>Copy the example</button>${made ? '' : html`<button type="button" class="tx" onclick=${() => rekey(cx, s)}>Make a new key</button>`}</div></section>`
}
function one(cx, s) {
  const [k, words] = stands(s)
  return html`<div class="mainx jbp stp" key=${`s${s?.id ?? 'new'}`}><header class="hdx"><div><a class="tx" href=${cx.href('starts')}>${icon('back', 18)}Automatic jobs</a><h1>${s.name}</h1><p class=${`st ${k}`} role="status">${words}</p></div>${toggle({ on: s.on, label: `${s.name} is on`, onchange: (on) => void flip(cx, s, on) })}</header>
${s.kind === 'call' ? how(cx, s) : ''}${s.last.length ? html`<section class="stl2"><h2>What came last</h2><ul>${s.last.map((e) => html`<li key=${e.job}><a href=${cx.href('jobs', { sub: e.job })}>${short(e.title, 120)}</a><span class="sm">${when(e.at)}</span></li>`)}</ul></section>` : ''}
${form(cx, s)}<div class="tg"><button type="button" class="tx" onclick=${() => remove(cx, s)}>Delete it</button></div></div>`
}

export default {
  css: true, every: 10_000,
  async load(cx) {
    const [d, c] = await Promise.all([get('/starts', cx.signal), get('/connections', cx.signal).catch((err) => { if (err.name === 'AbortError' || err.status === 401) throw err; return null })])
    return { ...d, connections: c?.connections ?? [] }
  },
  turn(cx) { if (String(cx.state.key?.id) !== String(cx.sub[0])) cx.state.key = null; cx.state.form = null; cx.el.scrollTop = 0; void refresh(); void cx.reload() },
  view(cx) {
    const at = cx.sub[0]
    if (at === undefined) return list(cx)
    if (at === 'new') return html`<div class="mainx jbp stp" key="new"><header class="hdx"><div><a class="tx" href=${cx.href('starts')}>${icon('back', 18)}Automatic jobs</a><h1>New automatic job</h1></div></header>${able().length ? form(cx, null) : html`<p class="ain">Nobody here can take a job now.</p>`}</div>`
    const s = cx.data.starts.find((x) => String(x.id) === at)
    // just made: it is there with the next answer
    return s ? one(cx, s) : html`<div class="none"><h1>This one is not there any more</h1><p>It was deleted.</p><a class="btn" href=${cx.href('starts')}>See all</a></div>`
  },
}
