// The part of the page Backup about what is saved every night by itself: choosing where, how it stands, and keeping the
// copies of another home. The page that starts a home from such a place shares the fields.
import { del, patch, post } from '../lib/api.js'
import { byId, nameOf } from '../lib/house.js'
import { ask, did, icon, pick } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { answers } from './birth-parts.js'
import { at, large, moment, said } from './backup-parts.js'
import { field } from './connections-forms.js'

export const NIGHTLY = '/nightly'
const LEAST = 12
const PLACES = [{ id: 's3', name: 'S3 storage', line: 'MinIO, Amazon S3, or any other that works alike.' }, { id: 'home', name: 'Another home of yours', line: 'A second computer with Evoflock keeps it.' }]
export const freshPlace = () => ({ kind: 's3', address: '', bucket: '', key: '', secret: '', code: '', more: false, folder: 'evoflock', region: '', ca: '' })
/** What goes to the server of what was typed. */
export const placeOf = (s) => (s.kind === 'home' ? { kind: 'home', code: s.code.trim() } : { kind: 's3', address: s.address.trim(), bucket: s.bucket.trim(), key: s.key.trim(), secret: s.secret.trim(), folder: s.folder.trim(), ...(s.region.trim() ? { region: s.region.trim() } : {}), ...(s.ca.trim() ? { ca: s.ca.trim() } : {}) })
/** What is missing, by field; null when nothing is. */
export function missing(s) {
  const no = s.kind === 'home' ? { code: !s.code.trim() && 'Paste the code first.' } : { address: !s.address.trim() && 'Type its address.', bucket: !s.bucket.trim() && 'Type the name of the bucket.', key: !s.key.trim() && 'Paste the access key.', secret: !s.secret.trim() && 'Paste the secret key.' }
  return Object.values(no).some(Boolean) ? no : null
}
/** Where: the same fields for saving there and for getting a home back from there. */
export const placeFields = (s, set, { back = false } = {}) => { const w = s.wrong ?? {}, f = (id, label, k, o = {}) => field({ id: `ni-${id}`, label, value: s[k], wrong: w[k] || '', oninput: (v) => set({ [k]: v }), ...o }); return html`
${answers({ name: 'ni-kind', label: 'Where the copies are', value: s.kind, list: PLACES, onpick: (kind) => set({ kind }) })}
${s.kind === 'home' ? f('code', 'The code from the other home', 'code', { hint: `There: Settings, Environments, Backup, “Keep copies for another home”.${back ? ' It shows the code again at any time.' : ''}` }) : html`
<div class="nif" key="s3">${f('address', 'Address', 'address', { holder: 'https://minio.example.home:9000', mode: 'url' })}${f('bucket', 'Bucket', 'bucket')}${f('key', 'Access key', 'key')}${f('secret', 'Secret key', 'secret', { type: 'password' })}</div>
<button type="button" class="tx" aria-expanded=${String(!!s.more)} onclick=${() => set({ more: !s.more })}>${s.more ? 'Fewer settings' : 'Folder, region, own certificate'}</button>
${s.more ? html`<div class="nif" key="more">${f('folder', 'Folder in the bucket', 'folder')}${f('region', 'Region', 'region', { holder: 'us-east-1', hint: 'Only if your storage asks for one.' })}</div>
<div class="aif" key="ca"><label for="ni-ca">Certificate of your own authority</label><textarea id="ni-ca" class="fd" rows="3" spellcheck="false" placeholder="-----BEGIN CERTIFICATE-----" oninput=${(_e, el) => set({ ca: el.value })}>${s.ca}</textarea><p class="sm">Only for an https address in your own network that browsers warn about.</p></div>` : ''}`}` }

// ---- choosing it
const fresh = () => ({ ...freshPlace(), one: '', two: '', wrong: null, busy: false })
async function start(cx) {
  const s = cx.state.ni
  if (s.busy) return
  const set = (o) => { Object.assign(s, o); cx.draw() }
  const pass = s.one.length < LEAST ? { one: `At least ${LEAST} characters. Three or four words work well.` } : s.one !== s.two ? { two: 'This is not the same as above.' } : null
  const wrong = missing(s) || pass ? { ...missing(s), ...pass } : null
  set({ wrong, fail: '' })
  if (wrong) return cx.el.querySelector('[aria-invalid]')?.focus()
  set({ busy: true })
  const send = async (over) => { cx.data.nightly = await post(NIGHTLY, { place: placeOf(s), password: s.one, ...(over ? { over } : {}) }); cx.state.ni = null; cx.draw(); cx.el.querySelector('h1')?.focus({ preventScroll: true }) }
  try {
    try { await send(false) } catch (err) {
      if (!/there already/.test(err.message)) throw err
      // after a move that is this very home; and two that share a place would mix their copies
      if (!await ask({ title: 'A home saves there already', text: 'If that was this home before it moved here, go on: it needs the same password, and the old copies stay. If it is another home that still lives, choose another folder.', yes: 'It was this one' })) return set({ busy: false })
      await send(true)
    }
  } catch (err) { set({ busy: false, fail: said(err.message) }) }
}
const form = (cx) => { const s = cx.state.ni, set = (o) => { Object.assign(s, o, { wrong: null, fail: '' }); cx.draw() }; return html`<form class="bkf" key="ni" novalidate onsubmit=${(e) => { e.preventDefault(); void start(cx) }}>
${placeFields(s, set)}
<input type="text" class="vh" autocomplete="username" value="Nightly backup" tabindex="-1" aria-hidden="true" readonly>
<div class="nif">${field({ id: 'ni1', label: 'A password for the copies', type: 'password', value: s.one, wrong: s.wrong?.one, max: 200, oninput: (one) => set({ one }) })}${field({ id: 'ni2', label: 'The same again', type: 'password', value: s.two, wrong: s.wrong?.two, max: 200, oninput: (two) => set({ two }) })}</div>
<p class="sm">Write it down, not only here. If this computer breaks, nobody can open the copies without it, and nobody can give you a new one.</p>
${s.fail ? html`<p class="btx" role="alert">${icon('warn', 18)}<span>${s.fail}</span></p>` : ''}
<div class="tg"><button type="submit" class="btn pri" ?disabled=${s.busy}>${s.busy ? 'Trying it…' : 'Connect and save now'}</button><button type="button" class="tx" onclick=${() => cx.set({ ni: null })}>Not now</button></div></form>` }

// ---- how it stands
const act = (cx, fn, words) => did(fn, words).then((r) => { if (r) { cx.data.nightly = r; cx.draw() } })
const hour = (h) => `${String(h).padStart(2, '0')}:00`
async function off(cx) {
  if (await ask({ title: 'Stop saving every night?', text: 'The copies that are there stay, and your password still opens them. No new ones are made.', yes: 'Stop it', red: true })) await act(cx, () => del(NIGHTLY), 'Nothing is saved by itself any more.')
}
const going = (cx, r) => { const who = r.who === null ? null : byId(r.who); return html`<div class="nig" key="going"><b role="status">${r.phase === 'tidy' ? 'Removing old copies' : r.phase === 'look' ? 'Looking at what is there' : who ? `Saving ${nameOf(who)}` : 'Saving the home'}</b><span class="tr" aria-hidden="true"><span style=${`width:${Math.round(Math.max(0, r.step - 0.5) / r.of * 100)}%`}></span></span><p class="lead">${large(r.read)} looked through, ${large(r.sent)} new. You can leave this page.</p><div class="tg"><button type="button" class="tx" onclick=${() => act(cx, () => post(`${NIGHTLY}/stop`))}>Stop</button></div></div>` }
const standing = (cx, n) => { const p = n.place, l = n.last; return html`
${n.running ? going(cx, n.running) : ''}
${n.failed && !n.running ? html`<div class="nib" role="alert" key="failed">${icon('warn', 20)}<div><b>${n.failed.taken ? 'Another home saves there now' : l ? `Not saved since ${at(l.at)}` : 'It was not saved yet'}</b><p>${said(n.failed.error)}</p></div><button type="button" class="btn" onclick=${() => act(cx, () => post(`${NIGHTLY}/now`))}>Try now</button></div>` : ''}
<dl class="nid" key="facts">
<div><dt>Last saved</dt><dd>${l ? at(l.at) : 'Not yet'}</dd></div><div><dt>New in it</dt><dd>${l ? `${large(l.sent)} of ${large(l.size)}` : '–'}</dd></div><div><dt>All copies together</dt><dd>${n.copies.length ? large(n.stored) : '–'}</dd></div></dl>
<div class="nir" key="where"><span><b>${p.kind === 'home' ? 'Another home of yours' : p.bucket}</b><span class="sm">${p.address}</span></span></div>
<div class="nir" key="hour"><span><b>Every night at</b><span class="sm">If this computer is off then, as soon as it is back.</span></span>${pick({ value: n.hour, options: Array.from({ length: 24 }, (_, h) => ({ value: h, label: hour(h) })), label: 'When it is saved', onchange: (v) => act(cx, () => patch(NIGHTLY, { hour: Number(v) })) })}</div>
<div class="tg" key="do">${n.running || n.failed ? '' : html`<button type="button" class="btn" onclick=${() => act(cx, () => post(`${NIGHTLY}/now`))}>Save now</button>`}<button type="button" class="tx" onclick=${() => off(cx)}>Turn off</button></div>
${n.copies.length ? html`<h3 class="nih" key="copiesh">Copies you can go back to</h3><ul class="nic" key="copies">${(cx.state.niAll ? n.copies : n.copies.slice(0, 7)).map((c) => html`<li key=${c.id}><span>${moment(c.at)}</span><span class="sm">${large(c.sent)} new</span></li>`)}</ul>${n.copies.length > 7 ? html`<button type="button" class="tx" key="all" onclick=${() => cx.set({ niAll: !cx.state.niAll })}>${cx.state.niAll ? 'Fewer' : `All ${n.copies.length}`}</button>` : ''}<p class="sm" key="stay">One for each of the last seven days, then one a week for four weeks. A new home starts from any of them, with “Start from a backup” on its first page.</p>` : ''}` }

export const every = (cx) => { const n = cx.data.nightly; return html`<section key="every" class="nis"><h2 class="h2">Every night, by itself</h2>
${n.place ? standing(cx, n) : cx.state.ni ? form(cx) : html`<p class="lead">Everyone and everything here is saved each night, away from this computer. After the first time only what changed is sent. It is encrypted before it leaves.</p><div class="tg"><button type="button" class="btn pri" onclick=${() => cx.set({ ni: fresh() })}>Choose where</button></div>`}</section>` }

// ---- keeping the copies of another home
async function stopKeeping(cx, k) {
  if (await ask({ title: 'Stop keeping copies?', text: k.last ? `The ${large(k.size)} that the other home saved here are deleted, and its code stops working.` : 'The code stops working.', yes: k.last ? 'Delete them' : 'Stop', red: true })) await act(cx, () => del(`${NIGHTLY}/keep`))
}
export const keeping = (cx) => { const k = cx.data.nightly.keeps, code = cx.state.code; return html`<section key="keeps" class="nis"><h2 class="h2">Keep copies for another home</h2>
${k ? html`<div class="nir"><span><b>${k.last ? `Last one came ${at(k.last)}` : 'Nothing came yet'}</b><span class="sm">${k.last ? `${large(k.size)} on this computer. Only the other home’s password opens it.` : 'Paste the code in the other home.'}</span></span></div>
${code ? html`<div class="aif"><label for="ni-mine">Its code</label><textarea id="ni-mine" class="fd cpy" rows="3" readonly>${code}</textarea><p class="sm">Whoever has it can store and delete copies here, but not read them.</p></div>` : ''}
<div class="tg">${code ? html`<button type="button" class="btn" onclick=${() => did(() => navigator.clipboard.writeText(code), 'Copied.')}>Copy</button>` : html`<button type="button" class="btn" onclick=${() => did(() => post(`${NIGHTLY}/keep`)).then((r) => { if (r) { cx.data.nightly = r; cx.set({ code: r.code }) } })}>Show the code</button>`}<button type="button" class="tx" onclick=${() => stopKeeping(cx, k)}>Stop</button></div>`
  : html`<p class="lead">This computer can be the place where another home of yours saves itself.</p><div class="tg"><button type="button" class="btn" onclick=${() => did(() => post(`${NIGHTLY}/keep`)).then((r) => { if (r) { cx.data.nightly = r; cx.set({ code: r.code }) } })}>Make a code</button></div>`}</section>` }
