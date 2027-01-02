// Controls an agent built itself for one question (still being tried: lib/features.js, "panels"): its own web page, in a frame it
// cannot leave, standing under its words in the chat. The page hands the app an answer in words; the app shows those words in a
// row of its own, and only the person sends them. Where the page can't be shown the question is answered in words, as any.
//
//   import { hasPanel, panel } from '../lib/panel.js'
//   hasPanel(m) ? panel(m, { sign, name, ask, draw, send, words, beside }) : ''
//
// m: a message of the chat whose asks.panel names one of its files. sign, name: the agent's mark and name. ask: the question, as
// it is drawn. draw(): draws the page again. send(text): sends the answer, and
// resolves to something true when it was said. words(): the person wants to answer in words. beside(file, along): opens the page
// beside the chat.
import { post } from './api.js'
import { tries } from './features.js'
import { chip, whose } from './parts.js'
import { did } from './ui.js'
import { html } from './view.js'
import { closes, load } from '../pages/canvas-live.js'

/** The longest answer a page may hand back, as the agents are told (engine/src/chat-tools.ts). */
export const MOST = 1000
const TALL = [160, 420]
/** message id -> { n, url, none: why it is not shown, text: what the page handed back, sending } */
const runs = new Map()
let count = 0

/** The page of a message's controls among its files, or null. */
export const panelFile = (m) => { const id = m.asks?.panel; return (typeof id === 'string' && (m.files ?? []).find((f) => f.id === id && /\.html?$/i.test(f.name))) || null }
/** Whether this message comes with controls that are shown: the person switched them on, and the page is there. */
export const hasPanel = (m) => tries('panels') && !!panelFile(m)
const along = (m) => (m.files ?? []).filter((f) => f.id !== m.asks.panel).map((f) => f.id)
const tallOf = (m) => Math.min(TALL[1], Math.max(TALL[0], Number(m.asks.tall) || 320))

/** The person's colours for the page, as it can't read the app: ?look=dark&bg=171b23… */
export function colours() {
  const el = document.documentElement, at = getComputedStyle(el), c = document.createElement('canvas').getContext('2d'), q = new URLSearchParams({ look: el.dataset.theme === 'light' ? 'light' : 'dark' })
  for (const [name, token] of [['bg', '--raised'], ['text', '--t1'], ['quiet', '--t3'], ['line', '--edge'], ['acc', '--acc']]) {
    c.fillStyle = '#000000'; c.fillStyle = at.getPropertyValue(token).trim()
    if (/^#[0-9a-f]{6}$/.test(c.fillStyle)) q.set(name, c.fillStyle.slice(1))
  }
  return q.toString()
}
async function start(m, draw) {
  const run = { n: ++count, url: '', none: '', text: '', sending: false }
  runs.set(m.id, run)
  await closes.ask()
  if (!closes.in) run.none = 'This browser can’t close a web page in. The Evoflock app can, and so can Chrome and Edge 152 or newer.'
  else try { run.url = `${(await post(`/chat/files/${m.asks.panel}/live`, { with: along(m) })).url}?${colours()}` } catch (err) { run.none = err.status === 413 ? 'The page is too large to be shown here.' : 'The page can’t be shown right now.' }
  if (runs.get(m.id) === run) draw()
}
/** What a page handed back, as plain words of one length; '' when it is none. */
export const handed = (data) => (data?.evoflock === 'answer' && typeof data.text === 'string' ? data.text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, MOST) : '')
function framed(m, run, name, draw) {
  queueMicrotask(() => {
    const box = document.querySelector(`.qpf[data-run="${run.n}"]`)
    if (!box || box.firstChild) return
    load(box, run.url, `Controls by ${name}`, () => box.isConnected, { key: `panel:${m.asks.panel}` })
    const hear = (e) => {
      if (!box.isConnected) return removeEventListener('message', hear)
      const f = box.firstChild
      // only while the person is in the frame: a page can't hand something over by itself
      if (e.source !== f?.contentWindow || document.activeElement !== f) return
      const text = handed(e.data)
      if (text && text !== run.text) { run.text = text; draw() }
    }
    addEventListener('message', hear)
  })
  return html`<div class="qpf" key=${`run${run.n}`} data-run=${run.n} data-own style=${`height:${tallOf(m)}px`}></div>`
}

export function panel(m, { sign = '', name, ask = '', draw, send, words, beside }) {
  const file = panelFile(m), open = () => beside?.(file, along(m))
  const run = runs.get(m.id)
  if (!run) void start(m, draw)
  const sendIt = () => did(async () => { run.sending = true; draw(); try { if (await send(run.text)) runs.delete(m.id) } finally { run.sending = false; draw() } })
  return html`<section class="k-up qp" key=${`qp${m.id}`} aria-label=${`Controls ${name} built for this question`}><div class="k-in">
${whose({ sign, name, from: 'built this for one question', right: chip('Experimental', 'on') })}
${ask}
${!run || (!run.url && !run.none) ? html`<div class="qpf wt" key="wait" style=${`height:${tallOf(m)}px`}><span class="vh" role="status">Loading</span><div class="sk"></div></div>`
    : run.none ? html`<p class="k-note" key="none"><span>${run.none} Answer the question in words.</span></p>`
    : framed(m, run, name, draw)}
${run?.text ? html`<div class="qpa" key="ans"><span class="k-lb">Your answer, as ${name} will read it</span><p class="cpy">${run.text}</p></div>` : run?.url ? html`<p class="sm" key="hint">Choose in the controls. What you chose shows here before it is sent.</p>` : ''}
<div class="qpb">${run?.text ? html`<button type="button" class="btn xs pri" ?disabled=${run.sending} onclick=${sendIt}>Send it</button>` : ''}<button type="button" class="btn xs" onclick=${() => words?.()}>Answer in words</button><button type="button" class="btn xs" onclick=${open}>Open beside the chat</button></div>
</div></section>`
}
