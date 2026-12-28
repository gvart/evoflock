// Before somebody opens a page: the code of every page is loaded once the first one stands, and what the places in the menu show
// is asked for, one after the other. What a link leads to is asked for when the pointer rests on it.
//
// The house may be a small computer that is busy with its agents. So only one thing is asked at a time, with a pause after it
// that is longer the longer it took, never while a page is on its way, and nothing that costs the house much.
import { ASKS } from './ahead-list.js'
import { asked, knows } from './api.js'
import { loadWords, openRooms, chat } from './chat.js'
import { hiddenBy } from './features.js'
import { byId, chosen } from './house.js'
import { PAGES, read } from '../routes.js'

/** The places that are asked for without anybody pointing at them. */
const MENU = ['home', 'agents', 'work', 'needs', 'whiteboards', 'lab', 'house', 'app']
/** One whose life is over, or is only being born, has no answers of its own. */
function pathsOf(name, id) {
  const c = id === undefined || id === null ? chosen() : byId(id), lives = c?.alive && !c.birth
  return (ASKS[name] ?? []).filter((p) => lives || !p.includes(':c')).map((p) => p.replace(':c', c?.id))
}

const wait = (ms) => new Promise((r) => { setTimeout(r, ms) })
const idle = () => new Promise((r) => { if (window.requestIdleCallback) requestIdleCallback(r, { timeout: 1000 }); else setTimeout(r, 60) })
let begun = false
/** `busy()`: a page is on its way, or nobody is signed in. `style(page, mod)` brings the page's own styles. */
export async function loadAhead({ busy, style }) {
  if (begun || navigator.connection?.saveData) return
  begun = true
  const free = async () => { do await idle(); while ((busy() || document.hidden) && (await wait(300), true)) }
  // in the desktop app these files are its own; in a browser the house gives them, so they come one by one there too
  for (const p of PAGES.values()) { await free(); try { await style(p, (await p.load()).default) } catch { /* it is asked for again when it is opened */ } }
  const one = async (fn) => { await free(); const t = performance.now(); await fn().catch(() => {}); await wait(Math.max(100, 2 * (performance.now() - t))) }
  for (const name of MENU) if (!hiddenBy(name)) for (const p of pathsOf(name)) if (!knows(p, 60_000)) await one(() => asked(p))
  // the rooms that were spoken in last
  if (!hiddenBy('talk')) for (const r of openRooms().sort((a, b) => (b.last?.at ?? 0) - (a.last?.at ?? 0)).slice(0, 3)) if (!chat.words.has(r.id)) await one(() => loadWords(r.id))
}

const REST = 80, AGAIN = 10_000, pointed = new Map()
let resting = 0
function ask(a) {
  const to = read(a.getAttribute('href')), key = a.getAttribute('href')
  if (!to?.page || to.sub.length || hiddenBy(to.page.name) || performance.now() - (pointed.get(key) ?? -AGAIN) < AGAIN) return
  pointed.set(key, performance.now())
  for (const p of pathsOf(to.page.name, to.id)) if (!knows(p, AGAIN)) void asked(p).catch(() => {})
}
/** Asks for what a link leads to when the pointer rests on it, or when it is pressed. */
export function watchLinks(ready) {
  const link = (e) => (ready() ? e.target.closest?.('a[href^="#/"]') : null)
  document.addEventListener('pointerover', (e) => { clearTimeout(resting); const a = link(e); if (a && e.pointerType === 'mouse') resting = setTimeout(() => ask(a), REST) })
  document.addEventListener('pointerdown', (e) => { const a = link(e); if (a) { clearTimeout(resting); ask(a) } })
}
