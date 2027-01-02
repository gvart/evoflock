// Files: everything that was sent in any talk (#/sent), what takes the room and whose it is, and erasing what nobody needs.
// Those of one agent, the largest first, are #/sent/from/<its id>.
import { get, post } from '../lib/api.js'
import { isText, openText } from '../lib/artifact.js'
import { chat, fileUrl, loadChat, roomName, roomOf } from '../lib/chat.js'
import { colourOf, creature } from '../lib/creature.js'
import { byId, nameOf } from '../lib/house.js'
import { look, lost, seenOf, sort, srcOf } from '../lib/media.js'
import { empty, seg, whose } from '../lib/parts.js'
import { clock, date, dayKey, DAY } from '../lib/time.js'
import { ask, icon, isPhone, pick, say } from '../lib/ui.js'
import { html } from '../lib/view.js'

const KINDS = [['', 'All'], ['pictures', 'Pictures'], ['films', 'Films'], ['sounds', 'Sounds'], ['other', 'Other']]
const SIGN = { film: 'play', snd: 'mic', file: 'file', pic: 'file' }, FIRST = 60
/** From here on an agent is told of: so much of its room is used. */
const NEARLY = 0.85
export const much = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e7 ? `${Math.round(b / 1e6)} MB` : b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : b >= 1000 ? `${Math.round(b / 1000)} kB` : `${b} bytes`)
const files = (n) => `${n} file${n === 1 ? '' : 's'}`
const face = (id, w) => (id === null ? html`<i class="sf-you" aria-hidden="true" style=${`width:${w}px;height:${Math.round(w * 0.92)}px`}></i>` : creature(byId(id) ?? { id, alive: false }, w))
const called = (id, by = null) => (id === null ? 'You' : nameOf(byId(id)) || by || `Agent ${id}`)
const fail = (err) => { if (err.status !== 401) say(err.message || 'That did not work.', { bad: true }) }

const where = (f) => { const r = roomOf(f.room), name = r ? roomName(r) : ''; return !name ? 'A talk that is closed' : r.kind === 'one' && f.creature === null ? `To ${name}` : r.kind === 'one' ? 'To you' : name }
function day(at, now = Date.now()) {
  const k = dayKey(at)
  return k === dayKey(now) ? 'Today' : k === dayKey(now - DAY) ? 'Yesterday' : date(at)
}
/** What it takes in all, and whose it is. */
function room(d) {
  const of = d.room.of.filter((x) => x.size), all = of.reduce((n, x) => n + x.size, 0)
  return html`<section class="k-up" aria-label="What they take"><div class="k-in"><p class="sf-all"><b class="k-num">${much(all)}</b><span>in ${files(d.room.files)}, ${much(d.room.free)} are still free on this computer</span></p>
<div class="sf-bar" aria-hidden="true">${of.map((x) => html`<i key=${x.creature} style=${`flex-grow:${x.size};background:${x.creature === null ? 'var(--acc)' : colourOf(byId(x.creature))}`}></i>`)}</div>
<ul class="sf-who">${of.map((x) => html`<li key=${x.creature}>${face(x.creature, 18)}<b>${called(x.creature)}</b> ${much(x.size)}</li>`)}</ul></div></section>`
}
/** One whose room is nearly used up. */
const full = (cx, x) => html`<section class="k-up" key=${x.creature} aria-label=${`Room of ${called(x.creature)}`}><div class="k-in">${whose({ sign: face(x.creature, 22), name: called(x.creature), right: html`<span class="k-chip need">Needs you</span>` })}
<h3>${x.size >= x.most ? 'No room to send another file' : `Room for ${much(x.most - x.size)} more, then it can’t send any`}</h3>
<div class="sf-of"><span class="k-segs" aria-hidden="true"><i class="nd" style=${`flex-grow:${x.size}`}></i><i style=${`flex-grow:${Math.max(0, x.most - x.size)}`}></i></span><p class="k-tx">${much(x.size)} of ${much(x.most)}, in ${files(x.files)}</p></div>
<div class="k-acts"><button type="button" class="btn pri" onclick=${() => see(cx, { from: String(x.creature), largest: true, choose: true })}>See its largest</button><button type="button" class="btn" ?disabled=${!!cx.state.busy} onclick=${() => void more(cx, x)}>Give it ${much(2.5 * 1024 ** 3)} more</button></div></div></section>`

/** Another choice of files: nothing of the one before stays chosen. */
function see(cx, o) { Object.assign(cx.state, { on: new Set(), many: FIRST }, o); cx.draw(); void cx.reload() }
async function more(cx, x) {
  cx.set({ busy: true })
  try { await post('/chat/files/room', { creature: x.creature }); say(`${called(x.creature)} has more room now.`) } catch (err) { fail(err) }
  cx.set({ busy: false }); void cx.reload()
}
function open(cx, f) {
  const l = cx.data.files.filter((x) => sort(x) === 'pic' && !seenOf(x).bad), at = l.indexOf(f)
  if (at >= 0) return void look(l, at)
  if (isText(f.name)) return void openText({ name: f.name, url: fileUrl(f.id) })
  cx.go('talk', { sub: [f.room, f.word] })
}
function save(l) { for (const [i, f] of l.entries()) setTimeout(() => { const a = document.createElement('a'); a.href = fileUrl(f.id); a.download = f.name; a.click() }, i * 400) }
async function erase(cx, l) {
  const n = l.length, work = l.filter((f) => f.used.includes('work')).length, by = [...new Set(l.map((f) => f.creature).filter((c) => c !== null))]
  const yes = await ask({ title: `Erase ${files(n)}?`, red: true, yes: n === 1 ? 'Erase it' : 'Erase them', no: n === 1 ? 'Keep it' : 'Keep them',
    text: html`${n === 1 ? 'It is' : 'They are'} gone from this home for good, ${much(l.reduce((s, f) => s + f.size, 0))} in all. What was said stays.${work ? ` ${work === n ? (n === 1 ? 'It belongs' : 'All belong') : `${work} of them ${work === 1 ? 'belongs' : 'belong'}`} to a job or a project, which will only have the name.` : ''}${by.length ? ` ${by.length === 1 ? called(by[0]) : 'The agents'} may still have ${by.length === 1 ? 'its' : 'their'} own copies.` : ''}` })
  if (!yes) return
  cx.set({ busy: true })
  try { const r = await post('/chat/files/erase', { ids: l.map((f) => f.id) }); say(`${files(r.erased)} erased, ${much(r.freed)} free again.`); cx.state.on = new Set(); void loadChat() } catch (err) { fail(err) }
  cx.set({ busy: false }); void cx.reload()
}

function row(cx, f) {
  const S = cx.state, on = S.on.has(f.id), put = () => { if (on) S.on.delete(f.id); else S.on.add(f.id); cx.draw() }, pic = sort(f) === 'pic' && !seenOf(f).bad, board = f.used.includes('whiteboard'), time = S.largest ? day(f.at) : clock(f.at)
  return html`<li key=${f.id} class=${`sf-ln${S.choose ? ' ch' : ''}${on ? ' on' : ''}`}>${S.choose ? html`<input type="checkbox" aria-label=${`Choose ${f.name}`} ?checked=${on} ?disabled=${board} data-tip=${board ? 'It stands on a whiteboard' : null} onchange=${put}>` : ''}
<button type="button" class="sf-op" onclick=${() => (S.choose && !board ? put() : open(cx, f))}><span class="sf-pic" aria-hidden="true">${pic ? html`<img src=${srcOf(f)} alt="" loading="lazy" onerror=${() => void lost(f).then(() => cx.draw())}>` : icon(SIGN[sort(f)], 20)}</span><b class="el">${f.name}</b></button>
<a class="sf-wh el" href=${cx.href('talk', { sub: [f.room, f.word] })} aria-label=${`${where(f)}: the message with ${f.name}`}>${where(f)}${board ? ', on a whiteboard' : f.used.length ? ', part of a job or project' : ''}</a>
<span class="sf-by">${face(f.creature, 18)}<span>${called(f.creature, f.by)}</span></span><span class="sf-n">${much(f.size)}</span><span class="sf-t">${time}</span></li>`
}
function rows(cx, l) {
  if (cx.state.largest) return html`<ul class="sf-l" aria-label="Files">${l.map((f) => row(cx, f))}</ul>`
  const days = []
  for (const f of l) { const d = day(f.at); if (days.at(-1)?.d !== d) days.push({ d, l: [] }); days.at(-1).l.push(f) }
  return days.map((x) => html`<section key=${x.d}><h2 class="sf-d">${x.d}</h2><ul class="sf-l" aria-label=${`Files, ${x.d}`}>${x.l.map((f) => row(cx, f))}</ul></section>`)
}

let timer = 0
export default {
  css: true,
  every: 30_000,
  async load(cx) {
    const S = cx.state
    const at = cx.sub.join('/')
    if (S.at !== at) Object.assign(S, { at, q: '', kind: '', from: '', largest: false, choose: false, on: new Set(), many: FIRST }, cx.sub[0] === 'from' && cx.sub[1] ? { from: cx.sub[1], largest: true, choose: true } : {})
    if (!chat.loaded) await loadChat()
    return get(`/chat/files?limit=${S.many}${S.largest ? '&order=largest' : ''}${S.kind ? `&kind=${S.kind}` : ''}${S.from ? `&from=${encodeURIComponent(S.from)}` : ''}${S.q.trim() ? `&q=${encodeURIComponent(S.q.trim())}` : ''}`, cx.signal)
  },
  leave() { clearTimeout(timer) },
  view(cx) {
    const S = cx.state, d = cx.data, l = d.files, tight = d.room.of.filter((x) => x.most && x.size / x.most >= NEARLY), none = !S.q.trim() && !S.kind && !S.from, got = l.filter((f) => S.on.has(f.id))
    if (none && !l.length) return html`<div class="mainx sf-pg"><h1 class="vh">Files</h1>${empty('No files yet', 'Pictures, films and papers that you and your agents send each other will stand here, to find again and to erase.')}</div>`
    return html`<div class="mainx sf-pg"><h1 class="vh">Files</h1>
<div class="sf-top">${room(d)}${tight.map((x) => full(cx, x))}</div>
<div class="sf-f">${seg(KINDS.map(([k, name]) => ({ name, on: S.kind === k, onclick: () => see(cx, { kind: k }) })), 'Kind of files')}<label class="sf-q">${icon('find', 18)}<span class="vh">Find a file by its name</span><input type="search" placeholder="Find by name" autocomplete="off" value=${S.q} oninput=${(_e, i) => { S.q = i.value; clearTimeout(timer); timer = setTimeout(() => see(cx, {}), 200) }}></label>
${pick({ value: S.from, label: 'From', options: [{ value: '', label: 'From everybody' }, ...d.room.of.map((x) => ({ value: x.creature === null ? 'you' : String(x.creature), label: `From ${x.creature === null ? 'you' : called(x.creature)}` }))], onchange: (v) => see(cx, { from: v }) })}
${pick({ value: S.largest ? 'l' : 'n', label: 'Order', options: [{ value: 'n', label: 'Newest first' }, { value: 'l', label: 'Largest first' }], onchange: (v) => see(cx, { largest: v === 'l' }) })}
<button type="button" class="btn" aria-pressed=${String(S.choose)} onclick=${() => { S.choose = !S.choose; S.on = new Set(); cx.draw() }}>${S.choose ? 'Done' : 'Choose'}</button></div>
${l.length ? rows(cx, l) : html`<p class="sf-no">No file ${S.q.trim() ? `is called “${S.q.trim()}”` : 'of this kind'}${S.from ? ' from there' : ''}.</p>`}
${d.more ? html`<button type="button" class="btn sf-m" onclick=${() => { S.many += FIRST * 2; void cx.reload() }}>More files</button>` : ''}
${S.choose ? html`<div class="sf-do" role="group" aria-label="What was chosen"><span role="status">${got.length ? html`<b>${got.length} chosen</b> ${much(got.reduce((n, f) => n + f.size, 0))}` : 'Choose what to erase or save'}</span>${got.length ? html`${isPhone() ? '' : html`<button type="button" class="btn" onclick=${() => save(got)}>Save</button>`}<button type="button" class="btn red" ?disabled=${!!S.busy} onclick=${() => void erase(cx, got)}>Erase</button>` : ''}</div>` : ''}</div>`
  },
}
