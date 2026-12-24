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
/** Puts the page at `url` into `box`, unless it is no longer wanted by then. */
export function load(box, url, title, wanted) {
  const f = frame()
  f.title = title
  box.append(f)
  // the page finds the frame at its full size from its first line on
  requestAnimationFrame(() => setTimeout(() => { if (wanted()) f.src = url }))
}
