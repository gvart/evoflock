// One thing that needs you, as a card with all there is to it, the buttons that settle it, and a field for your own words.
// It stands in the box of a conversation, large and small (lib/waiting.js), and on the page of a house without Talk:
//
//   import { needCard } from '../lib/need-card.js'
//   needCard(cx, it, { link })     `it`: one item of itemsOf() in pages/home-needs.js; link: a way to its conversation
//
// In the list (lib/need-list.js) one card is open at a time: fold() closes it, done(words) is told what was said instead of
// the short message at the bottom, and back() that it is there again, as the server refused.
//
// In a conversation (lib/waiting.js) `boxed` says that the box under it takes the words, and `steps` are the buttons to the others.
//
// Of `cx` it uses draw(), href() and talkTo(). With the press it leaves house.needs, and comes back when the server refuses.
import { post } from './api.js'
import { bringFile, roomWith, send as write } from './chat.js'
import { askTraining, byId, clock, house, refresh, takeNeeds } from './house.js'
import { colourOf, creature, GONE } from './creature.js'
import { media } from './media.js'
import { menuFor, openCx } from './menu.js'
import { bare, question, rich } from './rich.js'
import { fork, pill } from './strands.js'
import { ago, date, when } from './time.js'
import { did, icon, say } from './ui.js'
import { html } from './view.js'
import { voicePick } from './voice-pick.js'
import { offLine, programs } from './works.js'
import { act, answer, answering, bringToLook, itWasFine, noOf, settle, wants, whereOf, wholeOf, yesesOf } from '../pages/home-needs.js'
import { changeLimits, limitLines } from '../pages/training-limits.js'

/** Under which of the kinds it stands, and the word for it. */
export function wordOf(it) {
  const w = it.wait, says = (part, words, tone) => ({ part, says: words, tone })
  if (!w) return it.kind === 'wrote' ? says('question', 'Wrote', 'acc') : says('wrong', it.kind === 'failed' ? 'Failed' : it.kind === 'odd' ? 'Looks odd' : 'Spends a lot', it.tone)
  if (w.from === 'temp') return says('yes', w.what === 'erase' ? 'Asks' : 'Suggests', w.what === 'erase' ? 'warn' : 'acc')
  if (w.from === 'files') return says('wrong', 'Little room', 'warn')
  if (w.start) return says('wrong', 'Starts nothing', 'warn')
  if (w.answer === 'look') return says('wrong', 'Stands still', 'warn')
  if (w.answer === 'done') return says('look', 'Yours to do', 'acc')
  if (w.answer === 'words') return says('question', w.what === 'cannot' || w.what === 'stuck' ? 'Can’t go on' : 'Asks', 'warn')
  return w.from === 'whiteboard' || w.from === 'training' || w.what === 'result' ? says('look', 'To look at', 'acc') : says('yes', 'Wants a yes', 'warn')
}
export function aboutOf(it) {
  const w = it.wait
  if (!w) return ''
  if (w.temp) return w.temp.work
  return w.about ? w.about : w.whiteboard ? `Whiteboard: ${w.whiteboard.title}` : w.project ? (w.what === 'question' && w.project.step ? `${w.project.step.title}, ${w.project.name}` : w.project.name) : w.job ? w.job.name : w.start ? 'Automatic job' : w.call ? `Connection: ${w.call.connection.name}` : { training: 'Training', body: 'Its body', role: 'Something it may not do alone' }[w.from] ?? ''
}
/** Where all of it is, when it has a page. */
function placeOf(cx, it) {
  const w = it.wait
  if (!w) return it.kind === 'wrote' ? (roomWith(it.id) ? ['Open Talk', cx.href('talk', { sub: roomWith(it.id).id })] : null) : it.id === null ? null : it.kind === 'odd' ? ['See what it did', cx.href('said', { c: it.id })] : it.kind === 'spends' ? [it.reason.what.startsWith('plan') ? 'See what it may use' : 'See what it costs', cx.href('limits', { c: it.id })] : ['See the agent', cx.href('home', { c: it.id })]
  if (w.temp) return byId(w.temp.creature)?.alive ? [`Look at ${w.temp.name}`, cx.href('home', { c: w.temp.creature })] : ['Open Past agents', cx.href('agents', { sub: 'past' })]
  if (w.from === 'files') return ['See its largest', whereOf(cx, w)]
  if (w.start) return ['Open the automatic job', whereOf(cx, w)]
  if (w.whiteboard) return ['Open the whiteboard', whereOf(cx, w)]
  if (w.project) return ['Open the project', whereOf(cx, w)]
  if (w.job) return ['Open the job', whereOf(cx, w)]
  if (w.from === 'training') return ['See the whole training', cx.href('train', { sub: w.training.id })]
  return w.from === 'body' ? ['See its body', cx.href('body', { c: it.id })] : null
}

/** key -> what is typed into it and what was fetched for it; kept while the page is open, wherever the card is drawn. */
const cards = new Map()
export const stateOf = (key) => { let s = cards.get(key); if (!s) cards.set(key, s = { words: '', own: false, bare: false, whole: null }); return s }
/** Asks for all there is to one, once. */
async function fetchWhole(cx, it) {
  const mine = stateOf(it.key).whole = { is: null, wrong: '' }
  try { mine.is = await wholeOf(it) ?? '' } catch (err) { if (err.status === 401) return; mine.wrong = err.message }
  cx.draw()
}

/** The part of the plan's five hours that is offered to one that uses a lot of it. */
const QUARTER = 0.25
/** Of a question with answers to press: those its agent would take. */
const picked = (q) => { const want = (q.suggest ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean), all = q.choices.filter((c) => want.includes(c.toLowerCase()) || (q.suggest ?? '').trim().toLowerCase() === c.toLowerCase()); return q.many ? all : all.slice(0, 1) }
export const forget = (key) => cards.delete(key)
const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(8, 0, 0, 0); return d.getTime() }
const putOff = (id, until) => post(`/needs/${id}`, { later: until })
const haveBack = async (list) => { const all = await Promise.all(list.map((l) => putOff(l.id, null))); takeNeeds(all.at(-1).needs, clock()) }
export const bringBack = (list) => did(() => haveBack(list), 'They are back in the list.').then(() => refresh())

/** Puts off all of these until tomorrow. */
export async function askTomorrow(cx, items, o = {}) {
  const r = await Promise.all(items.map((it) => { const id = it.wait?.id ?? it.reason.id; return settle(cx, it, () => putOff(id, tomorrow()), o).then((x) => x && { id }) })), off = r.filter(Boolean)
  if (off.length) say(off.length === 1 ? 'It is back tomorrow at 8:00.' : 'They are back tomorrow at 8:00.', { undo: () => haveBack(off) })
}
/** The line above a card: whose it is, what about and since when; the word for it, or the way to close it. */
export const cardHead = ({ id, name, line, word: x = null, tone = '', asleep = false, fold = null, steps = '' }) => html`<p class="nch">${id === null ? '' : creature(byId(id) ?? { id, alive: false }, 30, asleep ? { face: 'asleep' } : { awake: true })}<span class="ncn"><b>${name}</b>${line ? `, ${line}` : ''}</span>${steps}${fold ? html`<button type="button" class="ncz" aria-label="Close it" aria-expanded="true" onclick=${fold}>${icon('M5 12.500l5-5 5 5', 20)}</button>` : html`<span class=${`ncw ${tone}`}>${x}</span>`}</p>`
/** What cannot go on until it is answered. */
export const stopsLine = (text) => (text ? html`<p class="ncs">${icon('M10 3a7 7 0 1 0 .1 0M10 6.500V10l2.500 1.500', 20)}<span>${text}</span></p>` : '')
/** Leaves it to the agent: only for what is asked in words, never for a permission or a yes before an act. */
export const canDecide = (w) => w?.answer === 'words' && !w.all && !w.which && (w.from === 'talk' || w.what === 'question')
export const DECIDE = 'You decide.'
/** Whether plain words are an answer to it, so that the box of a conversation can take them. */
export const inWords = (it) => (it.wait ? it.wait.answer === 'words' && it.wait.from !== 'temp' && !it.wait.all && !it.wait.which : it.kind === 'wrote')

/** What a yes to one act can allow from now on, each with what it does: the menu of its button, also with a right click on it. */
const allows = new Map()
menuFor('always', (el) => { const l = allows.get(el.dataset.key); return l ? { title: 'Don’t ask again, and let it', items: l.map((x, i) => ({ icon: ['check', 'people', 'again'][i] ?? 'check', text: x.text, key: String(i + 1), do: x.press })) } : null })

/** The card. */
export function needCard(cx, it, { link = false, fold = null, steps = '', boxed = false, done = say, back } = {}) {
  const s = stateOf(it.key), w = it.wait, busy = answering(it), words = s.words, place = placeOf(cx, it), id = w?.id ?? it.reason?.id, own = `nc-${it.key}`, set = (o) => { Object.assign(s, o); cx.draw() }
  if (wants(it) && !w.result && !s.whole) void fetchWhole(cx, it)
  // what looks odd can be called fine here, as what it did is shown; not what is about the safety of the record
  const did_ = it.kind === 'odd' && it.reason.act ? it.reason.did ?? (it.reason.acts === 1 ? [it.reason.act] : null) : null
  // a result that came along with the question is on the card already
  const more = wants(it) && !w.result, whole = s.whole, seen = !more || (whole && whole.is !== null)
  const past = (told) => { cards.delete(it.key); done(told) }
  const tell = (body, told) => answer(cx, it, body, told, { done: past, back })
  const own_ = () => { set({ own: true }); setTimeout(() => document.getElementById(own)?.focus(), 0) }
  const need = () => { s.bare = true; own_() }
  // a second press of a double click would answer the next one, which comes to stand in the same place
  const b = (text, fn, cls = '', off = false, label = null) => html`<button type="button" class=${`btn${cls}`} aria-label=${label} ?disabled=${busy || off} onclick=${(e) => { if (e.detail < 2) fn() }}>${text}</button>`
  let acts = '', field = null, body = ''
  // one thing to allow is a press; several are a menu, as they differ in how far they reach
  const alwaysButton = (l, why) => {
    const press = (x) => tell({ yes: true, for: 'always', scope: x.id, ...why }, `${it.name} may ${x.say}, from now on.`)
    if (l.length < 2) return b('Always allow', () => press(l[0]))
    allows.set(it.key, l.map((x) => ({ text: x.text, press: () => press(x) })))
    return html`<button type="button" class="btn" data-cx="always" data-key=${it.key} aria-haspopup="menu" ?disabled=${busy} onclick=${(e, t) => { const at = (t ?? e.currentTarget).getBoundingClientRect(); openCx(t ?? e.currentTarget, at.left, at.bottom + 6, at.top - 6) }}>Always allow${icon('M6 8l4 4 4-4', 16)}</button>`
  }
  if (w?.all) {
    // several questions at once: each begins with what the agent would take, and one press answers all of them
    const a = s.all ??= w.all.map((q) => ({ text: q.choices ? '' : q.suggest ?? '', on: q.choices ? picked(q) : [], file: null, wrong: '', part: null }))
    const press = (i, x) => { const q = w.all[i], on = a[i].on; a[i].on = q.many ? (on.includes(x) ? on.filter((y) => y !== x) : [...on, x]) : on.includes(x) ? [] : [x]; cx.draw() }
    const bring = async (i, f) => { if (!f) return; Object.assign(a[i], { wrong: '', part: 0, file: null }); cx.draw(); try { a[i].file = await bringFile(f, { part: (n) => { a[i].part = n; cx.draw() } }) } catch (err) { a[i].wrong = err.message || 'The file could not be brought.' } a[i].part = null; cx.draw() }
    const said = (q, x) => (q.file ? x.file?.name ?? '' : q.choices ? [...q.choices.filter((c) => x.on.includes(c)), x.text.trim()].filter(Boolean).join(', ') : x.text.trim())
    const sendAll = async () => {
      const text = w.all.map((q, i) => `${i + 1}. ${q.question}${/[?:.!]$/.test(q.question) ? '' : ':'} ${said(q, a[i]) || (q.file ? 'No file. Go on without it.' : 'You decide.')}`).join('\n'), files = a.map((x) => x.file?.id).filter(Boolean)
      if (await settle(cx, it, () => write(w.room, { text, ...(files.length ? { files } : {}), answers: w.word }), { back })) past(`${it.name} has your answers.`)
    }
    const waits = a.some((x) => x.part !== null)
    body = html`<ol class="nca">${w.all.map((q, i) => { const x = a[i], fid = `${own}-${i}`; return html`<li key=${q.question}><p class="ncq"><label for=${q.choices ? null : fid}>${q.question}</label>${q.by ? html`<span class="sm">${q.by} asks</span>` : ''}</p>${q.connect ? html`<div class="ncd"><span class="sm">It opens the page where you connect it. Come back here and send your answers.</span><a class="btn" href=${`#/connections/new/${q.connect.kind}`}>Connect ${q.connect.name}</a></div>` : ''}
${q.file ? html`<div class="ncd">${x.file ? html`<span class="ncg">${icon('check', 16)}<span>${x.file.name}</span></span>` : html`<span class="sm">${x.part !== null ? `Bringing it, ${Math.round(x.part * 100)}%` : 'A file of yours. It stays in this conversation.'}</span>`}<label class="btn"><input id=${fid} type="file" class="vh" ?disabled=${busy || x.part !== null} onchange=${(_e, t) => { void bring(i, t.files[0]); t.value = '' }}>${x.file ? 'Choose another' : 'Choose a file'}</label></div>${x.wrong ? html`<p class="sm" role="alert">${x.wrong}</p>` : ''}`
  : q.choices ? html`<div class="tg nco" role="group" aria-label=${q.question}>${q.choices.map((c) => html`<button type="button" class="btn" aria-pressed=${x.on.includes(c) ? 'true' : 'false'} ?disabled=${busy} onclick=${() => press(i, c)}>${x.on.includes(c) ? icon('check', 14) : ''}${c}${c === q.suggest || (q.many && picked(q).includes(c)) ? html`<span class="vh">, suggested</span>` : ''}</button>`)}</div>${q.many ? html`<p class="sm">Choose as many as you like.</p>` : ''}`
  : html`<input id=${fid} class="fd" type="text" maxlength="300" placeholder="You decide" value=${x.text} ?disabled=${busy} oninput=${(_e, t) => { x.text = t.value }}>${q.suggest && x.text === q.suggest ? html`<p class="sm">Suggested by ${it.name}. Change it if you like.</p>` : ''}`}</li>` })}</ol>`
    acts = b('Send answers', () => { void sendAll() }, ' pri', waits)
  } else if (w?.from === 'temp') {
    const one = byId(w.temp.creature), k = one?.alive ? colourOf(one) : GONE, name = w.temp.name, at = w.temp.when
    const told = { 'Keep it': `${name} stays.`, 'Train it': `${name} stays, and is a draft now that ${it.name} can train.`, 'Let it go': `${name} has left. You find it under Past agents.`, 'Let it be erased': `${name} is erased as planned.` }
    const says = w.what === 'keep' ? [['Keep it', 'Keep it as it is', 'It stays, with all it learned here', 'check', k], ['Train it', 'Train it first', `${it.name} practises with it in the lab, and you see if it gets better`, 'lab', '#8B98E0'], ['Let it go', 'Let it go', 'It leaves now. What it handed in stays', 'close', GONE]]
      : [['Keep it', 'Keep it', 'It stays under Past agents, and you can bring it back', 'check', k], ['Let it be erased', 'Let it be erased', `${at ? `On ${date(at)}. ` : ''}What it handed in stays`, 'close', GONE]]
    const l = says.filter(([x]) => w.options.includes(x))
    body = html`${one ? html`<p class="nct2">${creature(one, 58, { awake: true })}</p>` : ''}${fork({ colour: k, on: l.map((_x, i) => !i), pills: l.map(([x, title, line, pic, tone], i) => pill({ key: x, pic: icon(pic, 24), title, line, tone, small: true, on: !i, off: busy, press: (e) => { if (e.detail < 2) void tell({ text: x }, told[x]) } })) })}`
  } else if (w?.answer === 'words') {
    const give = (text, chosen) => (text ? tell({ text }, `${it.name} has your answer${chosen ? `: ${bare(text).replace(/[.!?]$/, '')}` : ''}.`) : need())
    // of a question in Talk no answer is the one to press; with a sound or a picture to each they stand one under the other
    if (w.which && w.files) {
      // two works, and nobody says whose is whose before the choice
      const p = w.pair, choose = async (x) => { const why = words.trim(); await tell({ text: why ? `${x}, because ${why}` : x }, `${it.name} has your answer: ${x}.`); void askTraining() }
      body = html`${p ? html`<div class="wmeta"><span>The lab made both, with the same model, ${programs(p.programs)}, and ${p.minutes} min each</span><b>Pair ${p.n} of ${p.of}</b></div>` : ''}<div class="ab2">${w.options.slice(0, 2).map((x, i) => html`<div key=${x}>${w.files[i] ? media([w.files[i]]) : ''}${offLine(p?.off, i)}${b(x, () => void choose(x), ' pri')}</div>`)}</div><input class="fd wwhy" type="text" maxlength="900" aria-label="Why" placeholder="Why? If you like, before you choose" value=${words} ?disabled=${busy} oninput=${(_e, t) => { s.words = t.value }}>`
      acts = html`<div class="abt">${w.options.slice(2).map((x) => b(x, () => void choose(x)))}<span class="sm">You learn whose it was after you choose</span></div>`
    } else acts = w.files ? html`<ul class="chs">${w.options.map((x, i) => html`<li key=${x}><span>${x}</span>${w.files[i] ? media([w.files[i]]) : ''}${b('Pick it', () => give(x, true), '', false, `Pick it: ${x}`)}</li>`)}</ul>` : w.options.map((x, i) => b(x, () => give(x, true), i || w.from === 'talk' ? '' : ' pri'))
    // the reason has its own field there
    if (!(w.which && w.files)) field = { label: w.options.length ? 'In my own words' : 'Your answer', send: () => give(words.trim()), wrong: 'Write your answer first.' }
  } else if (w?.answer === 'done') {
    const text = words.trim()
    acts = b('It’s done', () => tell({ done: true, ...(text ? { text } : {}) }, 'Marked as done.'), ' pri')
    field = { label: 'What came of it' }
  } else if (w?.permit?.trains) {
    const text = words.trim(), why = text ? { why: text } : {}, now = house.training?.limits
    if (!now && !s.asked) { s.asked = true; void askTraining().then(() => cx.draw()) }
    if (now) body = limitLines(now)
    acts = html`${b('Yes, let it train', () => tell({ yes: true, for: 'always', ...why }, `${it.name} may train its drafts. You see it in the Lab.`), ' pri')}${now ? b('Change the limits', () => void changeLimits().then(() => cx.draw())) : ''}${b('No', () => tell({ yes: false, ...why }, `You said no to ${it.name}.`))}`
    field = { label: 'Add a word' }
  } else if (w?.permit?.voices) {
    // listened to and chosen here, and the yes says which
    const { list, first } = w.permit.voices, text = words.trim(), why = text ? { why: text } : {}, near = list.filter((v) => v.fits), l = s.every || !near.length ? list : near, v = list.find((x) => x.id === (s.voice ?? first)) ?? list[0]
    body = html`${voicePick({ list: l, on: v.id, press: (x) => set({ voice: x }), off: busy, draw: () => cx.draw(), name: `${own}-v` })}<p class="sm">Downloaded once for the whole home, about ${v.mb} MB with its program. Texts stay on this computer, and speaking costs nothing. You may use the films in public and for money${v.credit ? ', with a line that names the source' : ''}.</p>`
    acts = html`${b(`Download ${v.name}`, () => tell({ yes: true, choice: v.id, ...why }, `${v.name} is being downloaded. ${it.name} goes on when the voice is here.`), ' pri')}${l.length < list.length ? b('Another language', () => set({ every: true })) : ''}${b('Not now', () => tell({ yes: false, ...why }, `You said no to ${it.name}.`))}<a class="k-out" href=${v.card} target="_blank" rel="noopener noreferrer">Its terms<span aria-hidden="true"> ↗</span></a>`
    field = { label: 'Add a word' }
  } else if (w?.permit?.parts) {
    // several at once, as you want to be asked less: each can be left out
    const text = words.trim(), why = text ? { why: text } : {}, off = s.off ??= [], on = w.permit.parts.filter((x) => !off.includes(x.id)), acts_ = on.length < w.permit.parts.length ? { acts: on.map((x) => x.id) } : {}
    body = html`<ul class="ncw" role="group" aria-label="What it may do without asking">${w.permit.parts.map((x) => html`<li key=${x.id}><label><input type="checkbox" ?checked=${!off.includes(x.id)} ?disabled=${busy} onchange=${(_e, t) => set({ off: t.checked ? off.filter((y) => y !== x.id) : [...off, x.id] })}><span>${x.text}</span></label></li>`)}</ul>`
    acts = html`${b('Always allow', () => tell({ yes: true, for: 'always', ...acts_, ...why }, `${it.name} doesn’t ask for that any more.`), ' pri', !on.length)}${b('Allow for a day', () => tell({ yes: true, for: 'day', ...acts_, ...why }, `${it.name} doesn’t ask for that today.`), '', !on.length)}${b('No', () => tell({ yes: false, ...why }, `You said no to ${it.name}.`))}`
    field = { label: 'Add a word' }
  } else if (w?.permit) {
    const text = words.trim(), why = text ? { why: text } : {}, may = `${it.name} may ${w.permit.title}`
    acts = html`${b(w.permit.once ? 'Allow' : 'Allow for a day', () => tell({ yes: true, for: 'day', ...why }, `${may}${w.permit.once ? '' : ', for a day'}.`), ' pri')}${w.permit.always ? b('Always allow', () => tell({ yes: true, for: 'always', ...why }, `${may}, from now on.`)) : ''}${b('No', () => tell({ yes: false, ...why }, `You said no to ${it.name}.`))}`
    field = { label: 'Add a word' }
  } else if (w?.answer === 'yes') {
    const plain = w.from === 'training' || w.from === 'body', board = w.from === 'whiteboard', text = words.trim(), why = text && !plain ? { why: text } : {}
    const [yes, no] = board ? ['Looks good', 'Ask for changes'] : w.from === 'training' ? ['Keep it', 'Throw it away'] : w.from === 'body' ? ['Yes, let it', 'Stay as it is'] : w.what === 'plan' ? ['Start', 'Change the plan'] : w.what === 'result' ? ['Take it', 'Change something'] : ['Yes', noOf(w)]
    acts = html`${w.onlyNo ? '' : yesesOf(w, yes).map(([label, body], i) => b(label, () => tell({ ...body, ...why }, board ? `You told ${it.name} that it looks good.` : `You said yes to ${it.name}.`), i ? '' : ' pri', !seen))}${w.always?.length ? alwaysButton(w.always, why) : ''}${w.bring ? b('Only to look', () => bringToLook(cx, it, { done: past })) : ''}${b(no, () => (w.needsWhy && !text ? need() : tell({ yes: false, ...why }, w.needsWhy ? `${it.name} was told what should change.` : `You said no to ${it.name}.`)))}${board ? html`<a class="btn" href=${place[1]}>Open the whiteboard</a>` : ''}`
    if (!plain) field = { label: w.needsWhy ? 'What should change' : 'Add a word', wrong: 'Say what should change, so that it can do better.' }
    // what was handed in stands on the card: it is looked at and heard here, without a way to the project first
    if (w.result) body = html`<div class="ncr">${w.result.text ? html`<div class="tbg">${rich(w.result.text)}</div>` : ''}${w.result.files.length ? media(w.result.files) : ''}</div>`
  } else if (w) acts = html`<a class="btn pri" href=${place?.[1] ?? whereOf(cx, w)}>${w.from === 'files' ? place[0] : 'See to it'}</a>${w.from === 'files' && it.id !== null ? b('Give it more room', async () => { if (await settle(cx, it, () => post('/chat/files/room', { creature: it.id }), { back })) past(`${it.name} has more room now.`) }) : ''}`
  else if (it.kind === 'wrote') {
    const room = roomWith(it.id)
    acts = it.reason.id ? b('Put aside', () => tell({ aside: true }, `You put aside what ${it.name} wrote.`)) : ''
    if (room) field = { label: `Write to ${it.name}`, wrong: 'Write something first.', send: async () => {
      const text = words.trim()
      if (!text) return need()
      if (await settle(cx, it, () => write(room.id, { text }), { back })) past(`${it.name} has your answer.`)
    } }
    else acts = html`${b('Answer', () => cx.talkTo({ creature: it.id }), ' pri')}${acts}`
  } else {
    const step = (body, told) => act(cx, it, body, told, { done: () => {}, back })
    acts = it.kind === 'failed' ? (it.reason.what === 'login' ? html`<a class="btn pri" href=${cx.href('models')}>Sign in again</a>${b('Try again', () => step({ do: 'wake-now' }, 'Trying again'))}` : it.reason.what === 'birth' ? '' : b('Try again', () => step({ do: 'wake-now' }, 'Trying again'), ' pri'))
      : it.kind === 'spends' ? html`${id ? b('That’s fine', () => tell({ fine: true }, 'That’s fine for today.'), ' pri') : ''}${b(`Pause ${it.name}`, () => step({ do: 'pause' }, 'Paused'), id ? '' : ' pri')}${['limit', 'usual'].includes(it.reason.what) ? b('At most $1 a day', () => step({ do: 'at-most', day: 1 }, 'At most $1 a day from now on')) : ['plan-day', 'plan-five'].includes(it.reason.what) && it.spent?.plan?.fiveOf > QUARTER ? b('At most 25% of 5 hours', () => step({ do: 'part', five: QUARTER }, 'At most 25% of the plan’s five hours from now on')) : ''}` : html`${did_ ? b('That’s fine', () => itWasFine(cx, it, { back }), ' pri') : ''}<a class=${did_ ? 'btn' : 'btn pri'} href=${place[1]}>See what it did</a>`
  }
  // the box under the conversation takes the words
  if (boxed && inWords(it)) field = null
  const shown = place && !(w?.whiteboard && w.answer === 'yes') && w?.answer !== 'look' && it.kind !== 'odd' && !(boxed && it.kind === 'wrote')
  // the field comes with a press where a button is an answer too, so that one question is one look
  const wide = field && (field.send && !(w?.options?.length) || s.own || words || s.bare), about = [aboutOf(it), it.at ? ago(it.at) : ''].filter(Boolean).join(', ')
  const say_ = wordOf(it), room = link && it.id !== null && it.kind !== 'wrote' ? roomWith(it.id) : null
  const foot = [
    field && !wide && !w?.needsWhy ? html`<button key="own" type="button" class="btn qt" onclick=${own_}>${field.label}</button>` : null,
    canDecide(w) && !w.options?.some((x) => /^you decide\b/i.test(x.trim())) ? html`<button key="you" type="button" class="btn qt" ?disabled=${busy} onclick=${() => tell({ text: DECIDE }, `${it.name} decides, and tells you what it took.`)}>You decide</button>` : null,
    id && it.kind !== 'spends' ? html`<button key="later" type="button" class="btn qt" ?disabled=${busy} onclick=${() => void askTomorrow(cx, [it], { back })}>Ask me tomorrow</button>` : null,
    w?.from === 'talk' && !(w.which && w.files) && (!fold || boxed) ? html`<button key="none" type="button" class="btn qt" ?disabled=${busy} onclick=${() => tell({ aside: true }, 'You put it aside.')}>No answer needed</button>` : null,
    shown ? html`<a key="place" class="btn qt" href=${place[1]}>${place[0]}</a>` : null,
    room ? html`<a key="room" class="btn qt" href=${cx.href('talk', { sub: [room.id, w ? w.id : it.key] })}>Open the conversation</a>` : null,
  ].filter(Boolean)
  // the words of an agent have their form; those of the app are one sentence
  const agents = w ? w.from === 'talk' || w.answer === 'words' : it.kind === 'wrote', title = (x) => html`<h2 class="nct">${x}</h2>`
  return html`<article class=${`nc ${say_.tone}`} key=${it.key} aria-label=${`${it.name}, ${say_.says}`}>${cardHead({ id: it.id, name: it.name, line: about, word: say_.says, tone: say_.tone, asleep: it.kind === 'failed', fold, steps })}
${w?.permit || !agents ? title(w?.permit?.voices ? 'Let your agents speak with a free voice?' : w?.permit ? `${it.name} wants to ${w.permit.title}` : it.text) : question(it.text, title)}${stopsLine(w?.stops)}${it.why ? html`<p class="sf ncy">${it.why}</p>` : ''}${w?.permit?.parts || w?.permit?.voices ? '' : w?.permit ? html`<ul class="ncp">${w.permit.can.map((x) => html`<li key=${x}>${icon('check', 16)}<span>${x}</span></li>`)}${w.permit.not ? html`<li key="not" class="no">${icon('close', 16)}<span>${w.permit.not}</span></li>` : ''}</ul>` : ''}${w?.with ? media(w.with) : ''}${did_ ? html`<ul class="mn ncx">${did_.map((x) => html`<li key=${`${x.kind} ${x.subject}`}>${x.subject}${x.parts ? html`<span class="sm"> with ${x.parts === 1 ? 'one thing' : `${x.parts} things`} it started or wrote</span>` : ''}</li>`)}${it.reason.acts > did_.length ? html`<li key="more">and ${it.reason.acts - did_.length} more</li>` : ''}</ul>` : ''}${it.seenAt ? html`<p class="sm">As it was at ${when(it.seenAt)}, its computer doesn’t answer now.</p>` : ''}
${more ? html`<div class="ncv">${whole?.wrong ? html`<p role="alert">${whole.wrong}</p><button type="button" class="tx" onclick=${() => { void fetchWhole(cx, it); cx.draw() }}>Try again</button>` : seen ? whole?.is ?? '' : html`<div class="sk" role="status" style="height:90px"><span class="vh">Loading</span></div>`}</div>` : ''}
${body}${w?.permit?.parts ? html`<p class="sm">${w.permit.not}</p>` : ''}${acts ? html`<div class="tg ncb">${acts}</div>` : ''}${busy ? html`<p class="sm" role="status">Working on it. It stays here until it is done.</p>` : ''}${w?.permit && !w.permit.trains && !w.permit.parts && !w.permit.voices && !busy ? html`<p class="sm">${[w.permit.once ? '“Allow” is for this one.' : '', w.permit.always ? '“Always allow” holds until you take it back.' : ''].filter(Boolean).join(' ')}</p>` : ''}${w?.onlyNo ? html`<p class="sm">It is kept as it is, so nothing can be added.</p>` : ''}
${wide ? html`<form onsubmit=${(e) => { e.preventDefault(); field.send?.() }}><label class="vh" for=${own}>${field.label}</label><div class="ncf"><textarea id=${own} rows="1" maxlength="1000" placeholder=${field.label} aria-describedby=${`${own}-e`} value=${words} oninput=${(_e, t) => { s.words = t.value; if (s.bare && t.value.trim()) s.bare = false; cx.draw() }} onkeydown=${(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && field.send) { e.preventDefault(); if (!busy && !e.repeat) field.send() } }}></textarea>${field.send ? html`<button type="submit" class="btn pri" ?disabled=${busy}>Send</button>` : ''}</div><p id=${`${own}-e`} class="nwe" role="alert">${s.bare ? field.wrong : ''}</p></form>` : ''}
${foot.length ? html`<div class="ncm">${foot}</div>` : ''}</article>`
}
