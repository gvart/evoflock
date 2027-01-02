// Automatic jobs, which begin by themselves: when another program calls, an e-mail comes, something happens on GitHub, a website stops answering, or a file is put into a folder.
// #/starts/new makes one, #/starts/<number> is one of them; the page Work has them all. A key is shown once, when it was made.
import { del, get, patch, post } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, nameOf, refresh } from '../lib/house.js'
import { when } from '../lib/time.js'
import { ask, icon, pick, say, toggle } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { field, sentence } from './connections-forms.js'
import { able, carry, change, copy, short } from './jobs-parts.js'
import { segs } from '../lib/parts.js'
import { rowsOf } from './work-rows.js'

const CIRCLE = 'M10 3a7 7 0 1 0 .1 0'
/** What can begin a job, as it is chosen first: its key, the word on its button. What happens on GitHub is chosen after that. */
const TILES = [['call', 'A program'], ['mail', 'An e-mail'], ['hub', 'GitHub'], ['site', 'A website'], ['files', 'A file']]
/** On GitHub: its key and the word on its button. */
const HUB = [['issues', 'Issue opened'], ['pulls', 'Pull request opened'], ['labels', 'Label put on'], ['builds', 'Build failed']]
const onHub = (k) => HUB.some(([x]) => x === k)
/** Each kind: the sentence under its picture, the picture, an example of what to do, one of a name. */
const KINDS = {
  call: ['When a program calls', 'M7 6l-4 4 4 4M13 6l4 4-4 4', 'Check this order, and tell me if something looks odd', 'My shop'],
  mail: ['When an e-mail comes', 'M3 5h14v11H3zM3 6l7 6 7-6', 'Read the e-mail and write down what I should answer', 'E-mails from Ann'],
  issues: ['When an issue is opened', `${CIRCLE}M10 6.500v4M10 13.500v.1`, 'Find out what is wrong and write down how to fix it', 'New issues'],
  pulls: ['When a pull request is opened', 'M6 5.500a1.750 1.750 0 1 0-.1 0M6 18a1.750 1.750 0 1 0-.1 0M14 18a1.750 1.750 0 1 0-.1 0M6 5.500v9M14 14.500V8a3 3 0 0 0-3-3H9M11 3L9 5l2 2', 'Read the change, try it out, and tell me what could go wrong', 'New pull requests'],
  labels: ['When a label is put on', 'M3 9V3h6l8 8-6 6zM6.500 6.500v.1', 'Fix what the issue describes, and open a pull request', 'Issues for Robin'],
  builds: ['When a build fails', `${CIRCLE}M7.500 7.500l5 5M12.500 7.500l-5 5`, 'Find out why it failed, and open a pull request that repairs it', 'Failed builds'],
  site: ['When a website stops answering', `${CIRCLE}M3 10h14M10 3c3 3 3 11 0 14M10 3c-3 3-3 11 0 14`, 'Find out why it is down and write me what to do', 'My website'],
  extension: ['When an extension finds something', 'M4 4h5v5H4zM11 4h5v5h-5zM4 11h5v5H4zM13.500 11v5M11 13.500h5', 'Look at what is new and tell me what matters', 'From an extension'],
  files: ['When a file is new', 'M5 3h7l3 3v11H5zM12 3v3h3M10 9v5M8 12l2 2 2-2', 'Read the invoice and add it to the list', 'New invoices'],
}
const AFTER = [2, 5, 15, 60]
const MOST = [1, 5, 10, 25, 50, 100, 200, 500]
const siteName = (url) => { const u = URL.parse(url); return u ? `${u.host}${u.pathname === '/' ? '' : u.pathname}` : url }
const whatOf = (s) => ({ mail: () => `When an e-mail comes from ${s.anyone ? 'anybody' : s.from.length === 1 ? s.from[0] : `one of ${s.from.length} senders`}`, issues: () => `When an issue is opened in ${s.repo}`, pulls: () => `When a pull request is opened in ${s.repo}`, labels: () => `When the label ${s.label} is put on in ${s.repo}`, builds: () => `When a build fails in ${s.repo}${s.branch && s.branch !== '*' ? ` on ${s.branch}` : ''}`, site: () => `When ${siteName(s.url)} stops answering`, files: () => `When a file is new or changed${s.folder ? ` in ${s.folder}` : ''}`, extension: () => `When the extension’s start “${short(s.name, 60)}” finds something` }[s.kind]?.() ?? KINDS.call[0])
const whoOf = (s) => (s.who === 'fit' ? 'whoever fits best' : s.gone ? 'nobody' : nameOf(byId(s.who)))
const address = (id) => `${location.origin}/api/call/${id}`
const row = (key, title, line, right = '') => html`<div class="asr" key=${key}><span><b>${title}</b>${line ? html`<span class="sm">${line}</span>` : ''}</span>${right}</div>`

/** How it stands, and its weight: q needs you, w quiet. */
function stands(s) {
  if (!s.on) return ['w', 'Switched off']
  if (s.gone) return ['q', 'Whoever did this is not there any more. Choose somebody else.']
  if (s.trouble) return ['q', `${sentence(s.trouble)}${s.refused ? ` ${s.refused === 1 ? 'One call was' : `${s.refused} calls were`} refused since ${when(s.since)}.` : ''}`]
  if (s.down) return ['q', `It has not answered since ${when(s.down.since)}: ${s.down.why}. The next job starts only after it was back for ${s.after === 1 ? 'a minute' : `${s.after} minutes`}.`]
  return ['w', `${whatOf(s)}, ${whoOf(s)} does it. ${s.today ? `${s.today} of ${s.most} today` : s.last.length ? `Last ${when(s.last[0].at)}` : 'Nothing came yet'}`]
}
const flip = (cx, s, on) => change(cx, (b) => patch(`/starts/${s.id}`, b), { body: { on }, words: on ? 'It is on. What comes from now on starts a job.' : 'It is off.' })

// ---- one of them, new or to be changed
const fresh = () => ({ kind: 'call', name: '', text: carry.text, who: carry.who ?? 'fit', most: 10, results: false, connection: null, repo: '', anyone: false, from: '', subject: '', folder: '', label: '', branch: '', other: false, url: '', after: 5 })
/** What is typed is kept in the state, so that asking again changes nothing of it. */
function formOf(cx, s) {
  const key = s ? String(s.id) : 'new'
  if (cx.state.form?.key !== key) { cx.state.form = { key, wrong: {}, ...fresh(), ...(s ? { ...s, from: (s.from ?? []).join(', '), who: s.gone ? null : s.who, other: !!s.branch && s.branch !== '*' } : {}) }; if (!s) Object.assign(carry, { text: '', who: null }) }
  return cx.state.form
}
/** The connections that this kind can go through. */
const through = (cx, kind) => (cx.data.connections ?? []).filter((c) => (onHub(kind) ? ['githubapp', 'github'] : kind === 'mail' ? ['mail'] : []).includes(c.kind))
const senders = (f) => f.from.split(/[\s,;]+/).map((x) => x.replace(/^@/, '')).filter(Boolean)
async function save(cx, s) {
  const f = cx.state.form, wrong = {}, hub = f.connection ?? through(cx, f.kind)[0]?.id
  if (!f.text.trim()) wrong.text = 'Say what should be done.'
  if (f.who === null) wrong.who = 'Choose who does it.'
  if (onHub(f.kind) && !/^[\w.-]+\/[\w.-]+$/.test(f.repo.trim().replace(/^https?:\/\/[^/]+\//, '').replace(/(\.git|\/(issues|pulls|actions|labels))?\/*$/, ''))) wrong.repo = 'Write it like owner/project.'
  if (f.kind === 'labels' && !f.label.trim()) wrong.label = 'Say which label.'
  if (f.kind === 'builds' && f.other && !f.branch.trim()) wrong.branch = 'Say which branch.'
  if (f.kind === 'site' && !(/^https?:\/\//i.test(f.url.trim()) && URL.parse(f.url.trim()))) wrong.url = 'It begins with https:// or http://.'
  if (f.kind === 'mail' && !f.anyone && !senders(f).length) wrong.from = 'Say whose e-mails count.'
  else if (f.kind === 'mail') { const bad = senders(f).find((x) => !/^([^@]{1,64}@)?[^@]+\.[^@]+$/.test(x)); if (bad) wrong.from = `“${short(bad, 40)}” is not an address.` }
  f.wrong = wrong
  if (Object.keys(wrong).length) { cx.draw(); cx.el.querySelector(wrong.repo ? '#sr' : wrong.label ? '#sl' : wrong.branch ? '#sb' : wrong.url ? '#su' : wrong.from ? '#sf' : wrong.text ? '#st' : '#sw')?.focus(); return }
  const repo = f.repo.trim().replace(/(\.git|\/(issues|pulls|actions|labels))?\/*$/, '').split('/').at(-1)
  const name = f.name.trim() || (f.kind === 'call' ? 'A program' : f.kind === 'mail' ? 'New e-mails' : onHub(f.kind) ? `${{ issues: 'Issues', pulls: 'Pull requests', labels: f.label.trim(), builds: 'Failed builds' }[f.kind]} in ${repo}`.slice(0, 60) : f.kind === 'site' ? siteName(f.url.trim()).slice(0, 60) : `Files${f.folder ? ` in ${f.folder}` : ''}`.slice(0, 60))
  const body = { ...(s ? {} : { kind: f.kind }), name, text: f.text.trim(), who: f.who, most: f.most, ...(f.kind === 'call' ? { results: f.results } : f.kind === 'mail' ? { connection: hub, from: senders(f), subject: f.subject, anyone: f.anyone } : onHub(f.kind) ? { connection: hub, repo: f.repo, ...(f.kind === 'labels' ? { label: f.label } : f.kind === 'builds' ? { branch: f.branch } : { anyone: f.anyone }) } : f.kind === 'site' ? { url: f.url.trim(), after: f.after } : { folder: f.folder }) }
  // it looks at GitHub, into the mailbox or at the website first, which can take a moment
  cx.set({ busy: true })
  const r = await change(cx, (b) => (s ? patch(`/starts/${s.id}`, b) : post('/starts', b)), { body, words: s ? 'Changed.' : 'It is on.' })
  cx.set({ busy: false })
  if (!r) return
  cx.state.form = null
  if (!s) { cx.state.key = r.key ? { id: r.start.id, key: r.key } : null; cx.go('starts', { sub: r.start.id }) } else cx.draw()
}
/** What is asked for each kind. */
function where(cx, f, set, s) {
  if (f.kind === 'call' || f.kind === 'extension') return ''
  const l = through(cx, f.kind), by = l.length > 1 ? row('hub', 'Through', '', pick({ value: f.connection ?? l[0].id, label: 'Through', options: l.map((c) => ({ value: c.id, label: c.name })), onchange: (v) => set({ connection: v }) })) : ''
  if (f.kind === 'mail') {
    if (!l.length) return html`<p class="ain">Connect a mailbox first. <a class="tx" href=${cx.href('connections')}>Open Extensions</a></p>`
    return html`${by}${row('any', 'From everybody', f.anyone ? 'Every e-mail starts a job, one from a stranger or an advert too.' : 'Off: only e-mails of the people you name start a job.', toggle({ on: f.anyone, label: 'E-mails from everybody', onchange: (v) => { f.wrong.from = ''; set({ anyone: v }) } }))}
${f.anyone ? '' : field({ id: 'sf', label: 'From whom', value: f.from, holder: 'ann@example.org, example.com', max: 5000, wrong: f.wrong.from, oninput: (v) => { f.wrong.from = ''; set({ from: v }) } })}${field({ id: 'ss', label: 'Only with these words in the subject', value: f.subject, holder: 'Leave it empty for all', max: 200, oninput: (v) => set({ subject: v }) })}
<p class="sm">Only the inbox counts. The e-mails stay unread, and their files go along. A sender can be faked, so a name is no proof.</p>`
  }
  if (onHub(f.kind)) {
    if (!l.length) return html`<p class="ain">Connect GitHub first, with an account that may read the project. <a class="tx" href=${cx.href('connections')}>Open Extensions</a></p>`
    const things = f.kind === 'pulls' ? 'pull requests' : 'issues'
    return html`${s ? '' : row('hap', 'What happens', '', html`<div class="stk_" role="radiogroup" aria-label="What happens">${HUB.map(([k, name]) => html`<button type="button" role="radio" key=${k} aria-checked=${String(f.kind === k)} onclick=${() => set({ kind: k, wrong: {} })}>${name}</button>`)}</div>`)}${by}${field({ id: 'sr', label: 'The project', value: f.repo, holder: 'owner/project', max: 200, wrong: f.wrong.repo, oninput: (v) => { f.wrong.repo = ''; set({ repo: v }) } })}
${f.kind === 'labels' ? html`${field({ id: 'sl', label: 'Which label', value: f.label, holder: 'for-robin', max: 100, wrong: f.wrong.label, oninput: (v) => { f.wrong.label = ''; set({ label: v }) } })}<p class="sm">On an issue or a pull request. You choose what is worth a job by putting the label on.</p>`
    : f.kind === 'builds' ? html`${row('bra', 'Which branch', 'One job at a time for a branch, however often it fails. Builds are those of GitHub Actions.', pick({ value: f.other ? 'other' : f.branch, label: 'Which branch', options: [{ value: '', label: 'The main branch' }, { value: '*', label: 'Every branch' }, { value: 'other', label: 'Another one' }], onchange: (v) => { f.wrong.branch = ''; set(v === 'other' ? { other: true, branch: '' } : { other: false, branch: v }) } }))}${f.other ? field({ id: 'sb', label: 'Its name', value: f.branch, holder: 'release', max: 200, wrong: f.wrong.branch, oninput: (v) => { f.wrong.branch = ''; set({ branch: v }) } }) : ''}`
    : row('any', 'From everybody', f.anyone ? `Whoever opens ${f.kind === 'pulls' ? 'a pull request' : 'an issue'} there starts a job, strangers too.` : `Off: only ${things} of people who belong to the project start a job.`, toggle({ on: f.anyone, label: `${f.kind === 'pulls' ? 'Pull requests' : 'Issues'} from everybody`, onchange: (v) => set({ anyone: v }) }))}`
  }
  if (f.kind === 'site') return html`${field({ id: 'su', label: 'Its address', value: f.url, holder: 'https://example.com', max: 500, wrong: f.wrong.url, oninput: (v) => { f.wrong.url = ''; set({ url: v }) } })}<p class="sm">It can also be one in your own network, like http://192.168.1.20:3000.</p>
${row('aft', 'Only when it is gone for', 'It is asked once a minute. A short hiccup starts nothing, and the next job starts only after it was back for as long.', pick({ value: f.after, label: 'Only when it is gone for', options: [...new Set([...AFTER, f.after])].sort((a, b) => a - b).map((v) => ({ value: v, label: v === 60 ? '1 hour' : v === 1 ? '1 minute' : `${v} minutes` })), onchange: (v) => set({ after: Number(v) }) }))}`
  const all = cx.data.folders
  if (!all) return html`<p class="ain">No folder is watched on Evoflock’s computer. Whoever set Evoflock up there can choose one with <b>WATCH_DIR</b>, as the self-hosting guide says. With the app on this computer that is not possible yet: let a program call instead.</p>`
  return row('dir', 'Which folder', 'Files right in it count. Those in folders further down, hidden ones and links don’t.', pick({ value: f.folder, label: 'Which folder', options: [...new Set([...all, f.folder])].map((v) => ({ value: v, label: v || 'The watched folder itself' })), onchange: (v) => set({ folder: v }) }))
}
const cannot = (cx, f) => ((f.kind === 'mail' || onHub(f.kind)) && !through(cx, f.kind).length) || (f.kind === 'files' && !cx.data.folders)
function form(cx, s) {
  const f = formOf(cx, s), set = (o) => { Object.assign(f, o); cx.draw() }, l = able(), [head, picture, todo, called] = KINDS[f.kind], does = l.find((c) => String(c.id) === String(f.who)), then = html`<span class="stv" aria-hidden="true">${icon('next', 24)}</span>`, needs = where(cx, f, set, s)
  return html`<form key=${`f${f.key}`} novalidate onsubmit=${(e) => { e.preventDefault(); if (!cx.state.busy) void save(cx, s) }}>
<div class="st3"><section class="stt_ on"><span class="stp_" key=${f.kind}>${icon(picture, 54, 1.3)}</span><h2>${head}</h2>${s ? '' : html`<div class="stk_" role="radiogroup" aria-label="When does it start?">${TILES.map(([k, name]) => html`<button type="button" role="radio" key=${k} aria-checked=${String(k === 'hub' ? onHub(f.kind) : f.kind === k)} onclick=${() => { if (k !== 'hub' || !onHub(f.kind)) set({ kind: k === 'hub' ? 'issues' : k, wrong: {}, connection: null }) }}>${name}</button>`)}</div>`}</section>${then}
<section class="stt_">${does ? creature(does, 104, { awake: true }) : html`<span class="stp_">${icon('people', 54, 1.3)}</span>`}${pick({ value: f.who, id: 'sw', label: 'Who does it', options: [{ value: 'fit', label: 'Whoever fits best' }, ...l.map((c) => ({ value: c.id, label: nameOf(c) }))], onchange: (v) => { f.wrong.who = ''; set({ who: v === 'fit' ? v : Number(v) }) } })}${f.wrong.who ? html`<p class="aiw" role="alert">${f.wrong.who}</p>` : ''}</section>${then}
<section class="stt_ stw_"><h2><label for="st">does this</label></h2><textarea id="st" maxlength="4000" placeholder=${todo} aria-invalid=${f.wrong.text ? 'true' : null} aria-describedby=${f.wrong.text ? 'st-w' : null} value=${f.text} oninput=${(_e, t) => { f.wrong.text = ''; set({ text: t.value }) }}></textarea>${f.wrong.text ? html`<p id="st-w" class="aiw" role="alert">${f.wrong.text}</p>` : ''}</section></div>
${needs ? html`<section class="stn">${needs}</section>` : ''}
<div class="ste"><p class="sm">At most ${f.most === 1 ? '1 job' : `${f.most} jobs`} in 24 hours. A text from a stranger can mislead a model, so choose one that can’t do much harm.</p><button type="button" class="btn" aria-expanded=${String(!!f.open)} onclick=${() => set({ open: !f.open })}>More</button><button type="submit" class="btn pri big" ?disabled=${cx.state.busy || cannot(cx, f)}>${cx.state.busy ? 'One moment…' : s ? 'Keep it' : 'Switch it on'}</button></div>
${f.open ? html`<section class="stn">${field({ id: 'sn', label: 'What you call it', value: f.name, max: 60, holder: called, oninput: (v) => set({ name: v }) })}
${row('most', 'At most in 24 hours', f.kind === 'call' ? 'Calls beyond that are refused.' : 'What comes beyond that waits.', pick({ value: f.most, label: 'At most in 24 hours', options: [...new Set([...MOST, f.most])].sort((a, b) => a - b).map((v) => ({ value: v, label: v === 1 ? '1 job' : `${v} jobs` })), onchange: (v) => set({ most: Number(v) }) }))}
${f.kind === 'call' ? row('res', 'It may read the result', 'With its key the program can ask what came of the jobs it started.', toggle({ on: f.results, label: 'The program may read the result', onchange: (v) => set({ results: v }) })) : ''}
<p class="sm">What came goes along with the job, marked as coming from outside. They are told to follow only your own words.</p></section>` : ''}</form>`
}
async function rekey(cx, s) {
  if (!await ask({ title: 'Make a new key?', text: 'The old one opens nothing from then on. Whatever program uses it needs the new one.', yes: 'Make a new key' })) return
  const r = await change(cx, () => post(`/starts/${s.id}/key`, {}))
  if (r) cx.set({ key: { id: s.id, key: r.key } })
}
async function remove(cx, s) {
  if (!await ask({ title: `Delete “${short(s.name, 40)}”?`, text: s.kind === 'call' ? 'Its key opens nothing any more. The jobs it started stay.' : 'The jobs it started stay.', yes: 'Delete it', red: true })) return
  if (await change({ reload: async () => {} }, () => del(`/starts/${s.id}`), { words: 'Deleted.' })) cx.go('work')
}
/** How a program calls it. Without a key that was just made, its place is shown. */
function how(cx, s) {
  const made = cx.state.key?.id === s.id ? cx.state.key.key : null
  const line = `curl ${address(s.id)} \\\n  -H "Authorization: Bearer ${made ?? 'YOUR_KEY'}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"title": "Order 17", "text": "Two lamps, to Hamburg"}'`
  return html`<section class="stk" key="how">${made ? html`<h2>Its key</h2><p>Copy it now. It is shown only this once.</p><code>${made}</code><div class="tg"><button type="button" class="btn pri" onclick=${() => copy(made)}>Copy the key</button></div>` : ''}<h2>How a program calls it</h2><code tabindex="0" role="region" aria-label="An example">${line}</code><p class="sm">The answer has the number of the job. ${s.results ? `Ask ${address(s.id)}/<number> with the same key for what came of it. ` : ''}The program must be able to reach this address. Whoever has the key can start jobs, and nothing else${s.results ? ' but read their results' : ''}.</p><div class="tg"><button type="button" class="tx" onclick=${() => copy(line)}>Copy the example</button>${made ? '' : html`<button type="button" class="tx" onclick=${() => rekey(cx, s)}>Make a new key</button>`}</div></section>`
}
/** So many of what it started stand there at first, and so many pieces are drawn. */
const SOME = 10, PIECES = 24
/** What it started: how many of them are done, each with how it stands, and one press to take back what has not begun. A step that it gave to a project stands without one. */
function started(cx, s) {
  const jobs = cx.data.jobs.filter((j) => j.came?.start === s.id), has = new Set(jobs.map((j) => j.id)), DONE = ['r', 'd']
  const l = [...rowsOf({ jobs }).map((r) => ({ id: r.job.id, at: r.job.createdAt, title: r.job.came.title, how: r.how, s: r.s, state: r.job.state })), ...s.last.filter((e) => !has.has(e.job)).map((e) => ({ id: e.job, at: e.at, title: e.title, how: e.job ? '' : 'A step of its project', s: '' }))].sort((a, b) => b.at - a.at || b.id - a.id)
  if (!l.length) return ''
  // what was taken back is neither done nor to do
  const real = l.filter((x) => x.s && x.state !== 'back'), wait = l.filter((x) => x.state === 'given'), done = real.filter((x) => DONE.includes(x.s)).length, of = real.length, some = cx.state.all ? l : l.slice(0, SOME)
  const piece = (x) => (x.s === 'w' ? 'bad' : DONE.includes(x.s) ? 'ok' : x.state === 'working' ? 'go' : ''), back = async () => {
    if (!await ask({ title: `Take back ${wait.length} jobs?`, text: 'Those that nobody has begun yet. What is being worked on goes on.', yes: 'Take them back', red: true })) return
    cx.set({ busy: true })
    let gone = 0
    for (const x of wait) if (await post(`/jobs/${x.id}/take-back`, {}).then(() => true, () => false)) gone++
    cx.set({ busy: false }); say(gone === wait.length ? `${gone} jobs are taken back.` : `${gone} of ${wait.length} are taken back. The others had begun, or could not be reached.`, { bad: gone < wait.length }); void cx.reload()
  }
  return html`<section class="stl2"><h2>What it started</h2>${of > 1 ? html`<p class="sm">${done} of ${of} done${wait.length ? `, ${wait.length} not begun` : ''}</p>${of <= PIECES ? segs(real.reverse().map(piece), `${done} of ${of} done`) : ''}` : ''}<ul>${some.map((e) => html`<li key=${`${e.id} ${e.at}`}>${e.id ? html`<a href=${cx.href('jobs', { sub: e.id })}>${short(e.title, 120)}</a>` : html`<span>${short(e.title, 120)}</span>`}<span class="sm">${[e.how, when(e.at)].filter(Boolean).join(', ')}</span></li>`)}</ul>${l.length > some.length || wait.length > 1 ? html`<div class="tg">${l.length > some.length ? html`<button type="button" class="btn" onclick=${() => cx.set({ all: true })}>Show all ${l.length}</button>` : ''}${wait.length > 1 ? html`<button type="button" class="btn" ?disabled=${cx.state.busy} onclick=${() => void back()}>Take back ${wait.length} not begun</button>` : ''}</div>` : ''}</section>`
}
function one(cx, s) {
  const [k, words] = stands(s)
  return html`<div class="mainx jbp stp" key=${`s${s?.id ?? 'new'}`}><header class="hdx"><div><a class="tx" href=${cx.href('work')}>${icon('back', 18)}Work</a><h1>${s.name}</h1><p class=${`st ${k}`} role="status">${words}</p></div>${toggle({ on: s.on, label: `${s.name} is on`, onchange: (on) => void flip(cx, s, on) })}</header>
${cx.state.key?.id === s.id ? how(cx, s) : ''}${form(cx, s)}${started(cx, s)}${s.kind === 'call' && cx.state.key?.id !== s.id ? how(cx, s) : ''}<div class="tg"><button type="button" class="tx" onclick=${() => remove(cx, s)}>Delete it</button></div></div>`
}

export default {
  css: true, every: 10_000,
  async load(cx) {
    const [d, jobs, c] = await Promise.all([get('/starts', cx.signal), cx.sub[0] === 'new' ? { jobs: [] } : get('/jobs', cx.signal).catch((err) => { if (err.name === 'AbortError' || err.status === 401) throw err; return null }), get('/connections', cx.signal).catch((err) => { if (err.name === 'AbortError' || err.status === 401) throw err; return null })])
    return { ...d, jobs: jobs?.jobs ?? cx.data?.jobs ?? [], connections: c?.connections ?? [] }
  },
  turn(cx) { if (String(cx.state.key?.id) !== String(cx.sub[0])) cx.state.key = null; cx.state.form = null; cx.state.all = false; cx.el.scrollTop = 0; void refresh(); void cx.reload() },
  view(cx) {
    const at = cx.sub[0]
    if (at === 'new') return html`<div class="mainx jbp stp" key="new"><header class="hdx"><div><a class="tx" href=${cx.href('work')}>${icon('back', 18)}Work</a><h1>New automatic job</h1></div></header>${able().length ? form(cx, null) : html`<p class="ain">Nobody here can take a job now.</p>`}</div>`
    const s = cx.data.starts.find((x) => String(x.id) === at)
    // just made: it is there with the next answer
    return s ? one(cx, s) : html`<div class="none"><h1>This one is not there any more</h1><p>It was deleted.</p><a class="btn" href=${cx.href('work')}>See all work</a></div>`
  },
}
