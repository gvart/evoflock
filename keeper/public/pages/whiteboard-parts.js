// What opens over a whiteboard: a document, a table, who is on it, how it was, sharing it in Talk, asking for changes.
import { del, get, patch, post } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, nameOf } from '../lib/house.js'
import { when } from '../lib/time.js'
import { inline } from '../lib/rich.js'
import { dialog, icon, pick, say } from '../lib/ui.js'
import { html } from '../lib/view.js'

const pic = (d, size = 16) => html`<svg class="ic" width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${d}/></svg>`
const fail = (err) => { if (err.status !== 401) say(err.message || 'That did not work.', { bad: true }) }
/** Who did something, or who is on it: one that has no name yet is told by its number. */
/** An address of one place begins with `in` and its room; what follows is as everywhere. */
export const boardSub = (cx) => (cx.sub[0] === 'in' ? cx.sub.slice(2) : cx.sub)
export const placeSub = (cx) => (cx.sub[0] === 'in' ? cx.sub[1] ?? null : null)
export const who = (by) => (by.creature === null ? 'You' : by.name || nameOf(byId(by.creature)) || `Agent ${by.creature}`)
export const names = (l) => l.map(who).join(', ')

/** The line that begins or ends a piece of code. */
export const FENCE = /^\s*```[^`]*$/
/** A document's words, drawn: headings, lists, paragraphs, code, and what is bold or a link in them. Nothing in it is run. `was`: lines that were there before are plain, new ones are marked. */
export function words(text, was = null) {
  const old = was === null ? null : new Set(was.split('\n').map((l) => l.trim()).filter(Boolean)), out = []
  let list = null, code = null
  const mark = (l) => (old && !old.has(l.trim()) ? 'new' : null)
  for (const raw of text.split('\n')) {
    if (FENCE.test(raw)) { if (code) { out.push(html`<pre tabindex="0"><code>${code}</code></pre>`); code = null } else { if (list) { out.push(html`<ul>${list}</ul>`); list = null } code = [] } continue }
    if (code) { code.push(html`<span class=${mark(raw)}>${`${raw}\n`}</span>`); continue }
    const l = raw.trimEnd(), h = /^(#{1,3})\s+(.*)$/.exec(l), li = /^\s*(?:[-*]|\d+[.)])\s+(.*)$/.exec(l)
    if (li) { (list ??= []).push(html`<li class=${mark(l)}>${inline(li[1])}</li>`); continue }
    if (list) { out.push(html`<ul>${list}</ul>`); list = null }
    if (!l.trim()) continue
    out.push(h ? (h[1].length === 1 ? html`<h3 class=${mark(l)}>${inline(h[2])}</h3>` : html`<h4 class=${mark(l)}>${inline(h[2])}</h4>`) : html`<p class=${mark(l)}>${inline(l)}</p>`)
  }
  if (list) out.push(html`<ul>${list}</ul>`)
  if (code) out.push(html`<pre tabindex="0"><code>${code}</code></pre>`)
  return out
}

const BOX = 'M4 5h16v4H4zM6 9v10h12V9M10 13h4', BIN = 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', BACK = 'M9 7l-5 5 5 5M4 12h10a6 6 0 0 1 6 6'
/** Puts one into the archive, or brings it back. `done`: shows how it is then. */
export async function archive(b, on, done) {
  try { await patch(`/whiteboards/${b.id}`, { closed: on }) } catch (err) { return fail(err) }
  say(on ? 'Archived. It is kept as it is.' : 'It is back, and can be worked on again.', on ? { undo: () => archive(b, false, done) } : {})
  await done()
}
const TWO = 'M9 8h11v12H9zM6 16H4V4h11v2'
/** Makes a second one of it and shows that. */
async function copy(b, open) {
  let v
  try { v = (await post(`/whiteboards/${b.id}/copy`, {})).whiteboard } catch (err) { return fail(err.status === 404 ? { message: 'This home is too old to copy a whiteboard. Update it in App settings.' } : err) }
  say(`This is the copy: “${v.title}”.`); open(v)
}
/** Those being deleted: an open one is not asked for again while its page is left. */
export const leaving = new Set()
/** Deletes one after a question, or archives it when that is enough. `gone`: after it was deleted. */
export async function drop(b, done, gone) {
  const n = b.things, does = await dialog({ label: 'Delete this whiteboard', safe: null, view: (close) => html`<h2 class="dlh">Delete “${b.title}”?</h2><p class="dlt">Everything on it goes too${n ? `: ${n} thing${n === 1 ? '' : 's'}, the comments and all earlier states` : ', with the comments and all earlier states'}. This can’t be undone.${b.closed ? '' : ' To only get it out of the way, archive it.'}</p>
<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Not now</button>${b.closed ? '' : html`<button type="button" class="btn" onclick=${() => close('archive')}>Archive</button>`}<button type="button" class="btn red" onclick=${() => close('delete')}>Delete for good</button></div>` })
  if (does === 'archive') return archive(b, true, done)
  if (does !== 'delete') return
  leaving.add(b.id)
  try { await del(`/whiteboards/${b.id}`) } catch (err) { leaving.delete(b.id); return fail(err) }
  say('Deleted.'); await gone()
}
/** What can be done with a whole whiteboard, under its three dots. An agent's own stays with it as long as it lives. */
export const canGo = (b) => b.own === null || b.left === true
export const moreOf = (b, shut, done, gone, open = null) => html`<div data-ui class="wbpop wbmm" role="group" aria-label=${`What to do with ${b.title}`} onkeydown=${(e) => { if (e.key === 'Escape') { e.stopPropagation(); shut() } }}>
${open ? html`<button type="button" class="wbop" onclick=${() => { shut(); void copy(b, open) }}>${pic(TWO, 20)}<span><b>Make a copy</b><small>${b.room === null || b.own !== null ? 'For you, to change as you like' : 'For the same people'}</small></span></button>` : ''}<button type="button" class="wbop" onclick=${() => { shut(); void archive(b, !b.closed, done) }}>${pic(b.closed ? BACK : BOX, 20)}<span><b>${b.closed ? 'Bring it back' : 'Archive'}</b><small>${b.closed ? 'It can be worked on again' : 'Out of the way, kept as it is'}</small></span></button>
<button type="button" class="wbop del" onclick=${() => { shut(); void drop(b, done, gone) }}>${pic(BIN, 20)}<span><b>Delete</b><small>Gone for good, for everyone</small></span></button></div>`
export const dots = (b, open, press, cls = 'wbmo') => html`<button type="button" data-ui class=${cls} aria-label=${`More: ${b.title}`} aria-expanded=${String(open)} onclick=${press}>${icon('more', 22, 3)}</button>`

/** Writes words into a thing, with how it was when the person began (`saw`), so that nobody's are written over unseen. When somebody took the
 *  thing away meanwhile, it comes back with them. Gives the thing. */
export async function writeIn(board, id, now, saw) {
  const at = `/whiteboards/${board}/items/${id}`, body = saw ? { ...now, saw } : now
  try { return (await patch(at, body)).item } catch (err) {
    if (err.status !== 404) throw err
    await post(`${at}/back`)
    const i = (await patch(at, body)).item
    say('Somebody had taken it away meanwhile. It is back, with your words.')
    return i
  }
}
/** A document, to read, with its drafts and what changed since the one before; and to write. `talk`: how much was said on it, and what shows that. */
export async function openDoc(cx, board, item, done, write = false, still = false, talk = null) {
  let drafts = [], n = item.data.draft, edit = write, title = item.data.title, text = item.data.text, busy = false, diff = false
  try { drafts = (await get(`/whiteboards/${board}/items/${item.id}/drafts`)).drafts } catch { /* shown without them */ }
  const of = (k) => drafts.find((d) => d.n === k)
  const to = await dialog({ label: item.data.title, wide: true, safe: null, view: (close, draw) => {
    const d = of(n) ?? { n, title: item.data.title, text: item.data.text, by: item.changedBy, at: item.changedAt }, before = of(n - 1)
    const keep = async (asNew) => {
      busy = true; draw()
      try {
        const i = await writeIn(board, item.id, { title: title.trim() || item.data.title, text, ...(asNew ? { draft: true } : {}) }, { title: item.data.title, text: item.data.text })
        if (i.beside) say(`${who(i.beside)} wrote in it meanwhile. Yours is the newest draft, theirs is the one before.`)
        await done(); close(true)
      } catch (err) { fail(err); busy = false; draw() }
    }
    if (edit) return html`<h2 class="dlh">Write the document</h2><label class="lab wbdl" for="wbdt">Its title</label><input id="wbdt" class="fd wbdf" maxlength="80" value=${title} oninput=${(_e, t) => { title = t.value }}><label class="lab wbdl" for="wbdx">Its words</label><textarea id="wbdx" class="fd wbdx" maxlength="60000" value=${text} oninput=${(_e, t) => { text = t.value }}></textarea><p class="sm">A line that begins with # is a heading, one that begins with - is a point of a list, and words between ** and ** are bold.</p>
<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => { if (write) close(null); else { edit = false; draw() } }}>Not now</button><button type="button" class="btn" ?disabled=${busy} onclick=${() => keep(true)}>Keep as a new draft</button><button type="button" class="btn pri" ?disabled=${busy} onclick=${() => keep(false)}>Keep</button></div>`
    return html`<h2 class="dlh">${d.title}</h2><div class="wbdh"><label class="vh" for="wbdn">Which draft</label><select id="wbdn" class="fd" onchange=${(_e, s) => { n = Number(s.value); draw() }}>${(drafts.length ? drafts : [d]).map((x) => html`<option value=${x.n} ?selected=${x.n === n}>Draft ${x.n}${x.n === item.data.draft ? ', the newest' : ''}</option>`)}</select><span class="sm">${who(d.by)}, ${when(d.at)}</span>${before ? html`<label class="wbdc"><input type="checkbox" ?checked=${diff} onchange=${(_e, c) => { diff = c.checked; draw() }}>Mark what is new since draft ${n - 1}</label>` : ''}${talk ? html`<button type="button" class="btn" onclick=${() => close('talk')}>${talk.n ? `${talk.n} comment${talk.n === 1 ? '' : 's'}` : 'Comment on it'}</button>` : ''}</div>
<div class="wbpaper">${d.text.trim() ? words(d.text, diff && before ? before.text : null) : html`<p class="wbnone">Nothing written yet.</p>`}</div>
<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Close</button>${still ? '' : n === item.data.draft ? html`<button type="button" class="btn pri" onclick=${() => { edit = true; draw() }}>Write in it</button>` : html`<button type="button" class="btn pri" ?disabled=${busy} onclick=${() => { title = d.title; text = d.text; void keep(true) }}>Make this the newest draft</button>`}</div>`
  } })
  if (to === 'talk') talk.open()
}

/** The versions of an app: who made each and when, and back to an earlier one. */
export async function versionsOf(cx, board, item, done) {
  let versions = [], busy = false
  try { versions = (await get(`/whiteboards/${board}/items/${item.id}/drafts`)).drafts } catch { /* said in it */ }
  await dialog({ label: `Versions of ${item.data.title}`, view: (close, draw) => html`<h2 class="dlh">Versions of “${item.data.title}”</h2><p class="dlt">Each time its page was changed, the one before was kept. The whiteboard runs the one you choose.</p>
${versions.length ? html`<ul class="wbvs">${versions.map((v) => html`<li key=${v.n}><span><b>Version ${v.n}</b><span class="sm"> by ${who(v.by)}, ${when(v.at)}</span></span>${v.n === item.data.version ? html`<span class="sm">On the whiteboard now</span>` : html`<button type="button" class="btn" ?disabled=${busy} onclick=${async () => { busy = true; draw(); try { await patch(`/whiteboards/${board}/items/${item.id}`, { version: v.n }); await done(); close(true) } catch (err) { fail(err); busy = false; draw() } }}>Use this one</button>`}</li>`)}</ul>` : html`<p class="wbnone">They can’t be read right now.</p>`}
<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Close</button></div>` })
}

/** A table, to change: one row a line, cells parted by | . What a cell itself has of these is written with \ before it. */
const cellOut = (c) => c.replace(/\\(?=[n|\\])/g, '\\\\').replaceAll('|', '\\|').replaceAll('\n', '\\n'), cellIn = (c) => c.replace(/\\([n|\\])/g, (_all, k) => (k === 'n' ? '\n' : k)).trim()
export async function tableOf(cx, board, item, done) {
  let title = item.data.title, text = [item.data.cols, ...item.data.rows].map((r) => r.map(cellOut).join(' | ')).join('\n'), busy = false, over = false
  await dialog({ label: 'Change the table', wide: true, view: (close, draw) => html`<h2 class="dlh">Change the table</h2><label class="lab wbdl" for="wbtt">Its title</label><input id="wbtt" class="fd wbdf" maxlength="80" value=${title} oninput=${(_e, t) => { title = t.value }}><label class="lab wbdl" for="wbtx">Its rows</label><textarea id="wbtx" class="fd wbdx tab" value=${text} oninput=${(_e, t) => { text = t.value }}></textarea><p class="sm">One row on each line, with | between the cells. The first line names the columns.</p>
<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Not now</button><button type="button" class="btn pri" ?disabled=${busy} onclick=${async () => {
    const rows = text.split('\n').filter((l) => l.trim()).map((l) => l.split(/(?<!\\)\|/).map(cellIn))
    if (!rows.length) return say('A table needs at least the line that names its columns.', { bad: true })
    const wide = rows[0].length, long = rows.findIndex((r) => r.slice(wide).some(Boolean))
    if (long > 0) return say(`The row that begins with “${rows[long][0]}” has more cells than there are columns.`, { bad: true })
    busy = true; draw()
    try { await writeIn(board, item.id, { title, cols: rows[0], rows: rows.slice(1).map((r) => r.slice(0, wide)) }, over ? undefined : { title: item.data.title, cols: item.data.cols, rows: item.data.rows }); await done(); close(true) } catch (err) {
      // the same cell was changed: what was written stays here, and a second press puts it over theirs
      if (err.body?.meanwhile) { over = true; say(`${err.message} Keep puts yours over it, Not now leaves it as it is.`, { bad: true }) } else fail(err)
      busy = false; draw()
    }
  }}>Keep</button></div>` })
}

/** What should change in a section an agent said was ready. */
export async function askChanges(cx, board, item, name, done) {
  let text = '', busy = false
  await dialog({ label: 'Ask for changes', view: (close, draw) => html`<h2 class="dlh">What should change?</h2><p class="dlt">${name} wakes for it and goes on with “${item.data.title}”.</p><label class="vh" for="wbac">What should change</label><textarea id="wbac" class="fd wbdx short" maxlength="4000" value=${text} oninput=${(_e, t) => { text = t.value; draw() }}></textarea>
<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Not now</button><button type="button" class="btn pri" ?disabled=${busy || !text.trim()} onclick=${async () => { busy = true; draw(); try { await post(`/whiteboards/${board}/items/${item.id}/answer`, { ok: false, text }); await done(); say(`${name} was told what should change.`); close(true) } catch (err) { fail(err); busy = false; draw() } }}>Ask for it</button></div>` })
}

/** What one may do on a whiteboard: each level holds the ones before it. Access keeps them; this only shows and sets them. */
export const LEVELS = [['Look', 'Sees everything, changes nothing'], ['Comment', 'Also comments and asks questions'], ['Edit', 'Also adds, changes and removes things'], ['Manage', 'Also brings others and says what they may do']]
const ROOM = 'M21 12a8 8 0 0 1-11.800 7L4 20l1.200-4.500A8 8 0 1 1 21 12z', DOWN = 'M6 9l6 6 6-6', TICK = 'M5 12.500l4.500 4.500L19 7.500', PLUS = 'M12 5v14M5 12h14', LOCK = 'M7.500 10.500h9A2.500 2.500 0 0 1 19 13v5a2.500 2.500 0 0 1-2.500 2.500h-9A2.500 2.500 0 0 1 5 18v-5a2.500 2.500 0 0 1 2.500-2.500zM8.500 10.500V8a3.500 3.500 0 0 1 7 0v2.500'

/** Who is on a whiteboard and what each may do there: bring someone, choose a level, take one off. Every press is kept at once. */
export async function people(cx, b, done) {
  let agents = []
  try { agents = (await get('/whiteboards')).agents } catch (err) { return fail(err) }
  let cur = b, open = null, busy = false, changed = false
  await dialog({ label: 'Who is on this whiteboard', view: (close, draw) => {
    const send = async (body, said) => { if (busy) return; busy = true; draw(); try { cur = (await patch(`/whiteboards/${cur.id}`, body)).whiteboard; open = null; changed = true; if (said) say(said) } catch (err) { fail(err) } busy = false; draw() }
    const nameOfAgent = (id) => nameOf(byId(id)) || agents.find((a) => a.id === id)?.name || `Agent ${id}`
    const more = agents.filter((a) => !cur.members.some((m) => m.creature === a.id))
    const sub = (m) => (cur.maker.creature === m.creature ? 'Made it' : m.by ? `Brought by ${m.by.creature === null ? 'you' : m.by.creature === m.creature ? 'itself' : who(m.by)}` : '')
    // a room of Talk is one row: all who are on it with the room may do the same
    const R = cur.roomOn, inRoom = R ? cur.members.filter((m) => m.room !== undefined) : [], single = R ? cur.members.filter((m) => m.room === undefined) : cur.members
    const roomRow = () => { const lv = R.level, name = `The room ${R.name}`; return html`<li key="room"><div class="wbpr"><span class="wbrm" aria-hidden="true">${pic(ROOM, 20)}</span><span class="wbpn"><b>${R.name}</b><small>A room in Talk: ${inRoom.length ? inRoom.map((m) => nameOfAgent(m.creature)).join(', ') : 'nobody in it yet'}</small></span>
<button type="button" class="wblv" aria-expanded=${String(open === 'room')} aria-label=${`${name} may ${LEVELS[lv][0].toLowerCase()}. Change it.`} onclick=${() => { open = open === 'room' ? null : 'room'; draw() }}>${LEVELS[lv][0]}${pic(DOWN)}</button></div>
${open === 'room' ? html`<div class="wbmn" role="group" aria-label=${`What ${name} may do`}>${LEVELS.map(([n, about], i) => html`<button type="button" class=${`wbop${i === lv ? ' on' : ''}`} key=${n} aria-pressed=${String(i === lv)} ?disabled=${busy} onclick=${() => (i === lv ? (open = null, draw()) : send({ roomLevel: i }, `Everyone in ${R.name} may ${n.toLowerCase()} now.`))}><span><b>${n}</b><small>${about}</small></span>${i === lv ? pic(TICK, 18) : ''}</button>`)}
<button type="button" class="wbop off" ?disabled=${busy} onclick=${() => send({ room: null }, `${R.name} is not on it any more.`)}><span><b>Take the room off this whiteboard</b></span></button></div>` : ''}</li>` }
    return html`<h2 class="dlh">Who is on this whiteboard</h2><p class="dlt">${cur.title}, made by ${cur.maker.creature === null ? 'you' : who(cur.maker)}, you see and change every whiteboard.</p>
<p class="lab wbdl" id="wbbr">Bring someone</p>${more.length ? html`<div class="wbbr" role="group" aria-labelledby="wbbr">${more.map((a) => html`<button type="button" class="wbadd" key=${a.id} ?disabled=${busy} aria-label=${`Bring ${a.name ?? `Agent ${a.id}`}`} onclick=${() => send({ add: [a.id], level: 1 }, `${a.name ?? `Agent ${a.id}`} is on it and may comment.`)}>${creature(byId(a.id) ?? { id: a.id }, 28)}<span>${a.name ?? `Agent ${a.id}`}</span>${pic(PLUS)}</button>`)}</div><p class="sm">Someone new may comment at first. Change it below.</p>` : html`<p class="sm">${agents.length ? 'Everyone who could be on it is.' : 'Nobody lives here yet who could be on it.'}</p>`}
<ul class="wbpl" aria-label="On this whiteboard">${R ? roomRow() : ''}${single.map((m) => { const lv = m.level ?? 2, name = nameOfAgent(m.creature); return html`<li key=${m.creature}><div class="wbpr">${creature(byId(m.creature) ?? { id: m.creature }, 36)}<span class="wbpn"><b>${name}</b><small>${sub(m)}</small>${m.never ? html`<small class="wbcap">${pic(LOCK, 14)}Access closes whiteboards to it</small>` : m.asks ? html`<small class="wbcap">${pic(LOCK, 14)}Asks you before it changes anything</small>` : ''}</span>
<button type="button" class="wblv" aria-expanded=${String(open === m.creature)} aria-label=${`${name} may ${LEVELS[lv][0].toLowerCase()}. Change it.`} onclick=${() => { open = open === m.creature ? null : m.creature; draw() }}>${LEVELS[lv][0]}${pic(DOWN)}</button></div>
${open === m.creature ? html`<div class="wbmn" role="group" aria-label=${`What ${name} may do`}>${LEVELS.map(([n, about], i) => html`<button type="button" class=${`wbop${i === lv ? ' on' : ''}`} key=${n} aria-pressed=${String(i === lv)} ?disabled=${busy} onclick=${() => (i === lv ? (open = null, draw()) : send({ levels: { [m.creature]: i } }, `${name} may ${n.toLowerCase()} now.`))}><span><b>${n}</b><small>${about}</small></span>${i === lv ? pic(TICK, 18) : ''}</button>`)}
<button type="button" class="wbop off" ?disabled=${busy} onclick=${() => send({ remove: [m.creature] }, `${name} is not on it any more.`)}><span><b>Take off this whiteboard</b></span></button></div>` : ''}</li>` })}${cur.members.length ? '' : html`<li class="sm">Only you so far.</li>`}</ul>
<div class="dlb wbpf"><p class="sm">Nobody can give more than they have. <a href=${cx.href('access')} onclick=${() => close(null)}>Access</a> sets the most each agent may do anywhere.</p><button type="button" class="btn pri" data-safe onclick=${() => close(null)}>Done</button></div>` } })
  if (changed) await done()
}

/** How it was earlier: choose a time to look at. */
export async function earlier(cx, S, shown, done) {
  let states = []
  try { states = (await get(`/whiteboards/${S.id}/states`)).states } catch (err) { return fail(err) }
  const id = await dialog({ label: 'As it was', view: (close) => html`<h2 class="dlh">As it was</h2><p class="dlt">${states.length ? 'How this whiteboard looked before it changed. Look at one, and put it back if you like it better.' : 'Nothing is kept yet. From the first change on, how it was is kept here, about every ten minutes while somebody works.'}</p>
<ul class="wbwho">${states.map((s) => html`<li key=${s.id}><button type="button" class="wbrow" onclick=${() => close(s.id)}><span>${when(s.at)}</span><small>${s.things} thing${s.things === 1 ? '' : 's'}</small></button></li>`)}</ul><div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Close</button></div>` })
  if (id === null) return
  try { const r = await get(`/whiteboards/${S.id}/states/${id}`); S.was = { id, at: r.at, items: r.items }; S.sel = null; S.talk = null; shown() } catch (err) { fail(err); void done() }
}

/** Shows a whiteboard, or one thing on it, in a room of Talk. Those in the room who are not on it are put on it. */
export async function share(cx, b, item) {
  let rooms = []
  try { rooms = (await get('/chat')).rooms.filter((r) => !r.closed && !r.among && (r.kind === 'room' || byId(r.creature)?.alive)) } catch (err) { return fail(err) }
  const name = (r) => r.name || (r.members ?? []).map((m) => nameOf(byId(m.creature)) || m.name || `Agent ${m.creature}`).join(', ') || nameOf(byId(r.creature)) || 'A room'
  // the room that is on it first, then where something was said last
  rooms.sort((x, y) => (y.id === b.room) - (x.id === b.room) || (y.last?.at ?? 0) - (x.last?.at ?? 0))
  let room = rooms[0]?.id ?? null, text = '', busy = false, whole = !item
  const label = item ? (item.data.title || item.data.text || item.data.caption || 'a thing').slice(0, 60).replace(/[\]\n]/g, ' ') : ''
  await dialog({ label: 'Share in Talk', view: (close, draw) => {
    const r = rooms.find((x) => x.id === room), missing = r && b.own === null ? r.members.filter((m) => !b.members.some((x) => x.creature === m.creature)) : []
    return html`<h2 class="dlh">Share in Talk</h2>${rooms.length ? html`<span class="lab wbdl" aria-hidden="true">Where</span>${pick({ id: 'wbsr', value: room, label: 'Where', options: rooms.map((x) => ({ value: x.id, label: name(x) })), onchange: (v) => { room = Number(v); draw() } })}
${item ? html`<fieldset class="wbfs"><legend class="lab">What</legend><label><input type="radio" name="wbwhat" ?checked=${whole} onchange=${() => { whole = true; draw() }}>The whole whiteboard</label><label><input type="radio" name="wbwhat" ?checked=${!whole} onchange=${() => { whole = false; draw() }}>Only “${label}”</label></fieldset>` : ''}
<label class="lab wbdl" for="wbsx">Your words with it</label><input id="wbsx" class="fd wbdf" maxlength="500" value=${text} oninput=${(_e, t) => { text = t.value }}>
${b.own !== null ? html`<p class="sm">This one is ${nameOf(byId(b.own)) || 'an agent'}’s own: others in the room see the card, but cannot open it.</p>` : missing.length ? html`<p class="sm">${missing.map((m) => nameOf(byId(m.creature)) || `Agent ${m.creature}`).join(', ')} ${missing.length === 1 ? 'is' : 'are'} put on the whiteboard too, to look. The room stands as one row under who is on it, where you say what it may do.</p>` : ''}` : html`<p class="dlt">There is no room in Talk yet to share it in.</p>`}
<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Not now</button><button type="button" class="btn pri" ?disabled=${busy || room === null} onclick=${async () => {
      busy = true; draw()
      try {
        // the room is on it as one row, to look; where another room is on it already, those who are missing are put on it one by one
        if (b.own === null && (b.room === null || b.room === room)) { if (b.room === null) await patch(`/whiteboards/${b.id}`, { room, level: 0 }) } else if (missing.length) await patch(`/whiteboards/${b.id}`, { add: missing.map((m) => m.creature), level: 0 })
        const card = whole ? `[whiteboard ${b.id}: ${b.title.replace(/[\]\n]/g, ' ')}]` : `[whiteboard ${b.id}/${item.id}: ${label}]`
        await post(`/chat/rooms/${room}/messages`, { text: `${text.trim() ? `${text.trim()}\n` : ''}${card}` })
        say(`Shared in ${name(r)}.`); close(true)
      } catch (err) { fail(err); busy = false; draw() }
    }}>Share</button></div>` } })
}
