// Settings: everything of this house saved every night by itself, and in one encrypted file to keep or to move with.
import { del, get, post } from '../lib/api.js'
import { byId, nameOf, refresh } from '../lib/house.js'
import { ask, did, icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { frame } from './app-frame.js'
import { answers } from './birth-parts.js'
import { live } from '../lib/parts.js'
import { AT, at, large, moment, said } from './backup-parts.js'
import { field } from './connections-forms.js'
import { every, keeping, NIGHTLY } from './nightly.js'

const LEAST = 12
const fresh = () => ({ one: '', two: '', why: 'keep', wrong: null, busy: false })

async function save(cx) {
  const s = cx.state
  if (s.busy) return
  const wrong = s.one.length < LEAST ? { one: `At least ${LEAST} characters. Three or four words work well.` } : s.one !== s.two ? { two: 'This is not the same as above.' } : null
  cx.set({ wrong })
  if (wrong) return cx.el.querySelector('[aria-invalid]')?.focus()
  const moving = s.why === 'move'
  if (moving && !await ask({ title: 'Pause everyone and save them?', text: 'They sleep from now on, here and in the file, so that nobody lives in two places. You wake them on the other computer.', yes: 'Pause and save' })) return
  cx.set({ busy: true })
  const r = await did(() => post(AT, { password: s.one, moving }))
  if (r) { cx.data = { ...r, nightly: cx.data.nightly }; cx.set({ ...fresh(), file: false }); cx.el.querySelector('h1')?.focus({ preventScroll: true }) } else cx.set({ busy: false })
}
const drop = async (cx, words) => { const r = await did(() => del(AT), words); if (r) { cx.data = { ...r, nightly: cx.data.nightly }; cx.draw(); void refresh() } }

const head = (right = '', name = 'One file, by hand') => html`<div class="k-who">${icon('lines', 18)}<h2>${name}</h2><span></span>${right}</div>`
const form = (cx) => { const s = cx.state, last = cx.data.last, set = (o) => cx.set({ ...o, wrong: null }); return html`<section key="form" class="k-up"><div class="k-in">${head('', cx.data.made ? 'Another file' : undefined)}${s.file ? '' : html`<p class="k-tx">To move to another computer, or to keep on a disk of your own. ${last ? `A file was last made ${at(last.at)}.` : 'None was made yet.'}</p><div class="k-acts"><button type="button" class="btn xs" onclick=${() => cx.set({ file: true })}>Make a file</button></div>`}${s.file ? html`<form class="bkf" novalidate onsubmit=${(e) => { e.preventDefault(); void save(cx) }}>
${answers({ name: 'why', label: 'What the file is for', value: s.why, list: [{ id: 'keep', name: 'To keep it safe', line: 'Everyone goes on as usual.' }, { id: 'move', name: 'To move to another computer', line: 'Everyone here is paused, and goes on there.' }], onpick: (why) => set({ why }) })}
<input type="text" class="vh" autocomplete="username" value="Backup of the house" tabindex="-1" aria-hidden="true" readonly>
${field({ id: 'bk1', label: 'A password for the file', type: 'password', value: s.one, wrong: s.wrong?.one, max: 200, hint: 'Write it down. Without it nobody can open the file, and nobody can give you a new one.', oninput: (one) => set({ one }) })}
${field({ id: 'bk2', label: 'The same again', type: 'password', value: s.two, wrong: s.wrong?.two, max: 200, oninput: (two) => set({ two }) })}
<button type="submit" class="btn pri" ?disabled=${s.busy}>${s.why === 'move' ? 'Pause and save everyone' : 'Save everyone'}</button></form>` : ''}</div></section>` }

/** It is being made: whose turn it is, and how large the file is. */
const making = (cx, d) => { const w = d.saving, who = w.who === null ? null : byId(w.who); return html`<section class="k-up bkn" key="making"><div class="k-in">${head(live('Saving'))}<b role="status">${w.step === 0 ? 'Getting ready' : who ? `Saving ${nameOf(who)}` : 'Saving the house'}</b><span class="tr" aria-hidden="true"><span style=${`width:${Math.round((Math.max(0, w.step - 0.5) / w.of) * 100)}%`}></span></span><p class="lead">${large(w.bytes)} so far. You can leave this page.</p><div class="tg"><button type="button" class="tx" onclick=${() => drop(cx, 'Stopped. Nothing was saved.')}>Stop</button></div></div></section>` }
const ready = (cx, d) => { const m = d.made; return html`<section class="k-up bkn" key="ready"><div class="k-in">${head()}<b role="status">Your file is ready</b><p class="lead">${large(m.size)}, saved ${at(m.at)}. ${m.moving ? 'Everyone here is paused. Take the file to the other computer, open Evoflock there and choose “Start from a backup”.' : 'Keep it on another disk, not only on this computer.'}</p>
<div class="tg"><a class="btn pri" href="/api/house-file/download" download>Download it</a><button type="button" class="tx" onclick=${() => drop(cx, 'It is no longer on this computer.')}>Remove it from here</button></div><p class="sm">It is removed from this computer by itself on ${moment(m.until)}. Your download stays.</p>${m.moving ? html`<p class="sm">Not moving after all? <a class="tx" href=${cx.href('safety')}>Let them go on here</a></p>` : ''}</div></section>` }

export default {
  css: true, every: 2_000,
  async load(cx) {
    if (cx.state.why === undefined) Object.assign(cx.state, fresh())
    const [file, nightly] = await Promise.all([get(AT, cx.signal), get(NIGHTLY, cx.signal)])
    return { ...file, nightly }
  },
  view(cx) {
    const d = cx.data
    return frame(cx, { title: 'Backup', line: 'Everyone and everything here, in a copy that only you can open.', body: html`
${d.arrived ? html`<a class="ntc warn" key="arrived" href=${cx.href('arrive')}>${icon('warn', 18)}<span>Those who moved in are asleep. Let them go on</span></a>` : ''}
${d.error ? html`<p class="btx" role="alert" key="error">${icon('warn', 18)}<span>The last file was not made. ${said(d.error)}</span></p>` : ''}
<div class="bkg"><div class="bks">${d.empty ? html`<section key="none" class="k-up old"><div class="k-in"><div class="k-who">${icon('up', 18)}<h2>Save everything</h2></div><p class="k-tx">Nobody lives here yet, so there is nothing to save.</p></div></section>` : every(cx)}
${d.saving ? making(cx, d) : d.made ? ready(cx, d) : ''}${d.saving || d.empty ? '' : form(cx)}</div>
<div class="bks"><section key="what" class="k-up"><div class="k-in"><div class="k-who">${icon('lines', 18)}<h2>What is in it</h2></div><ul class="bkl"><li><b>Everyone:</b> their minds, files, versions and history, also of those who are gone.</li><li><b>Everything shared:</b> chats, boards, projects, tests and the lab.</li><li><b>What they use:</b> your models, accounts and extensions with their keys. Whoever has a copy and its password can use them.</li><li><b>Not in it:</b> agents on other computers, a model that runs on this one, and programs installed outside of their home folders.</li></ul>
<p class="k-tx">Each night a copy of every mind is also kept on this computer. If its disk breaks, those are gone too.</p></div></section>
${keeping(cx)}
<section key="from" class="k-up"><div class="k-in"><div class="k-who">${icon('open', 18)}<h2>Start from a backup</h2></div><p class="k-tx">${d.empty ? 'Nobody lives here yet, so you can bring back a home that you saved.' : 'Only in a new home, where nobody lived yet. Choose “Start from a backup” on its first page.'}</p>${d.empty ? html`<div class="k-acts"><a class="btn xs" href=${cx.href('arrive')}>Start from a backup</a></div>` : ''}</div></section></div></div>` })
  },
}
