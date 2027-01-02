// Moving in with work one already has, #/projects/3/board/file: a file from a spreadsheet, Jira or Trello is read, the page says
// what becomes what and what is left out, and only then its tickets come. They come put aside, so nothing starts by itself.
import { post } from '../lib/api.js'
import { chip, whose } from '../lib/parts.js'
import { date } from '../lib/time.js'
import { icon, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { change } from './jobs-parts.js'
import { at } from './projects.js'

const MAX = 8_000_000
const n_ = (n, one, many) => `${n} ${n === 1 ? one : many}`
const FROM = { jira: 'Jira', trello: 'Trello', 'trello-json': 'Trello', evoflock: 'Evoflock', sheet: 'a list' }
/** What a column of the file becomes: the fact, and a quieter word after it. */
const BECOMES = {
  title: ['What is to do'], about: ['What matters in it'], state: ['The column', 'by its word'], who: ['A note on the ticket', 'nobody of your team gets it'], due: ['Has to be by'], priority: ['How soon'],
  labels: ['A note on the ticket'], comments: ['Comments', 'in their order'], checks: ['A note on the ticket'], ref: ['Kept', 'so the same file adds nothing twice'], closed: ['Whether it is done'], resolved: ['Whether it is done'],
}
const STATES = [['done', 'Done'], ['doing', 'In progress'], ['todo', 'To do']], WORD = { done: 'Done', doing: 'In progress', todo: 'To do' }

/** The file is read by the home: first only what would come. */
async function look(cx, p, f) {
  f.busy = true; f.err = null; cx.draw()
  try { f.came = (await post(at(p, '/tickets-file'), { name: f.name, text: f.text, states: f.states })).came } catch (err) { f.came = null; f.err = err.message || 'The file could not be read.' }
  f.busy = false; cx.draw()
}
async function chosen(cx, p, file) {
  if (!file) return
  if (file.size > MAX) { cx.set({ file: { name: file.name, err: 'This file is larger than 8 MB. Split it, or save fewer lines.' } }); return }
  const f = { name: file.name, text: await file.text(), states: {}, came: null, err: null, busy: false }
  cx.state.file = f
  await look(cx, p, f)
}
const choose = (cx, p, words, pri = false) => html`<label class=${`btn${pri ? ' pri' : ''} pfc`}>${words}<input type="file" class="vh" accept=".csv,.tsv,.txt,.json,text/csv,application/json" onchange=${(_e, el) => { const x = el.files[0]; el.value = ''; void chosen(cx, p, x) }}></label>`

function becomes(c) {
  const rows = Object.entries(c.took), l = c.left
  const out = [c.have ? `${n_(c.have, 'ticket', 'tickets')} you already have from this file` : '', l.empty ? `${n_(l.empty, 'line', 'lines')} without a title` : '', l.doubles ? `${n_(l.doubles, 'line', 'lines')} that the file has twice` : '', l.over ? `${n_(l.over, 'line', 'lines')} past the 2,000 a file may hold` : '', c.full ? `${n_(c.full, 'ticket', 'tickets')} more than a board holds` : ''].filter(Boolean)
  return html`<section class="k-card pfk" aria-label="What becomes what">${whose({ sign: icon('file', 16), name: c.name || 'The file', from: `${FROM[c.kind]}, ${n_(c.lines, 'line', 'lines')}`, right: chip('Read', 'ok') })}<h2>What becomes what</h2>
<ul class="pfw">${rows.map(([col, f]) => { const [to, more] = BECOMES[f] ?? ['A note on the ticket']; return html`<li><span class="k-mono">${col}</span><span aria-hidden="true">${icon('next', 14)}</span><span class="vh">becomes</span><span><b>${to}</b>${more ? html` <small>${more}</small>` : ''}</span></li>` })}</ul>
${out.length || l.columns.length || l.days ? html`<div class="pfl"><h3>Left out</h3>${out.length ? html`<p>${out.join(', ')}</p>` : ''}${l.columns.length ? html`<p>Columns nothing is made of: ${l.columns.join(', ')}</p>` : ''}${l.days ? html`<p>${n_(l.days, 'day', 'days')} nobody could read, the first: “${l.day}”</p>` : ''}</div>` : ''}</section>`
}
/** A word for a state that Evoflock does not know: its person says where such tickets go. */
const asks = (cx, p, f) => f.came.ask.map((a) => html`<section class="k-card pfk" aria-label=${`Where do “${a.word}” go`}>${whose({ sign: icon('eye', 16), name: 'An unknown state', right: a.to ? chip(WORD[a.to], 'ok') : chip('Needs you', 'need') })}<h2>Where do “${a.word}” go?</h2><p class="sm">${n_(a.n, 'ticket says', 'tickets say')} so. Without your word ${a.n === 1 ? 'it stands' : 'they stand'} in To do.</p>
<div class="k-acts" role="group" aria-label=${`“${a.word}” is`}>${STATES.map(([k, w]) => html`<button type="button" class=${`btn${(a.to ?? '') === k ? ' pri' : ''}`} aria-pressed=${String(a.to === k)} ?disabled=${f.busy} onclick=${() => { f.states = { ...f.states, [a.word]: k }; void look(cx, p, f) }}>${w}</button>`)}</div></section>`)
function would(c) {
  const parts = [['done', c.done, 'done'], ['doing', c.doing, 'in progress'], ['', c.todo, 'to do']].filter(([, n]) => n), says = parts.map(([, n, w]) => `${n} ${w}`).join(', ')
  if (!c.would) return html`<section class="k-card pfk" aria-label="Nothing would come"><h2>Nothing would come</h2><p class="sm">${c.have ? `You have all ${c.have} of them from this file already.` : c.full ? 'The board is full: put done tickets away or leave some out first.' : 'The file holds no line with a title.'}</p></section>`
  return html`<section class="k-card pfk" aria-label="What would come">${whose({ sign: icon('check', 16), name: `${n_(c.would, 'ticket', 'tickets')} would come`, from: c.would > c.first.length ? 'the first of them' : '' })}<div class="pob" role="img" aria-label=${says}>${parts.map(([k, n]) => html`<i class=${k} style=${`flex:${n}`}></i>`)}</div><p class="sm">${says}</p>
<ul class="k-rows">${c.first.map((t) => html`<li>${t.ref ? html`<span class="k-mono">${t.ref}</span>` : ''}<span>${t.title}</span><small>${WORD[t.state]}${t.due ? `, by ${date(Date.parse(`${t.due}T12:00:00`))}` : ''}</small></li>`)}</ul>
<p class="sm">${c.would > c.first.length ? `and ${c.would - c.first.length} more. ` : ''}${c.done ? 'What is done is put away after 45 days, as on every board.' : ''}</p></section>`
}

export function fileView(cx, p, { boardTo, saveFile }) {
  const f = cx.state.file, c = f?.came
  const add = async () => { if (await change(cx, (b) => post(at(p, '/tickets-file'), b), { body: { name: f.name, text: f.text, states: f.states, add: true }, words: (v) => `${n_(v.came.added, 'ticket', 'tickets')} came. Nobody was woken.` })) { cx.state.file = null; location.hash = boardTo(cx, p) } }
  const save = html`<section class="k-card pfk" aria-label="Save this board as a file">${whose({ sign: icon('file', 16), name: 'Save this board as a file' })}<p>One line per ticket, with its comments, its day and what it costs you. A CSV that opens in Excel, Numbers and Google Sheets.</p><div class="k-acts"><button type="button" class="btn" onclick=${() => saveFile(cx, p)}>Save ${n_(p.of + (0), 'ticket', 'tickets')} as CSV</button></div></section>`
  const back = html`<a class="btn bk qt" href=${boardTo(cx, p)} onclick=${() => { cx.state.file = null }}>Board</a>`
  if (!c) return html`<div class="pbo">${back}<div class="pff one"><section class="k-card pfk" aria-label="Bring tickets in from a file"><h1>Move in with work you already have</h1><p>A list from a spreadsheet, or what Jira or Trello save for you, becomes tickets on this board. You see what becomes what before anything comes, and nothing starts by itself: the tickets rest until you give them to somebody.</p>
<p class="sm">A CSV from Excel, Numbers or Google Sheets with a column named Title. From Jira: Export, CSV. From Trello: the board’s menu, Print, export and share, Export as JSON.</p>
${f?.busy ? html`<p class="sm" role="status">Reading ${f.name}.</p>` : ''}${f?.err ? html`<p class="pfe" role="alert"><b>${f.name} was not read.</b> ${f.err}</p>` : ''}<div class="k-acts">${choose(cx, p, f?.err ? 'Another file' : 'Choose a file', true)}</div></section>${save}</div></div>`
  return html`<div class="pbo">${back}<h1 class="vh">Bring tickets in from a file</h1><div class="pff"><div>${becomes(c)}</div><div>${asks(cx, p, f)}${would(c)}</div>
<div><section class="k-card pfk" aria-label="Nothing starts by itself">${whose({ sign: icon('day', 16), name: 'Nothing starts by itself' })}<p>They come as tickets that belong to nobody${c.names ? html`; ${c.names === 1 ? 'the name' : `the ${c.names} names`} in the file ${c.names === 1 ? 'is a note on its tickets' : 'are notes on their tickets'}` : ''}. No agent is woken, nothing is spent. A ticket begins when you take it up and give it to somebody.</p>
<div class="k-acts"><button type="button" class="btn pri" ?disabled=${!c.would || f.busy} onclick=${add}>Add ${n_(c.would, 'ticket', 'tickets')}</button>${choose(cx, p, 'Another file')}</div></section>${save}</div></div></div>`
}
