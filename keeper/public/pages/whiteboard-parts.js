// What opens over a whiteboard: a document, a table, who is on it, how it was, sharing it in Talk, asking for changes.
import { get, patch, post } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, nameOf } from '../lib/house.js'
import { when } from '../lib/time.js'
import { dialog, say } from '../lib/ui.js'
import { html } from '../lib/view.js'

const fail = (err) => { if (err.status !== 401) say(err.message || 'That did not work.', { bad: true }) }
const who = (by) => (by.creature === null ? 'You' : by.name ?? `Creature ${by.creature}`)

/** A document's words, drawn: headings, lists and paragraphs. Nothing in it is run. `was`: lines that were there before are plain, new ones are marked. */
export function words(text, was = null) {
  const old = was === null ? null : new Set(was.split('\n').map((l) => l.trim()).filter(Boolean)), out = []
  let list = null
  const mark = (l) => (old && !old.has(l.trim()) ? 'new' : null)
  for (const raw of text.split('\n')) {
    const l = raw.trimEnd(), h = /^(#{1,3})\s+(.*)$/.exec(l), li = /^\s*(?:[-*]|\d+[.)])\s+(.*)$/.exec(l)
    if (li) { (list ??= []).push(html`<li class=${mark(l)}>${li[1]}</li>`); continue }
    if (list) { out.push(html`<ul>${list}</ul>`); list = null }
    if (!l.trim()) continue
    out.push(h ? (h[1].length === 1 ? html`<h3 class=${mark(l)}>${h[2]}</h3>` : html`<h4 class=${mark(l)}>${h[2]}</h4>`) : html`<p class=${mark(l)}>${l}</p>`)
  }
  if (list) out.push(html`<ul>${list}</ul>`)
  return out
}

/** A document, to read, with its drafts and what changed since the one before; and to write. */
export async function openDoc(cx, board, item, done, write = false) {
  let drafts = [], n = item.data.draft, edit = write, title = item.data.title, text = item.data.text, busy = false, diff = false
  try { drafts = (await get(`/whiteboards/${board}/items/${item.id}/drafts`)).drafts } catch { /* shown without them */ }
  const of = (k) => drafts.find((d) => d.n === k)
  await dialog({ label: item.data.title, wide: true, safe: null, view: (close, draw) => {
    const d = of(n) ?? { n, title: item.data.title, text: item.data.text, by: item.changedBy, at: item.changedAt }, before = of(n - 1)
    const keep = async (asNew) => {
      busy = true; draw()
      try { await patch(`/whiteboards/${board}/items/${item.id}`, { title: title.trim() || item.data.title, text, ...(asNew ? { draft: true } : {}) }); await done(); close(true) } catch (err) { fail(err); busy = false; draw() }
    }
    if (edit) return html`<h2 class="dlh">Write the document</h2><label class="lab wbdl" for="wbdt">Its title</label><input id="wbdt" class="fd wbdf" maxlength="80" value=${title} oninput=${(_e, t) => { title = t.value }}><label class="lab wbdl" for="wbdx">Its words</label><textarea id="wbdx" class="fd wbdx" maxlength="60000" value=${text} oninput=${(_e, t) => { text = t.value }}></textarea><p class="sm">A line that begins with # is a heading, one that begins with - is a point of a list.</p>
<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => { if (write) close(null); else { edit = false; draw() } }}>Not now</button><button type="button" class="btn" ?disabled=${busy} onclick=${() => keep(true)}>Keep as a new draft</button><button type="button" class="btn pri" ?disabled=${busy} onclick=${() => keep(false)}>Keep</button></div>`
    return html`<h2 class="dlh">${d.title}</h2><div class="wbdh"><label class="vh" for="wbdn">Which draft</label><select id="wbdn" class="fd" onchange=${(_e, s) => { n = Number(s.value); draw() }}>${(drafts.length ? drafts : [d]).map((x) => html`<option value=${x.n} ?selected=${x.n === n}>Draft ${x.n}${x.n === item.data.draft ? ', the newest' : ''}</option>`)}</select><span class="sm">${who(d.by)}, ${when(d.at)}</span>${before ? html`<label class="wbdc"><input type="checkbox" ?checked=${diff} onchange=${(_e, c) => { diff = c.checked; draw() }}>Mark what is new since draft ${n - 1}</label>` : ''}</div>
<div class="wbpaper">${d.text.trim() ? words(d.text, diff && before ? before.text : null) : html`<p class="wbnone">Nothing written yet.</p>`}</div>
<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Close</button>${n === item.data.draft ? html`<button type="button" class="btn pri" onclick=${() => { edit = true; draw() }}>Write in it</button>` : html`<button type="button" class="btn pri" ?disabled=${busy} onclick=${() => { title = d.title; text = d.text; void keep(true) }}>Make this the newest draft</button>`}</div>`
  } })
}

/** The versions of an app: who made each and when, and back to an earlier one. */
export async function versionsOf(cx, board, item, done) {
  let versions = [], busy = false
  try { versions = (await get(`/whiteboards/${board}/items/${item.id}/drafts`)).drafts } catch { /* said in it */ }
  await dialog({ label: `Versions of ${item.data.title}`, view: (close, draw) => html`<h2 class="dlh">Versions of “${item.data.title}”</h2><p class="dlt">Each time its page was changed, the one before was kept. The whiteboard runs the one you choose.</p>
${versions.length ? html`<ul class="wbvs">${versions.map((v) => html`<li key=${v.n}><span><b>Version ${v.n}</b><span class="sm"> · ${who(v.by)}, ${when(v.at)}</span></span>${v.n === item.data.version ? html`<span class="sm">On the whiteboard now</span>` : html`<button type="button" class="btn" ?disabled=${busy} onclick=${async () => { busy = true; draw(); try { await patch(`/whiteboards/${board}/items/${item.id}`, { version: v.n }); await done(); close(true) } catch (err) { fail(err); busy = false; draw() } }}>Use this one</button>`}</li>`)}</ul>` : html`<p class="wbnone">They can’t be read right now.</p>`}
<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Close</button></div>` })
}

/** A table, to change: one row a line, cells parted by | . */
export async function tableOf(cx, board, item, done) {
  let title = item.data.title, text = [item.data.cols, ...item.data.rows].map((r) => r.join(' | ')).join('\n'), busy = false
  await dialog({ label: 'Change the table', wide: true, view: (close, draw) => html`<h2 class="dlh">Change the table</h2><label class="lab wbdl" for="wbtt">Its title</label><input id="wbtt" class="fd wbdf" maxlength="80" value=${title} oninput=${(_e, t) => { title = t.value }}><label class="lab wbdl" for="wbtx">Its rows</label><textarea id="wbtx" class="fd wbdx tab" value=${text} oninput=${(_e, t) => { text = t.value }}></textarea><p class="sm">One row on each line, with | between the cells. The first line names the columns.</p>
<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Not now</button><button type="button" class="btn pri" ?disabled=${busy} onclick=${async () => {
    const rows = text.split('\n').filter((l) => l.trim()).map((l) => l.split('|').map((c) => c.trim()))
    if (!rows.length) return say('A table needs at least the line that names its columns.', { bad: true })
    busy = true; draw()
    try { await patch(`/whiteboards/${board}/items/${item.id}`, { title, cols: rows[0], rows: rows.slice(1).map((r) => r.slice(0, rows[0].length)) }); await done(); close(true) } catch (err) { fail(err); busy = false; draw() }
  }}>Keep</button></div>` })
}

/** What should change in a section an agent said was ready. */
export async function askChanges(cx, board, item, name, done) {
  let text = '', busy = false
  await dialog({ label: 'Ask for changes', view: (close, draw) => html`<h2 class="dlh">What should change?</h2><p class="dlt">${name} wakes for it and goes on with “${item.data.title}”.</p><label class="vh" for="wbac">What should change</label><textarea id="wbac" class="fd wbdx short" maxlength="4000" value=${text} oninput=${(_e, t) => { text = t.value; draw() }}></textarea>
<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Not now</button><button type="button" class="btn pri" ?disabled=${busy || !text.trim()} onclick=${async () => { busy = true; draw(); try { await post(`/whiteboards/${board}/items/${item.id}/answer`, { ok: false, text }); await done(); say(`${name} was told what should change.`); close(true) } catch (err) { fail(err); busy = false; draw() } }}>Ask for it</button></div>` })
}

/** Who is on a whiteboard: put agents on it, or take them off. */
export async function people(cx, b, done) {
  let agents = []
  try { agents = (await get('/whiteboards')).agents } catch (err) { return fail(err) }
  const on = new Set(b.members.map((m) => m.creature)), was = new Set(on)
  let busy = false
  await dialog({ label: 'Who is on this whiteboard', view: (close, draw) => html`<h2 class="dlh">Who is on this whiteboard</h2><p class="dlt">Those on it see everything here, can put things on it and comment. You are on every whiteboard.</p>
<ul class="wbwho">${agents.map((a) => html`<li key=${a.id}><label>${creature(byId(a.id) ?? { id: a.id }, 32)}<span>${a.name ?? `Agent ${a.id}`}</span><input type="checkbox" ?checked=${on.has(a.id)} onchange=${(_e, c) => { if (c.checked) on.add(a.id); else on.delete(a.id); draw() }}></label></li>`)}${agents.length ? '' : html`<li class="sm">Nobody lives here yet who could be on it.</li>`}</ul>
<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Not now</button><button type="button" class="btn pri" ?disabled=${busy} onclick=${async () => { busy = true; draw(); try { await patch(`/whiteboards/${b.id}`, { add: [...on].filter((i) => !was.has(i)), remove: [...was].filter((i) => !on.has(i)) }); await done(); close(true) } catch (err) { fail(err); busy = false; draw() } }}>Keep</button></div>` })
}

/** How it was earlier: choose a time to look at. */
export async function earlier(cx, S, shown, done) {
  let states = []
  try { states = (await get(`/whiteboards/${S.id}/states`)).states } catch (err) { return fail(err) }
  const id = await dialog({ label: 'As it was', view: (close) => html`<h2 class="dlh">As it was</h2><p class="dlt">${states.length ? 'How this whiteboard looked before it changed. Look at one, and put it back if you like it better.' : 'Nothing is kept yet. From the first change on, how it was is kept here, about every ten minutes while somebody works.'}</p>
<ul class="wbwho">${states.map((s) => html`<li key=${s.id}><button type="button" class="wbrow" onclick=${() => close(s.id)}><span>${when(s.at)}</span><small>${s.things} thing${s.things === 1 ? '' : 's'}</small></button></li>`)}</ul><div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Close</button></div>` })
  if (id === null) return
  try { const r = await get(`/whiteboards/${S.id}/states/${id}`); S.was = { id, at: r.at, items: r.items }; S.sel = null; S.thread = null; shown() } catch (err) { fail(err); void done() }
}

/** Shows a whiteboard, or one thing on it, in a room of Talk. Those in the room who are not on it are put on it. */
export async function share(cx, b, item) {
  let rooms = []
  try { rooms = (await get('/chat')).rooms.filter((r) => !r.closed) } catch (err) { return fail(err) }
  const name = (r) => r.name || (r.members ?? []).map((m) => nameOf(byId(m.creature)) || m.name || `Creature ${m.creature}`).join(', ') || nameOf(byId(r.creature)) || 'A room'
  let room = rooms[0]?.id ?? null, text = '', busy = false, whole = !item
  const label = item ? (item.data.title || item.data.text || item.data.caption || 'a thing').slice(0, 60).replace(/[\]\n]/g, ' ') : ''
  await dialog({ label: 'Share in Talk', view: (close, draw) => {
    const r = rooms.find((x) => x.id === room), missing = r && b.own === null ? r.members.filter((m) => !b.members.some((x) => x.creature === m.creature)) : []
    return html`<h2 class="dlh">Share in Talk</h2>${rooms.length ? html`<label class="lab wbdl" for="wbsr">Where</label><select id="wbsr" class="fd wbdf" onchange=${(_e, s) => { room = Number(s.value); draw() }}>${rooms.map((x) => html`<option value=${x.id} ?selected=${x.id === room}>${name(x)}</option>`)}</select>
${item ? html`<fieldset class="wbfs"><legend class="lab">What</legend><label><input type="radio" name="wbwhat" ?checked=${whole} onchange=${() => { whole = true; draw() }}>The whole whiteboard</label><label><input type="radio" name="wbwhat" ?checked=${!whole} onchange=${() => { whole = false; draw() }}>Only “${label}”</label></fieldset>` : ''}
<label class="lab wbdl" for="wbsx">Your words with it</label><input id="wbsx" class="fd wbdf" maxlength="500" value=${text} oninput=${(_e, t) => { text = t.value }}>
${b.own !== null ? html`<p class="sm">This one is ${nameOf(byId(b.own)) || 'an agent'}’s own: others in the room see the card, but cannot open it.</p>` : missing.length ? html`<p class="sm">${missing.map((m) => nameOf(byId(m.creature)) || `Creature ${m.creature}`).join(', ')} ${missing.length === 1 ? 'is' : 'are'} put on the whiteboard too, so that everyone in the room can open it.</p>` : ''}` : html`<p class="dlt">There is no room in Talk yet to share it in.</p>`}
<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Not now</button><button type="button" class="btn pri" ?disabled=${busy || room === null} onclick=${async () => {
      busy = true; draw()
      try {
        if (missing.length) await patch(`/whiteboards/${b.id}`, { add: missing.map((m) => m.creature) })
        const card = whole ? `[whiteboard ${b.id}: ${b.title.replace(/[\]\n]/g, ' ')}]` : `[whiteboard ${b.id}/${item.id}: ${label}]`
        await post(`/chat/rooms/${room}/messages`, { text: `${text.trim() ? `${text.trim()}\n` : ''}${card}` })
        say(`Shared in ${name(r)}.`); close(true)
      } catch (err) { fail(err); busy = false; draw() }
    }}>Share</button></div>` } })
}
