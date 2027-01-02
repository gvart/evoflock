// A page that a creature made, live, in a frame it cannot leave: for its canvas and for the web pages in its projects.

/** Can this browser close a page in? One of two frames may load a picture, the other has a list of allowed connections with
 *  nothing on it: only where that list is kept does the second one stay without. Asked once; `closes.in` is null until then. */
export const closes = { in: null, asked: null, ask() { return (closes.asked ??= canCloseIn().then((yes) => { closes.in = yes })) } }
function canCloseIn() {
  // the first version whose list also covers WebRTC and name lookups
  if (Number(/Chrom(?:e|ium)\/(\d+)/.exec(navigator.userAgent)?.[1] ?? 0) < 152) return Promise.resolve(false)
  const ask = (which) => new Promise((done) => {
    const f = frame()
    f.src = `/canvas/probe/${which}`; f.className = 'probe'; f.tabIndex = -1; f.setAttribute('aria-hidden', 'true')
    const end = (v) => { clearTimeout(t); removeEventListener('message', hear); f.remove(); done(v) }
    const hear = (e) => { if (e.source === f.contentWindow) end(e.data) }
    const t = setTimeout(end, 8000, null)
    addEventListener('message', hear)
    document.body.append(f)
  })
  return Promise.all([ask('off'), ask('on')]).then(([off, on]) => off === 'loaded' && on === 'blocked')
}
function frame() {
  const f = document.createElement('iframe')
  f.setAttribute('sandbox', 'allow-scripts'); f.setAttribute('allow', '')
  f.referrerPolicy = 'no-referrer'
  return f
}
// A page in a frame can stop the whole app where the browser gives the frame no process of its own (phones, some builds):
// its endless loop is then the app's. The frame can't be forced into another process, so the app remembers on this device
// which pages are open, and a page it did not come back from is not opened by itself the next time.
const OPEN = 'frame-open:', mine = new Set()
const mem = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v) } catch {} return null }
const marks = (on) => { for (const k of mine) mem(OPEN + k, on ? '1' : null) }
// leaving in the ordinary way takes the marks along: a stopped app runs none of this
addEventListener('pagehide', () => marks(false)); addEventListener('pageshow', () => marks(true))
document.addEventListener('visibilitychange', () => marks(document.visibilityState === 'visible'))
/** Did the app not come back from the page of this name the last time it was open on this device? */
export const stopped = (key) => !mine.has(key) && mem(OPEN + key) !== null
function watch(f, key) {
  mine.add(key); mem(OPEN + key, '1')
  const t = setInterval(() => { if (f.isConnected) return; clearInterval(t); mine.delete(key); mem(OPEN + key, null) }, 1000)
}
/** Puts the page at `url` into `box`, unless it is no longer wanted by then.
 *  With `o.key`, a name that lasts, a page that stopped the app last time waits for a press; `o.off` { label, act } adds a second way. */
export function load(box, url, title, wanted, o = {}) {
  const f = frame()
  f.title = title
  box.append(f)
  const go = () => {
    if (o.key) watch(f, o.key)
    // the page finds the frame at its full size from its first line on
    requestAnimationFrame(() => setTimeout(() => { if (wanted()) f.src = url }))
  }
  if (!o.key || !stopped(o.key)) return go()
  f.hidden = true
  const note = document.createElement('div'), p = document.createElement('p'), b = document.createElement('b'), acts = document.createElement('div')
  const button = (label, act) => { const x = document.createElement('button'); x.type = 'button'; x.className = 'btn xs'; x.textContent = label; x.onclick = act; acts.append(x) }
  note.className = 'k-stopd'; note.setAttribute('role', 'group'); note.setAttribute('aria-label', 'This page stopped the app last time')
  b.textContent = 'This page stopped the app last time.'
  p.append(b, ' The app did not come back from it, so it is not opened by itself. Its code runs closed in, but in this browser it can keep the app busy.')
  acts.className = 'k-acts'
  if (o.off) button(o.off.label, o.off.act)
  button('Open it anyway', () => { mem(OPEN + o.key, null); note.remove(); f.hidden = false; go() })
  if (o.off) acts.lastChild.after(document.createElement('span'))
  note.append(p, acts); box.append(note)
}
