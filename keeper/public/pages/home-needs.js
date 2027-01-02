// What needs you, one thing after the other, and how each is answered where it stands. Home, Agents, Talk and any other
// page with a yes or no use this, so a question looks and works the same everywhere:
//
//   import { answerButtons, itemsOf } from './home-needs.js'
//   itemsOf(row)                      the things of one row of house.needs.creatures, or of one of house.needs.others
//   answerButtons(cx, item, o)        its buttons; o.done(words) is told what was said, once it went through
//   waitItem(wait, { id, name })      the same for a single wait, wherever it comes from
//
// With the press it leaves house.needs, so every number falls at once, and it comes back with a message when the server
// refuses. What can't be undone (waitsForIt) stays with "Working on it" until the server has done it.
import { Failed, get, of, patch, post } from '../lib/api.js'
import { creature } from '../lib/creature.js'
import { byId, clock, keyOfReason, keyOfWait, leave, nameOf, refresh, takeNeeds } from '../lib/house.js'
import { chat, loadWords, roomWith } from '../lib/chat.js'
import { usd } from '../lib/jar.js'
import { fileLink } from '../lib/media.js'
import { startNew } from '../lib/team-card.js'
import { long } from '../lib/time.js'
import { rich } from '../lib/rich.js'
import { dialog, did, icon, say } from '../lib/ui.js'
import { html } from '../lib/view.js'

/** In the order of urgency, as the server has them. */
const KINDS = [['failed', 'Failed', 'Failed', 'danger'], ['odd', 'Looks odd', 'Odd', 'warn'], ['asks', 'Your answer', 'Asks you', 'warn'], ['spends', 'Spends a lot', 'Spends', 'warn'], ['wrote', 'Wrote to you', 'Wrote', 'acc']]
const word = Object.fromEntries(KINDS.map(([k, , short, tone]) => [k, { short, tone }]))

const item = (kind, who, more) => ({ kind, short: word[kind].short, tone: word[kind].tone, id: who.id ?? null, name: who.name ?? (who.id != null ? nameOf(byId(who.id) ?? { id: who.id }) : 'Someone who is gone'), wait: null, reason: null, why: null, ...more })
/** Whose it is; a project whose team is gone, or a step of yours in it, goes by the name of the project. */
/** The question of a step alone: what it is about, and for which project, stands beside it (`aboutOf`). */
export function askedFor(w) {
  const head = w.project?.step ? `It asks about “${w.project.step.title}” for “${w.project.name}”: ` : null
  return head && w.text.startsWith(head) ? w.text.slice(head.length) : w.text
}
export const waitItem = (w, who) => item('asks', who.id == null && (w.project || w.whiteboard) ? { ...who, name: w.project?.name ?? w.whiteboard.title } : who, { key: keyOfWait(w), wait: w, text: askedFor(w), why: w.why ?? null, at: w.at })
/** A row of `creatures` has reasons; one of `others` is itself something that waits, of somebody who has no row. */
export function itemsOf(row) {
  if (!row.reasons) return [waitItem(row, row.creature ?? {})]
  return row.reasons.flatMap((r) => (r.kind === 'asks' ? (r.waits ?? []).map((w) => waitItem(w, row)) : [item(r.kind, row, { key: keyOfReason(r, row.id), reason: r, spent: row.spent, text: r.kind === 'wrote' ? `“${r.text}”` : r.text, at: r.at })]))
}
/** Each creature, or what waits without one, as {key, id, name, spent, items, seenAt}. */
export const rowsOf = (needs) => [...(needs?.creatures ?? []).map((r) => ({ key: `c${r.id}`, id: r.id, name: r.name ?? nameOf(byId(r.id) ?? { id: r.id }), spent: r.spent, items: itemsOf(r), seenAt: r.seenAt ?? null })), ...(needs?.others ?? []).map((w) => { const [i] = itemsOf(w); return { key: `o${w.id}`, id: i.id, name: i.name, spent: null, items: [i], seenAt: null } })]

const ASKED = { calls: 'questions about connections', asks: 'questions of helpers', training: 'results of training', projects: 'projects', jobs: 'jobs', whiteboards: 'whiteboards', talk: 'questions in Talk', files: 'room for files', starts: 'automatic jobs' }
/** Of whom or what nobody knows now, as one sentence; '' when everything was looked at. */
export function unseenLine(needs) {
  const l = needs?.unseen ?? []
  if (!l.length) return ''
  const names = [...new Set(l.map((u) => (u.what ? ASKED[u.what] : u.why === 'old' ? `${u.name ?? 'a computer'} (it needs an update)` : u.name ?? (u.id !== undefined ? nameOf(byId(u.id) ?? { id: u.id }) : 'a computer'))))]
  return `Can’t be asked just now: ${names.length > 4 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ').replace(/, ([^,]*)$/, ' and $1')}.`
}
/** "3 need you", the one sentence that says it everywhere. Not "nobody" while something could not be looked at. */
export const needsHead = (needs) => (!needs ? 'Everyone' : needs.count === 1 ? 'One needs you' : needs.count ? `${needs.count} need you` : needs.unseen.length ? 'Nobody asked for you' : 'Nobody needs you')

// ---- answering
const busy = new Set()
/** A yes to a call or a role is done at once in the world, and what was practised or grown is kept or lost for good: these
 *  don't leave the list before that is so. */
const waitsForIt = (it, body) => ['training', 'body'].includes(it.wait?.from) || (body.yes === true && ['call', 'role'].includes(it.wait?.from))
/** Does something about one thing of the list. o.stay: it stays until that is done. o.left(): told when it left with the
 *  press; o.back(): it is there again, as it was refused. Resolves with what run() gave, or null. */
export async function settle(cx, it, run, o = {}) {
  if (busy.has(it.key)) return null
  busy.add(it.key)
  let gone = null
  if (!o.stay) { gone = leave(it.key); o.left?.() }
  cx.draw()
  let r = null
  try {
    const sent = clock()
    r = await run() ?? null
    if (r?.needs) takeNeeds(r.needs, sent)
  } catch (err) {
    // answered elsewhere, or it changed since: the list as it is now comes with it
    if (err instanceof Failed && err.body?.needs) takeNeeds(err.body.needs, clock())
    if (err.status !== 401) say(gone ? `${it.name}: ${err.message}` : err.message, { bad: true })
  }
  busy.delete(it.key)
  if (r) {
    (gone ?? leave(it.key)).done()
    // what you answered stands in the conversation now
    const room = roomWith(it.id)
    if (room && chat.words.has(room.id)) void loadWords(room.id).catch(() => {})
  }
  else if (gone) { gone.back(); o.back?.() }
  void refresh()
  cx.draw()
  return r
}
/** Whether an answer to it is on its way. */
export const answering = (it) => busy.has(it.key)
/** Sends an answer. Resolves true when it was taken. */
export async function answer(cx, it, body, words, o = {}) {
  const r = await settle(cx, it, async () => { await o.first?.(); await startNew(it.wait?.with, body.text); return post(`/needs/${it.wait?.id ?? it.reason.id}`, body) }, { ...o, stay: waitsForIt(it, body) })
  if (r) { const told = r.draft === null ? `${it.wait.temp.name} stays, but no draft could be made of it yet. Try it again from its page.` : words; if (o.done) o.done(told, it); else say(told) }
  // it is a draft now, and whoever looks after the home trains it: that begins on its page
  if (r?.draft) location.hash = cx.href('draft', { sub: [r.draft, 'training'] })
  return !!r
}
/** Calls what looks odd fine, all of it that stood on the card, as on its page of what it did. The time is rounded up: a changed file has parts of a millisecond, and a home at 0.20.0 or before takes only whole ones. */
export async function itWasFine(cx, it, o = {}) {
  const c = of(it.id), { kind, subject } = it.reason.act
  const r = await settle(cx, it, () => c.post('/saidvsdid/fine', it.reason.did ? { upTo: Math.ceil(it.at) } : { kind, subject }), o)
  if (r) say(`You won’t be told of ${it.reason.acts === 1 ? 'it' : 'them'} again.`, { undo: async () => { for (const id of r.ids ?? [r.id]) await c.del(`/saidvsdid/fine/${id}`); void refresh() } })
}
/** Does the same with some of them. Says who could not, and gives Undo where there is one. */
export async function many(steps, words) {
  const who = (id) => nameOf(byId(id) ?? { id })
  let r
  try { r = await post('/many', { steps }) } catch (err) { if (!err.body?.results) { if (err.status !== 401) say(err.message, { bad: true }); return null } r = err.body }
  void refresh()
  const good = r.results.filter((x) => x.ok), bad = r.results.filter((x) => !x.ok)
  const line = [good.length ? `${words}: ${good.length === 1 ? who(good[0].creature) : `${good.length} of them`}.` : '', ...bad.slice(0, 3).map((x) => `${who(x.creature)}: ${x.error}.`), bad.length > 3 ? `And ${bad.length - 3} more could not.` : ''].filter(Boolean).join(' ')
  say(line, { bad: !good.length, ...(r.undo?.length ? { undo: async () => { await post('/many', { steps: r.undo }); void refresh() } } : {}) })
  return { good: good.map((x) => String(x.creature)), line }
}

// ---- all of it, before a yes
const TASK = (t) => html`<li><b>${t.right ? 'Right' : t.right === false ? 'Wrong' : 'Not marked'}</b><span>${t.ask}</span>${t.said ? html`<span class="sf">“${t.said}”</span>` : ''}${t.why ? html`<span class="sm">${t.why}</span>` : ''}</li>`
const files = (l) => (l?.length ? html`<p class="tg">${l.map((f) => fileLink(f, html`${icon('file', 18)}${f.name}`, { among: l, cls: 'tx' }))}</p>` : '')
/** What it would send, as it is: the films and pictures of a call that waits. */
const seenFiles = (id, l) => (l?.length ? html`<div class="nwm">${l.map((f) => { const src = `/api/asks/${encodeURIComponent(id)}/file/${f.n}`; return f.type.startsWith('video/') ? html`<video key=${f.n} src=${src} controls preload="metadata" playsinline aria-label=${f.name}></video>` : f.type.startsWith('audio/') ? html`<audio key=${f.n} src=${src} controls preload="metadata" aria-label=${f.name}></audio>` : html`<img key=${f.n} src=${src} alt=${f.name}>` })}</div>` : '')
export async function wholeOf(it) {
  const w = it.wait
  if (w.call) {
    const c = w.call
    const cutOff = c.more ? html`<p class="ntc warn">${icon('warn', 18)}<span>This is only the beginning of what it sends. <a href=${`/api/asks/${encodeURIComponent(w.id)}/body`} download>Save all of it</a></span></p>` : ''
    // a mail, an event or a tool reads as what it is, not as the call that makes it
    if (c.shown) {
      const long = (v) => v.length > 200 || v.includes('\n')
      // what the service itself asks comes first, in its own form
      const lines = c.shown.lines.filter((l) => !l.rich)
      return html`${c.shown.lines.filter((l) => l.rich).map((l) => html`<h3 class="lab nwh">${l.name}</h3><div class="nwq">${rich(l.value)}</div>`)}${seenFiles(w.id, c.shown.files)}<dl class="nwd"><div><dt>Through</dt><dd>${c.connection.name}<span class="sm"> ${c.to}</span></dd></div><div><dt>Does</dt><dd>${c.shown.tool}</dd></div>${lines.filter((l) => !long(l.value)).map((l) => html`<div><dt>${l.name}</dt><dd>${l.value}</dd></div>`)}</dl>${lines.filter((l) => long(l.value)).map((l) => html`<h3 class="lab nwh">${l.name}</h3><pre class="nwp" tabindex="0">${l.value}</pre>`)}${cutOff}`
    }
    return html`<dl class="nwd"><div><dt>Through</dt><dd>${c.connection.name}</dd></div><div><dt>To</dt><dd class="mn">${c.method} ${c.to}${c.path}</dd></div>${Object.entries(c.headers ?? {}).map(([k, v]) => html`<div><dt>${k}</dt><dd class="mn">${v}</dd></div>`)}</dl>${c.text ? html`<pre class="mn nwp" tabindex="0">${c.text}</pre>` : c.size ? html`<p class="sm">${c.size} bytes that are not text.</p>` : ''}${cutOff}`
  }
  if (w.from === 'project') {
    const { project: p } = await get(w.see.replace(/^\/api/, ''))
    const s = w.project.step && p.steps.find((x) => x.id === w.project.step.id)
    if (w.what === 'result') return html`${s?.result ? html`<div class="nwq">${rich(s.result)}</div>` : html`<p class="dlt">It gave no words with it.</p>`}${files(s?.files)}`
    const plan = html`${p.gives ? html`<p class="dlt">You get: ${p.gives}</p>` : ''}<ol class="nwl">${p.steps.filter((x) => x.state !== 'dropped').map((x) => html`<li><b>${x.title}</b><span class="sm">${p.endless && x.hope ? `${x.hope}, ` : ''}${x.who?.name ?? 'You'}${x.minutes ? `, about ${long(x.minutes * 60_000)}` : ''}${x.after.length ? `, after step ${x.after.join(' and ')}` : ''}</span></li>`)}</ol>${p.most ? html`<p class="dlt">It may use up to ${usd(p.most)}${p.endless ? ' a week' : ''}.</p>` : html`<p class="dlt">It has no limit of its own for money.</p>`}`
    // the plan is what a yes is about; beside a question it is only there to look up
    return w.what === 'plan' ? plan : html`<details class="nwt"><summary>The whole plan</summary>${plan}</details>`
  }
  if (w.from === 'training') {
    const { run: r } = await get(w.see.replace(/^\/api/, '')), habits = r.lessons.filter((l) => !l.off), last = [...r.rounds, ...r.tries].at(-1)
    return html`${r.result ? html`<p class="dlt"><b>${r.result.right} of ${r.result.of}</b> small tasks right with these habits, ${r.result.before} before.</p>` : html`<p class="dlt">Nobody has tried it with only these habits.</p>`}<h3 class="lab nwh">${habits.length === 1 ? 'The habit it learned' : 'The habits it learned'}</h3><ul class="nwl">${habits.map((l) => html`<li>${l.text}</li>`)}</ul>${last ? html`<details class="nwt"><summary>The last ${last.of} tasks and its answers</summary><ul class="nwl">${last.tasks.map(TASK)}</ul></details>` : ''}`
  }
  if (w.from === 'body') {
    const { evolution: e } = await get(w.see.replace(/^\/api/, '')), c = byId(it.id)
    if (!e?.last || !c) return html`<p class="dlt">What it would look like can’t be shown now.</p>`
    return html`<div class="nwb"><figure>${creature(c, 110, { body: e.last.before, awake: true })}<figcaption>Now</figcaption></figure><figure>${creature(c, 110, { body: e.last.body, awake: true })}<figcaption>After a yes</figcaption></figure></div>`
  }
  return null
}
/** Whether there is more to it than its sentence. */
export const wants = (it) => !!it.wait?.call || !!it.wait?.see && ['project', 'training', 'body'].includes(it.wait?.from)
/** What says yes to it: one button, or one for each thing that the service itself lets you choose. */
export const yesesOf = (w, word = 'Yes') => (w.call?.choices ? w.call.choices.map((c) => [c.label, { yes: true, choice: c.value }]) : [[word, { yes: true }]])
export const noOf = (w, word = 'No') => w.call?.no ?? word
const NOES = { training: 'Throw it away', body: 'Not this one' }, YESES = { training: 'Keep them', body: 'Yes, let it' }
/** Shows all of a question and takes the answer. */
async function look(cx, it, o) {
  const w = it.wait
  let whole = null
  if (wants(it)) { try { whole = await wholeOf(it) } catch (err) { if (err.status !== 401) say(err.message, { bad: true }); return } }
  let why = '', bare = false
  const got = await dialog({ label: w.text, wide: w.from === 'training' || !!w.call, view: (close, again) => {
    const refuse = () => { if (w.needsWhy && !why.trim()) { bare = true; again(); document.getElementById('nwy')?.focus(); return } close({ yes: false }) }
    return html`<h2 class="dlh">${it.name}</h2><p class="dlt">${w.text}</p>${it.why ? html`<p class="sf nwq">“${it.why}”</p>` : ''}${whole ?? ''}
${w.from === 'training' || w.from === 'body' ? '' : html`<label class="nwf"><span>${w.needsWhy ? 'If not, what should change?' : 'A word with it, if you like'}</span><textarea id="nwy" class="fd" rows="2" maxlength="500" aria-describedby="nwe" oninput=${(e, t) => { why = t.value; if (bare && why.trim()) { bare = false; again() } }}></textarea></label><p id="nwe" class="nwe" role="alert">${bare ? 'Say what should change, so that it can do better.' : ''}</p>`}
<div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(null)}>Later</button><button type="button" class="btn" onclick=${refuse}>${noOf(w, NOES[w.from])}</button>${w.onlyNo ? '' : yesesOf(w, YESES[w.from]).map(([text, body], i) => html`<button type="button" class=${i ? 'btn' : 'btn pri'} onclick=${() => close(body)}>${text}</button>`)}</div>${w.onlyNo ? html`<p class="sm nwo">It is kept as it is, so nothing can be added.</p>` : ''}`
  } })
  if (!got) return
  const reason = why.trim(), plain = w.from === 'training' || w.from === 'body'
  await answer(cx, it, { ...got, ...(reason && !plain ? { why: reason } : {}) }, got.yes ? `You said yes to ${it.name}.` : `You said no to ${it.name}.`, o)
}
async function words(cx, it, o) {
  const w = it.wait, done = w.answer === 'done'
  let text = ''
  const got = await dialog({ label: w.text, view: (close, again) => html`<form onsubmit=${(e) => { e.preventDefault(); if (done || text.trim()) close(text.trim()) }}><h2 class="dlh">${it.name}</h2><p class="dlt">${w.text}</p>${w.options.length ? html`<div class="tg nws">${w.options.map((x) => html`<button type="button" class="btn" onclick=${() => close(x)}>${x}</button>`)}</div>` : ''}<label class="nwf"><span>${done ? 'What came of it, if there is something to say' : w.options.length ? 'Or in your own words' : 'Your answer'}</span><textarea class="fd" rows="3" maxlength="1000" oninput=${(e, t) => { text = t.value; again() }}></textarea></label><div class="dlb"><button type="button" class="btn" onclick=${() => close(null)}>Later</button><button type="submit" class="btn pri" ?disabled=${!done && !text.trim()}>${done ? 'It’s done' : 'Send the answer'}</button></div></form>` })
  if (got === null) return
  await answer(cx, it, done ? { done: true, ...(got ? { text: got } : {}) } : { text: got }, done ? 'Marked as done.' : `${it.name} has your answer.`, o)
}

/** Where it is seen to when it can't be answered in place. */
export const whereOf = (cx, w) => (w.start ? cx.href('starts', { sub: w.start.id }) : w.from === 'files' ? cx.href('sent', { sub: ['from', /^f(\d+)/.exec(w.id.split(':').at(-1))?.[1]] }) : w.whiteboard ? cx.href('whiteboards', { sub: [w.whiteboard.id, ...(w.whiteboard.item === null ? [] : ['t', w.whiteboard.item])] }) : w.job ? cx.href('jobs', { sub: w.job.id }) : w.project ? cx.href('projects', { sub: w.project.id }) : cx.href('roles', { sub: 'log' }))
const b = (it, text, fn, cls = '', off = false) => html`<button type="button" class=${`btn${cls}`} ?disabled=${off || busy.has(it.key)} aria-label=${`${text}, ${it.name}`} onclick=${fn}>${text}</button>`
const a = (it, text, to) => html`<a class="btn" href=${to} aria-label=${`${text}, ${it.name}`}>${text}</a>`
/** Does something with the one it is about, such as a pause. */
export async function act(cx, it, body, text, o = {}) {
  const d = await settle(cx, it, async () => { const x = await many([{ creature: it.id, ...body }], text); return x?.good.length ? x : null }, o)
  if (d) o.done?.(`${text}: ${it.name}.`, it)
}
/** The buttons of one thing. o.done(words, item): told instead of the short message at the bottom. o.pri: the first one stands out. */
/** It asked to bring somebody onto a whiteboard: you bring that one yourself, only to look, and say no to this one question. */
export async function bringToLook(cx, it, o) {
  const g = it.wait.bring
  return answer(cx, it, { yes: false, part: true, why: `Your person put ${g.name ?? 'it'} on the whiteboard themselves, only to look.` }, `${g.name ?? 'It'} is on the whiteboard now, only to look.`, { ...o, first: () => patch(`/whiteboards/${g.board}`, { add: [g.who], level: 0 }) })
}
export function answerButtons(cx, it, o = {}) {
  const w = it.wait, r = it.reason, first = o.pri ? ' pri' : ''
  const step = (body, text) => act(cx, it, body, text, o)
  if (w) {
    // what is ready is looked at on the whiteboard, and answered there or in Talk
    if (w.from === 'whiteboard' && w.answer === 'yes') return html`${b(it, 'Looks good', () => answer(cx, it, { yes: true }, `You told ${it.name} that it looks good.`, o), first)}${a(it, 'Open the whiteboard', whereOf(cx, w))}`
    if (w.answer === 'words') return b(it, 'Answer', () => words(cx, it, o), first)
    if (w.answer === 'done') return b(it, 'It’s done', () => words(cx, it, o), first)
    if (w.answer === 'look') return a(it, 'Look', whereOf(cx, w))
    // whatever has more to it than its sentence is shown whole before a yes
    if (wants(it)) return b(it, 'Look and answer', () => look(cx, it, o), first)
    // it asks to bring somebody onto a whiteboard: you can bring that one yourself, only to look
    const look1 = w.bring ? b(it, 'Only to look', () => bringToLook(cx, it, o)) : ''
    return html`${w.onlyNo ? '' : b(it, 'Yes', () => answer(cx, it, { yes: true }, `You said yes to ${it.name}.`, o), first)}${look1}${b(it, 'No', () => (w.needsWhy ? look(cx, it, o) : answer(cx, it, { yes: false }, `You said no to ${it.name}.`, o)))}`
  }
  if (r.kind === 'failed') return r.what === 'login' ? a(it, 'Sign in again', cx.href('models')) : r.what === 'birth' ? a(it, 'Look', cx.href('home', { c: it.id })) : b(it, 'Try again', () => step({ do: 'wake-now' }, 'Trying again'), first)
  if (r.kind === 'odd') return a(it, 'Look', cx.href('said', { c: it.id }))
  if (r.kind === 'spends') return b(it, 'Pause', () => step({ do: 'pause' }, 'Paused'), first)
  // it waits here until it is answered; reading it is not enough
  return html`${b(it, 'Answer', () => cx.talkTo({ creature: it.id }), first)}${r.id ? b(it, 'Put aside', () => answer(cx, it, { aside: true }, `You put aside what ${it.name} wrote.`, o)) : ''}`
}
