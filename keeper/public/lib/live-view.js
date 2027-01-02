// A live view an agent built for work that takes a while (still being tried: lib/features.js, "panels"): its own web page, in a
// frame it cannot leave, standing over the writing field while the agent works. It is only looked at. The agent feeds it; the
// home keeps the newest feed, and this hands it into the frame. When the agent takes it down, or has been silent for half an
// hour, it is gone from here and its page is a file in the chat, as any.
//
//   import { liveView } from '../lib/live-view.js'
//   liveView(words, { sign, name, draw, beside })     // '' when the newest view of these words is over, or can't be shown
//
// words: the messages of a chat with one agent. beside(file, files): opens the page beside the chat.
import { get, post } from './api.js'
import { live } from './drawn.js'
import { tries } from './features.js'
import { colours } from './panel.js'
import { whose } from './parts.js'
import { html } from './view.js'
import { closes, load } from '../pages/canvas-live.js'

/** After this long without news the view is over, in ms. */
export const SILENT = 30 * 60_000
const EVERY = 2000, FRESH = 60_000
/** message id -> { n, url, none, fed, timer, sent } */
const runs = new Map()
let count = 0

const pageOf = (m) => (m.files ?? []).find((f) => f.id === m.shows?.view && /\.html?$/i.test(f.name)) ?? null
/** The newest message among these that shows a live view, or null. */
export const viewIn = (words) => { for (let i = words.length - 1; i >= 0; i--) { const m = words[i]; if (m.creature !== null && !m.gone && m.shows && pageOf(m)) return m } return null }
/** Whether the view of this message is over, by what its agent fed last. */
export const over = (m, fed, now = Date.now()) => { const f = fed && fed.at >= m.at ? fed : null; return !!f?.done || now - (f?.at ?? m.at) > SILENT }
const folded = (m) => sessionStorage.getItem(`lv-fold-${m.id}`) === '1'
const hand = (run) => {
  const f = document.querySelector(`.lvf[data-run="${run.n}"] > iframe`)
  if (!f?.contentWindow || !run.fed || run.fed.data == null) return
  f.contentWindow.postMessage({ evoflock: 'feed', data: run.fed.data }, '*'); run.sent = run.fed.n
}
async function ask(m, run, draw) {
  if (document.hidden) return
  let fed
  try { fed = (await get(`/chat/views/${m.creature}`)).fed } catch { return }
  if (runs.get(m.id) !== run) return
  const f = fed && fed.at >= m.at ? fed : null, was = run.fed
  run.fed = f; run.asked = true
  if (over(m, f)) { clearInterval(run.timer); return draw() }
  if (f && f.n !== run.sent) hand(run)
  // the word at the right end follows the news
  if (!was !== !f || (!!f && Date.now() - f.at < FRESH) !== run.fresh) draw()
}
async function start(m, draw) {
  const run = { n: ++count, url: '', none: false, fed: null, asked: false, sent: 0, fresh: false, timer: 0 }
  runs.set(m.id, run)
  await Promise.all([closes.ask(), ask(m, run, () => {})])
  if (!closes.in) run.none = true
  else try { run.url = `${(await post(`/chat/files/${m.shows.view}/live`, { with: m.files.filter((f) => f.id !== m.shows.view).map((f) => f.id) })).url}?${colours()}` } catch { run.none = true }
  if (!run.none) run.timer = setInterval(() => { if (!document.querySelector(`.lv[data-m="${m.id}"]`)) { clearInterval(run.timer); runs.delete(m.id); return } void ask(m, run, draw) }, EVERY)
  if (runs.get(m.id) === run) draw()
}
function framed(m, run, name) {
  queueMicrotask(() => {
    const box = document.querySelector(`.lvf[data-run="${run.n}"]`)
    if (!box || box.firstChild) return
    load(box, run.url, `Live view by ${name}`, () => box.isConnected, { key: `view:${m.shows.view}` })
    // a page that opens late, or again, draws from the newest news alone
    box.firstChild.addEventListener('load', () => hand(run))
  })
  return html`<div class="qpf lvf" key=${`run${run.n}`} data-run=${run.n} data-own style=${`height:${m.shows.tall}px`}></div>`
}

export function liveView(words, { sign = '', name, draw, beside }) {
  const m = tries('panels') ? viewIn(words) : null
  if (!m) return ''
  const run = runs.get(m.id)
  if (!run) { void start(m, draw); return '' }
  // where it can't be shown, and once it is over, its page is the file in the chat
  if (run.none || !run.url || !run.asked || over(m, run.fed)) return ''
  const shut = folded(m), fold = () => { if (shut) sessionStorage.removeItem(`lv-fold-${m.id}`); else sessionStorage.setItem(`lv-fold-${m.id}`, '1'); draw() }
  run.fresh = !!run.fed && Date.now() - run.fed.at < FRESH
  return html`<section class="k-up lv" key=${`lv${m.id}`} data-m=${m.id} aria-label=${`Live view by ${name}`}><div class="k-in">
${whose({ sign, name, from: 'live view, built for this work', right: run.fresh ? live('Live') : html`<span class="sm">${run.fed ? 'No news for a minute' : 'Waits for its first news'}</span>` })}
${shut ? '' : framed(m, run, name)}
<div class="qpb"><button type="button" class="btn xs" aria-expanded=${String(!shut)} onclick=${fold}>${shut ? 'Show it' : 'Fold'}</button><button type="button" class="btn xs" onclick=${() => beside?.(pageOf(m), m.files)}>Open beside the chat</button></div>
</div></section>`
}
