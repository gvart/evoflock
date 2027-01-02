// Something long that stands beside the chat: a pasted text, code, a document that an agent sent. On a wide Talk page it is a
// second column, elsewhere a box over the page. It is only read here, and nothing in it runs, but for a web page: that is shown as it
// looks, in a frame it cannot leave (pages/canvas-live.js).
import { closes, load } from '../pages/canvas-live.js'
import { code } from '../pages/files-show.js'
import { post } from './api.js'
import { copyText } from './copy.js'
import { seg } from './parts.js'
import { rich, table } from './rich.js'
import { dialog, icon } from './ui.js'
import { html } from './view.js'

const TEXT = /\.(txt|md|markdown|csv|tsv|log|json5?|jsonl|ya?ml|toml|ini|conf|cfg|env|xml|html?|svg|vue|css|scss|less|[cm]?[jt]sx?|java|kts?|gradle|properties|go|rs|c|h|cc|cpp|hpp|cs|swift|php|py|sh|bash|zsh|rb|pl|r|sql|lua|hs|dart|scala|tf|proto|graphql|diff|patch|mk|cmake)$/i
export const isText = (name) => TEXT.test(name), isPage = (name) => /\.html?$/i.test(name)
const MOST = 2_000_000
/** What is open: {name, text (null while it comes), url, wrong, plain, live: what it takes to run a web page, run: {url} once it does} */
let now = null, beside = null
/** Talk, while it is wide enough, shows it itself: `draw` draws it again. null: it doesn't. */
export const showBeside = (draw) => { beside = draw; if (!draw) now = null }
export const opened = () => (beside ? now : null)
export const shutText = () => { now = null; beside?.() }

export async function openText({ name, text, url, live = null }) {
  const me = now = { name, text: text ?? null, url, live, run: null, wrong: '', plain: false, draw: () => beside?.() }
  let wait = null
  const inBox = !beside
  if (inBox) wait = dialog({ label: name, wide: true, view: (close, again) => { me.draw = again; return view(me, () => close(), again) } })
  else me.draw()
  if (live) void start(me)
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
// ---- a web page, as it looks
let runs = 0
/** Runs it, or runs it anew. Opening it was the press that it waits for. */
async function start(me) {
  const run = me.run = { n: ++runs, noes: 0 }
  me.draw()
  await closes.ask()
  if (!closes.in) run.none = 'This browser can’t close a web page in, so only its code is shown. The Evoflock app can, and so can Chrome and Edge 152 or newer.'
  else try { run.url = (await post(`/chat/files/${me.live.id}/live`, { with: me.live.with })).url } catch (err) { run.none = err.status === 404 ? 'It can’t be shown as it looks: it is gone, or your Evoflock at home is older than this app.' : err.status === 413 ? 'It is too large to be shown here. Save it to open it.' : 'It can’t be shown right now.' }
  if (me.run !== run) return
  if (run.none) me.plain = true
  me.draw()
}
/** The names of the places on the internet that a page would load something from: its frame lets nothing in. */
export function outside(text) {
  const found = new Set(), add = (u) => { try { found.add(new URL(u.startsWith('//') ? `https:${u}` : u).hostname) } catch { /* no address */ } }
  const page = text.replace(/<!--[\s\S]*?-->/g, '')
  for (const [tag] of page.matchAll(/<(?:script|img|iframe|video|audio|source|embed|link)\b[^>]*>/gi)) {
    if (/^<link/i.test(tag) && !/\brel\s*=\s*["']?[^"'>]*\b(stylesheet|modulepreload)\b/i.test(tag)) continue
    const at = /\s(?:src|href)\s*=\s*["']?((?:https?:)?\/\/[^\s"'>]+)/i.exec(tag)
    if (at) add(at[1])
  }
  for (const m of page.matchAll(/(?:@import\s+|url\(\s*|\bfrom\s*|\bimport\s*\(?\s*|\bfetch\(\s*)["'`]?((?:https?:)?\/\/[^\s"'`)>;]+)/g)) add(m[1])
  return [...found]
}
/** A link in the page leads out of its frame: only the person opens it, and sees first where it goes. */
let asks = false
async function leads(me, url) {
  if (asks || me.run.noes > 1) return
  asks = true
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {})
  const yes = await dialog({ label: 'Open this link?', view: (close) => html`<h2 class="dlh">Open this link?</h2><p class="dlt">The page wants to open this address in your browser:</p><p class="avu cpy">${url}</p><div class="dlb"><button type="button" class="btn" data-safe onclick=${() => close(false)}>Not now</button><a class="btn pri end" href=${url} target="_blank" rel="noopener noreferrer" onclick=${() => { setTimeout(() => close(true)) }}>Open it</a></div>` })
  asks = false
  if (!yes) me.run.noes++
}
/** The page in its frame, put in by code once the box for it is there. */
function framed(me) {
  const { run } = me
  if (!run?.url) return html`<div class="avl wt" key="wait"><span class="vh" role="status">Loading</span><div class="sk"></div></div>`
  queueMicrotask(() => {
    const box = document.querySelector(`.avl[data-run="${run.n}"]`)
    if (!box || box.firstChild) return
    load(box, run.url, me.name, () => box.isConnected, { key: `file:${me.live.id}` })
    const hear = (e) => {
      if (!box.isConnected) return removeEventListener('message', hear)
      const f = box.firstChild
      if (e.source === f?.contentWindow && document.activeElement === f && e.data?.evoflock === 'open' && typeof e.data.url === 'string' && /^https?:\/\//.test(e.data.url)) void leads(me, e.data.url.slice(0, 2000))
    }
    addEventListener('message', hear)
  })
  return html`<div class="avl" key=${`run${run.n}`} data-run=${run.n} data-own></div>`
}
const shown = (me) => me.live && !me.plain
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
  if (shown(me)) return framed(me)
  if (me.wrong) return html`<p role="alert">${me.wrong}</p>`
  if (me.text === null) return html`<span class="vh" role="status">Loading</span><div class="sk" style="height:200px"></div>`
  if (!me.plain && /\.(md|markdown)$/i.test(me.name)) return rich(me.text.slice(0, 400_000))
  if (!me.plain && /\.[ct]sv$/i.test(me.name)) { const [head = [], ...rows] = rowsOf(me.text, /\.tsv$/i.test(me.name) ? '\t' : ','); return table(head, rows) }
  // the lines are put in by code, once the box for them is there
  queueMicrotask(() => { const at = document.querySelector('.avc'); if (at && at.shown !== me.text) { at.shown = me.text; at.replaceChildren(code(me.text, me.name)) } })
  return html`<div class="avc" key="lines" data-own></div>`
}
export function view(me, close) {
  const two = me.text !== null && /\.(md|markdown|[ct]sv)$/i.test(me.name), n = me.text === null ? 0 : me.text.replace(/\n$/, '').split('\n').length, turn = () => { me.plain = !me.plain; me.draw() }
  const page = shown(me), out = page && me.text ? (me.out ??= outside(me.text)) : []
  const big = (e, b) => { const w = b.closest('.avw'); if (document.fullscreenElement === w) void document.exitFullscreen(); else void w.requestFullscreen?.().catch(() => {}) }
  const btn = (name, label, act, off = false) => html`<button type="button" class="rnd" aria-label=${label} data-tip=${label} ?disabled=${off} onclick=${act}>${icon(name, 19)}</button>`
  const sides = me.live && !me.run?.none ? seg([{ name: 'Page', on: page, onclick: () => { if (!page) turn() } }, { name: 'Code', on: !page, onclick: () => { if (page) turn() } }], 'Show it as') : two ? html`<button type="button" class="tx" onclick=${turn}>${me.plain ? 'Read it' : 'As written'}</button>` : ''
  return html`<section class=${`avw${me.live ? ' avr' : ''}${page ? ' avp' : ''}`} aria-label=${me.name}><header><span class="mci" aria-hidden="true">${icon(me.live ? 'page' : 'file', 20)}</span><div><h2 class="el">${me.name}</h2><p class="sm">${page ? 'Cut off from the internet' : n ? `${n} ${n === 1 ? 'line' : 'lines'}` : ''}</p></div>${sides}${page ? btn('again', 'Start it anew', () => void start(me), !me.run?.url) : btn('copy', 'Copy all of it', () => void copyText(me.text), me.text === null)}${page && document.fullscreenEnabled ? btn('whole', 'Whole screen', big) : ''}${btn('save', 'Save it', () => save(me), me.text === null && !me.url)}${btn('close', 'Close', close)}</header>${me.run?.none ? html`<p class="avn">${me.run.none}</p>` : out.length ? html`<p class="avn">Left out, because it would come from the internet: ${out.slice(0, 3).join(', ')}${out.length > 3 ? ` and ${out.length - 3} more` : ''}. The page may look different without it.</p>` : ''}<div class="avb" tabindex=${page ? null : '0'}>${body(me)}</div></section>`
}
