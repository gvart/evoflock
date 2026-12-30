// A new house that starts from the file of an earlier one: bring the file, open it, see who is in it, let them move in. The
// house starts again for that; then they sleep until they are let go on.
import { del, Failed, get, post } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, nameOf, refresh } from '../lib/house.js'
import { did, icon } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { answers } from './birth-parts.js'
import { AT, large, moment, said } from './backup-parts.js'
import { field } from './connections-forms.js'
import { freshPlace, missing, NIGHTLY, placeFields, placeOf } from './nightly.js'

const PIECE = 8 * 1024 * 1024
// an upload goes on while this page is drawn again
let up = null, going = false

async function bring(cx, file) {
  if (!file || up) return
  const mine = up = { name: file.name, size: file.size, have: 0, stop: new AbortController() }
  cx.set({ wrong: '' })
  try {
    if (!file.size) throw new Error('This file is empty.')
    for (let n = 0; n < file.size;) {
      const end = Math.min(file.size, n + PIECE), body = await file.slice(n, end).arrayBuffer()
      let tries = 0
      for (;;) {
        const r = await fetch(`/api${AT}/bring?at=${n}${end === file.size ? '&last=1' : ''}`, { method: 'POST', signal: mine.stop.signal, headers: { 'content-type': 'application/octet-stream' }, body }).catch((err) => { if (err.name === 'AbortError' || ++tries > 5) throw err; return null })
        if (!r) { await new Promise((x) => { setTimeout(x, 1000 * tries) }); continue }
        const a = await r.json().catch(() => null)
        // a piece that arrived, though its answer did not
        if (!r.ok && !(r.status === 409 && a?.have === end)) throw new Failed(a?.error ?? 'It could not be copied.', r.status, a)
        break
      }
      n = mine.have = end
      if (cx.el.isConnected) cx.draw()
    }
    up = null
    await cx.reload()
    cx.el.querySelector('#arp')?.focus()
  } catch (err) { up = null; cx.set({ wrong: err.name === 'AbortError' ? '' : err instanceof TypeError ? 'The house can’t be reached. Try again.' : said(err.message) }) }
}
const leave = async (cx) => { up?.stop.abort(); const r = await did(() => del(`${AT}/bring`)); if (r) { cx.data = { ...r, nightly: cx.data.nightly }; cx.set({ pass: '', wrong: '' }) } }
async function open(cx) {
  if (!cx.state.pass) return cx.set({ wrong: 'Type the password of the file.' })
  cx.set({ wrong: '' })
  try { cx.data = { ...await post(`${AT}/open`, { password: cx.state.pass }), nightly: cx.data.nightly }; cx.draw() } catch (err) { cx.set({ wrong: said(err.message) }) }
}
async function moveIn(cx) {
  if (going) return
  try { await post(`${AT}/in`) } catch (err) { return cx.set({ wrong: said(err.message) }) }
  going = true; cx.draw()
  // it answers for a moment, then not at all, and then as another house, which does not know who signed in
  for (;;) {
    await new Promise((r) => { setTimeout(r, 1500) })
    const r = await fetch(`/api${AT}`).catch(() => null)
    if (!r) continue
    const h = r.ok ? await r.json().catch(() => null) : null
    if (r.status === 401 || h?.arrived || h?.failed) return location.reload()
  }
}
async function go(cx) { const r = await did(() => post(`${AT}/go`), 'They go on.'); if (r) { cx.data = { ...r, nightly: cx.data.nightly }; cx.draw(); void refresh() } }

const bar = (part, words) => html`<div class="aid"><span class="tr" role="img" aria-label=${words}><span style=${`width:${Math.round(part * 100)}%`}></span></span><p class="sm">${words}</p></div>`
const wrong = (words) => (words ? html`<p class="btx" role="alert" key="wrong">${icon('warn', 18)}<span>${words}</span></p>` : '')
const page = (title, line, body) => html`<div class="arv"><h1>${title}</h1><p class="lead" role="status">${line}</p>${body}</div>`
const back = (cx) => html`<a class="tx" href=${cx.href('start')}>${icon('back', 16, 2)}Back to the welcome</a>`

/** Where a home was saved every night: what is typed, and then its copies. */
async function lookThere(cx) {
  const s = cx.state.far, set = (o) => { Object.assign(s, o); cx.draw() }
  const wrong = missing(s) || !s.pass ? { ...missing(s), ...(s.pass ? {} : { pass: 'Type the password of the copies.' }) } : null
  set({ wrong, fail: '' })
  if (wrong) return cx.el.querySelector('[aria-invalid]')?.focus()
  set({ busy: true })
  try { const r = await post(`${NIGHTLY}/look`, { place: placeOf(s), password: s.pass }); set({ busy: false, copies: r.copies, pick: r.copies[0]?.id ?? '' }); cx.el.querySelector('h1')?.focus() } catch (err) { set({ busy: false, fail: said(err.message) }) }
}
async function fetchCopy(cx) {
  const s = cx.state.far
  if (s.busy) return
  Object.assign(s, { busy: true, fail: '' }); cx.draw()
  try { await post(`${NIGHTLY}/fetch`, { id: s.pick }); cx.state.far = null; await cx.reload() } catch (err) { Object.assign(s, { busy: false, fail: said(err.message) }); cx.draw() }
}
const far = (cx) => { const s = cx.state.far, set = (o) => { Object.assign(s, o, { wrong: null, fail: '' }); cx.draw() }
  if (s.copies) return page('Which copy?', 'The newest is usually the one you want.', html`<form novalidate onsubmit=${(e) => { e.preventDefault(); void fetchCopy(cx) }}>${wrong(s.fail)}${answers({ name: 'copy', label: 'Copies', value: s.pick, list: s.copies.map((c) => ({ id: c.id, name: moment(c.at), line: `${c.names.slice(0, 4).join(', ')}${c.names.length > 4 ? ` and ${c.names.length - 4} more` : ''}, ${large(c.size)}` })), onpick: (pick) => set({ pick }) })}<div class="tg"><button type="submit" class="btn pri" ?disabled=${s.busy}>Get this one</button><button type="button" class="tx" onclick=${() => set({ copies: null })}>Back</button></div></form>`)
  return page('Where was it saved?', 'The same place and password as in your other home.', html`<form novalidate onsubmit=${(e) => { e.preventDefault(); void lookThere(cx) }}>${placeFields(s, set, { back: true })}${field({ id: 'ni-pass', label: 'Password of the copies', type: 'password', value: s.pass, wrong: s.wrong?.pass, max: 200, oninput: (pass) => set({ pass }) })}${wrong(s.fail)}<div class="tg"><button type="submit" class="btn pri" ?disabled=${s.busy}>${s.busy ? 'Looking…' : 'Look there'}</button><button type="button" class="tx" onclick=${() => cx.set({ far: null })}>Back</button></div></form>`) }
const fetching = (cx, g) => page('Getting your home', 'You can leave this page open. Nothing here changes yet.', html`${bar(g.of ? g.have / g.of : 0, `${large(g.have)} of ${large(g.of)}`)}<button type="button" class="tx" onclick=${async () => { await did(() => post(`${NIGHTLY}/stop`)); await cx.reload() }}>Stop</button>`)

const choose = (cx, d) => page('Start from a backup', 'Bring the file that you saved in your other house. Everyone in it moves in here.', html`${wrong(cx.state.wrong || (d.nightly.lost ? `The copy did not arrive. ${said(d.nightly.lost)}` : d.failed ? `They could not move in. ${said(d.failed)}` : ''))}
${up ? html`${bar(up.have / up.size, `${large(up.have)} of ${large(up.size)}`)}<button type="button" class="tx" onclick=${() => leave(cx)}>Stop</button>`
  : html`<label class=${`ard${cx.state.over ? ' on' : ''}`} ondragover=${(e) => { e.preventDefault(); if (!cx.state.over) cx.set({ over: true }) }} ondragleave=${() => cx.set({ over: false })} ondrop=${(e) => { e.preventDefault(); cx.state.over = false; void bring(cx, e.dataTransfer.files[0]) }}><b>Choose the file</b><span class="sm">Its name ends in .evoflock. You can also drop it here.</span><input type="file" class="vh" onchange=${(_e, el) => { const f = el.files[0]; el.value = ''; void bring(cx, f) }}></label><button type="button" class="btn" onclick=${() => cx.set({ far: { ...freshPlace(), pass: '', wrong: null, fail: d.nightly.lost ? said(d.nightly.lost) : '', copies: null } })}>It was saved every night</button>${back(cx)}`}`)

const locked = (cx, d) => { const c = d.coming; return c.reading
  ? page('Reading the file', 'All of it is checked before anything here changes.', html`${bar(c.bytes / c.size, `${large(c.bytes)} of ${large(c.size)}`)}`)
  : page('What is its password?', `The one you chose when you saved it. The file is here: ${large(c.size)}.`, html`<form novalidate onsubmit=${(e) => { e.preventDefault(); void open(cx) }}>${field({ id: 'arp', label: 'Password of the file', type: 'password', value: cx.state.pass ?? '', wrong: cx.state.wrong || said(c.error), max: 200, oninput: (pass) => cx.set({ pass, wrong: '' }) })}<div class="tg"><button type="submit" class="btn pri">Open it</button><button type="button" class="tx" onclick=${() => leave(cx)}>Use another file</button></div></form>`) }

const who = (cx, d) => { const h = d.coming.holds, n = h.creatures.length; return page(n === 1 ? `${h.creatures[0].name ?? 'Somebody'} is in it` : `${n} are in it`, `Saved on ${moment(h.at)}.${h.gone ? ` ${h.gone === 1 ? 'One life that is over is' : `${h.gone} lives that are over are`} in it too.` : ''}`, html`${wrong(cx.state.wrong)}
<ul class="arw">${h.creatures.map((c) => html`<li key=${c.id}><span>${creature({ id: c.id, lifeId: 1, alive: true, colours: c.colours }, 46, { awake: false })}</span><span><b>${c.name ?? 'No name yet'}</b><span class="sm">Born on ${moment(c.bornAt)}</span></span></li>`)}</ul>
<p>What you set up in this house so far is replaced. Its password stays.${h.moving ? '' : ' If they still live in the other house, pause them there first, or each of them lives twice.'}</p>
<div class="tg"><button type="button" class="btn pri" onclick=${() => moveIn(cx)}>Let them move in</button><button type="button" class="tx" onclick=${() => leave(cx)}>Use another file</button></div>`) }

const here = (cx, d) => { const w = d.arrived.waiting, all = w.every((x) => x.ready), sleepers = w.map((x) => byId(x.id)).filter(Boolean).map(nameOf)
  return page(d.arrived.go ? 'They go on' : 'They are here', d.arrived.go ? 'Whoever is ready wakes up now. The others follow by themselves.' : `They sleep, as they were on ${moment(d.arrived.saved)}. The time since then doesn’t count for their lives.`, html`
<ul class="arw">${w.map((x) => { const c = byId(x.id); return html`<li key=${x.id}><span>${c ? creature(c, 46, { awake: false }) : ''}</span><span><b>${c ? nameOf(c) : `Number ${x.id}`}</b><span class="sm" style=${x.trouble ? 'color:var(--warn)' : ''}>${x.ready ? 'Ready' : x.trouble ?? 'Getting its programs. This takes a minute.'}</span></span></li>` })}</ul>
${w.length ? html`<p class="sm">${d.arrived.go ? '' : 'Make sure they don’t also live on in the other house. '}They are told that they slept, and since when.</p>` : ''}
<div class="tg">${d.arrived.go || !w.length ? '' : html`<button type="button" class="btn pri" onclick=${() => go(cx)}>Let ${w.length === 1 ? sleepers[0] ?? 'it' : 'them'} go on</button>`}<a class=${`btn${d.arrived.go ? ' pri' : ''}`} href="#/">${all || d.arrived.go ? 'Go home' : 'Look around'}</a></div>`) }

export default {
  css: true, every: 1_500, fresh: true,
  async load(cx) { const [file, nightly] = await Promise.all([get(AT, cx.signal), get(NIGHTLY, cx.signal)]); return { ...file, nightly } },
  drawn(cx) {
    // the step that comes next is read out, and has the keys
    const d = cx.data, step = d && `${!!d.arrived}${!!d.coming?.holds}${!!d.coming}`
    if (step && cx.state.step && step !== cx.state.step && !cx.el.querySelector('#arp')) { const h = cx.el.querySelector('h1'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }) } }
    if (step) cx.state.step = step
    if (d?.arrived) cx.state.came = true
  },
  view(cx) {
    const d = cx.data
    if (going) return page('They are moving in', 'This can take some minutes. The page comes back by itself, and may ask for the password of this house.', html`<p class="aib"><span class="spn"></span><span>Unpacking</span></p>`)
    if (d.arrived) return here(cx, d)
    if (cx.state.came) return page('Everyone is at home', 'They go on with their lives. This home is not saved every night yet, even if the old one was.', html`<div class="tg"><a class="btn pri" href="#/">Go home</a><a class="btn" href=${cx.href('backup')}>Save it every night</a></div>`)
    if (!d.empty) return page('Somebody lives here already', 'A file can only be brought to a house where nobody lived yet.', html`<div class="tg"><a class="btn pri" href="#/">Go home</a><a class="btn" href=${cx.href('backup')}>Save this house</a></div>`)
    return d.nightly.getting ? fetching(cx, d.nightly.getting) : d.coming?.holds ? who(cx, d) : d.coming ? locked(cx, d) : cx.state.far ? far(cx) : choose(cx, d)
  },
}
