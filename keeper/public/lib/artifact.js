// Something long that stands beside the chat: a pasted text, code, a document that an agent sent. On a wide Talk page it is a
// second column, elsewhere a box over the page. It is only read here: nothing in it runs.
import { code } from '../pages/files-show.js'
import { copyText } from './copy.js'
import { rich, table } from './rich.js'
import { dialog, icon } from './ui.js'
import { html } from './view.js'

const TEXT = /\.(txt|md|markdown|csv|tsv|log|json5?|jsonl|ya?ml|toml|ini|conf|cfg|env|xml|html?|svg|vue|css|scss|less|[cm]?[jt]sx?|java|kts?|gradle|properties|go|rs|c|h|cc|cpp|hpp|cs|swift|php|py|sh|bash|zsh|rb|pl|r|sql|lua|hs|dart|scala|tf|proto|graphql|diff|patch|mk|cmake)$/i
export const isText = (name) => TEXT.test(name)
const MOST = 2_000_000
/** What is open: {name, text (null while it comes), url, wrong, plain} */
let now = null, beside = null
/** Talk, while it is wide enough, shows it itself: `draw` draws it again. null: it doesn't. */
export const showBeside = (draw) => { beside = draw; if (!draw) now = null }
export const opened = () => (beside ? now : null)
export const shutText = () => { now = null; beside?.() }

export async function openText({ name, text, url }) {
  const me = now = { name, text: text ?? null, url, wrong: '', plain: false, draw: () => beside?.() }
  let wait = null
  const inBox = !beside
  if (inBox) wait = dialog({ label: name, wide: true, view: (close, again) => { me.draw = again; return view(me, () => close(), again) } })
  else me.draw()
  if (text === undefined) {
    try {
      const res = await fetch(url)
      if (!res.ok) throw new Error('It can’t be opened any more.')
      if (Number(res.headers.get('content-length')) > MOST) throw new Error('It is too long to be shown here. Save it to read it.')
      me.text = await res.text()
    } catch (err) { me.wrong = err instanceof TypeError ? 'Evoflock can’t be reached.' : err.message }
    if (inBox || now === me) me.draw()
  }
  if (wait) { await wait; if (now === me) now = null }
}
function save(me) {
  const a = document.createElement('a'), own = me.url ? null : URL.createObjectURL(new Blob([me.text]))
  a.href = me.url ?? own; a.download = me.name; a.click()
  if (own) setTimeout(() => URL.revokeObjectURL(own), 10_000)
}
/** Rows of a .csv, with "a, b" as one cell. */
function rowsOf(text, by) {
  const rows = [[]]
  let cell = '', open = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (open) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++ } else open = false } else cell += c } else if (c === '"' && !cell) open = true
    else if (c === by) { rows.at(-1).push(cell); cell = '' } else if (c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; if (rows.length > 1000) return rows; rows.push([]) } else cell += c
  }
  rows.at(-1).push(cell)
  return rows.filter((r) => r.length > 1 || r[0])
}
function body(me) {
  if (me.wrong) return html`<p role="alert">${me.wrong}</p>`
  if (me.text === null) return html`<span class="vh" role="status">Loading</span><div class="sk" style="height:200px"></div>`
  if (!me.plain && /\.(md|markdown)$/i.test(me.name)) return rich(me.text.slice(0, 400_000))
  if (!me.plain && /\.[ct]sv$/i.test(me.name)) { const [head = [], ...rows] = rowsOf(me.text, /\.tsv$/i.test(me.name) ? '\t' : ','); return table(head, rows) }
  // the lines are put in by code, once the box for them is there
  queueMicrotask(() => { const at = document.querySelector('.avc'); if (at && at.shown !== me.text) { at.shown = me.text; at.replaceChildren(code(me.text, me.name)) } })
  return html`<div class="avc" key="lines" data-own></div>`
}
export function view(me, close) {
  const two = me.text !== null && /\.(md|markdown|[ct]sv)$/i.test(me.name), n = me.text === null ? 0 : me.text.split('\n').length, turn = () => { me.plain = !me.plain; me.draw() }
  return html`<section class="avw" aria-label=${me.name}><header><span class="mci" aria-hidden="true">${icon('file', 20)}</span><div><h2 class="el">${me.name}</h2><p class="sm">${n ? `${n} ${n === 1 ? 'line' : 'lines'}` : ''}</p></div>${two ? html`<button type="button" class="tx" onclick=${turn}>${me.plain ? 'Read it' : 'As written'}</button>` : ''}<button type="button" class="rnd" aria-label="Copy all of it" data-tip="Copy all of it" ?disabled=${me.text === null} onclick=${() => void copyText(me.text)}>${icon('copy', 19)}</button><button type="button" class="rnd" aria-label="Save it" data-tip="Save it" ?disabled=${me.text === null && !me.url} onclick=${() => save(me)}>${icon('save', 19)}</button><button type="button" class="rnd" aria-label="Close" data-tip="Close" onclick=${close}>${icon('close', 19)}</button></header><div class="avb" tabindex="0">${body(me)}</div></section>`
}
