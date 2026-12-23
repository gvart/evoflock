// Canvas: the page it made for itself. A still picture of it; and the page itself, live, in a frame it cannot leave,
// only after a click and only in a browser that is known to close it in.
import { $, el, clock, getJson, getScope, postJson, scoped, when } from './util.js'
import { S } from './app.js'

let data = null, of = null, picked = null, run = 0
const pictureUrl = (v) => scoped(`/api/canvas/picture?version=${v.id}`)
const chosen = () => data?.versions.find((v) => v.id === picked) ?? data?.versions[0]
const time = (v) => when(v.at, S.now?.at ?? Date.now())

/** Can this browser close a page in? One of two frames may load a picture, the other has a list of allowed connections with
 *  nothing on it: only where that list is kept does the second one stay without. */
let closesIn = null
function canCloseIn() {
  // the first version whose list also covers WebRTC and name lookups
  if (Number(/Chrom(?:e|ium)\/(\d+)/.exec(navigator.userAgent)?.[1] ?? 0) < 152) return Promise.resolve(false)
  const ask = (which) => new Promise((resolve) => {
    const f = frame(`/canvas/probe/${which}`)
    f.className = 'cv-probe'
    f.setAttribute('aria-hidden', 'true')
    f.tabIndex = -1
    const end = (v) => { clearTimeout(t); removeEventListener('message', hear); f.remove(); resolve(v) }
    const hear = (e) => { if (e.source === f.contentWindow) end(e.data) }
    const t = setTimeout(end, 8000, null)
    addEventListener('message', hear)
    document.body.append(f)
  })
  return Promise.all([ask('off'), ask('on')]).then(([off, on]) => off === 'loaded' && on === 'blocked')
}
function frame(src) {
  const f = el('iframe')
  f.setAttribute('sandbox', 'allow-scripts')
  f.setAttribute('allow', '')
  f.referrerPolicy = 'no-referrer'
  if (src) f.src = src
  return f
}

export async function showCanvas() {
  if (of !== getScope()) { stopCanvas(); data = null; picked = null; of = getScope(); $('cv-body').hidden = $('cv-empty').hidden = true }
  const me = of
  let next, off = ''
  try { next = await getJson('/api/canvas') } catch (err) {
    if (String(err.message) === 'login required') return
    off = / 404$/.test(err.message) ? "Its canvas can't be shown yet: the program on its computer is older than this one." : "Its canvas can't be read right now."
  }
  if (me !== getScope()) return
  $('cv-off').textContent = off
  $('cv-off').hidden = !off
  if (off || JSON.stringify(next) === JSON.stringify(data)) return
  data = next
  draw()
  if (!data.versions.length || closesIn !== null) return
  closesIn = false
  closesIn = await canCloseIn()
  $('cv-run').hidden = !closesIn
  $('cv-no').hidden = closesIn
}

function draw() {
  const v = chosen()
  $('cv-empty').hidden = Boolean(v)
  $('cv-body').hidden = !v
  if (!v) return
  const newest = v === data.versions[0]
  $('cv-when').textContent = `${newest ? '' : 'An earlier one · '}${time(v)}`
  $('cv-gone').hidden = !(newest && data.none)
  $('cv-img').hidden = !v.picture
  if (v.picture) $('cv-img').src = pictureUrl(v)
  $('cv-nopic').hidden = Boolean(v.picture)
  $('cv-nopic').textContent = v.picture === false ? 'There is no picture of this one: the page is empty, or it did not come to an end.'
    : data.noBrowser ? 'There is no picture: the computer it lives on has no browser to make one with.'
      : newest ? 'Its picture is not made yet.' : 'No picture was made of this one.'
  $('cv-left').hidden = !v.left
  $('cv-left').textContent = v.left ? `Left out here, too large or with a name that is never shown: ${v.left.join(', ')}` : ''
  $('cv-earlier').hidden = data.versions.length < 2
  $('cv-row').replaceChildren(...data.versions.map((x) => {
    const li = el('li')
    const b = el('button', 'cv-small')
    b.type = 'button'
    b.dataset.version = x.id
    b.setAttribute('aria-pressed', String(x === v))
    if (x.picture) { const i = el('img'); i.alt = ''; i.loading = 'lazy'; i.src = pictureUrl(x); b.append(i) } else b.append(el('span', 'cv-blank', 'no picture'))
    b.append(el('span', 'small', time(x)))
    b.addEventListener('click', () => { stopCanvas(); picked = x === data.versions[0] ? null : x.id; draw(); $('cv-row').querySelector('[aria-pressed="true"]').focus() })
    li.append(b)
    return li
  }))
}

async function start() {
  const me = ++run
  const v = chosen()
  $('cv-msg').textContent = ''
  $('cv-run').disabled = true
  const r = await postJson(`/api/canvas/live?version=${v.id}`, {}).catch(() => ({ ok: false }))
  $('cv-run').disabled = false
  if (me !== run) return
  if (!r.ok) { $('cv-msg').textContent = "It can't be run right now."; return }
  const f = frame()
  f.title = 'Its canvas, running'
  $('cv-frame').replaceChildren(f)
  $('cv-live').hidden = false
  $('cv-still').hidden = true
  $('cv-stop').focus()
  // the page finds the frame at its full size from its first line on
  requestAnimationFrame(() => setTimeout(() => { if (me === run) f.src = r.url }))
}
/** Ends what runs. Nothing but a click starts it again. */
export function stopCanvas() {
  run++
  if (!$('cv-frame').firstChild) return
  if (document.fullscreenElement) document.exitFullscreen()
  $('cv-frame').replaceChildren()
  $('cv-live').hidden = true
  $('cv-still').hidden = false
}

/** The small picture on Now, only when there is one. */
export function renderCanvasNow(n) {
  $('now-canvas').hidden = !n.canvas
  if (!n.canvas) return
  $('nc-img').src = pictureUrl(n.canvas)
  $('nc-meta').textContent = `As it was at ${clock(n.canvas.at)}`
}

export function initCanvas() {
  $('cv-run').addEventListener('click', start)
  $('cv-stop').addEventListener('click', async () => {
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {}) // leaving it takes the focus away
    stopCanvas()
    $('cv-run').focus()
  })
  $('cv-full').addEventListener('click', () => { if (document.fullscreenElement) document.exitFullscreen(); else $('cv-live').requestFullscreen().catch(() => {}) })
  document.addEventListener('fullscreenchange', () => { $('cv-full').textContent = document.fullscreenElement ? 'Leave full screen' : 'Full screen' })
  addEventListener('pagehide', stopCanvas)
}
