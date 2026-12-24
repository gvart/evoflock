// The page it made for itself: a still picture of it, and the page itself, live, in a frame it cannot leave, only after a
// press and only in a browser that is known to close it in.
import { of } from '../lib/api.js'
import { house, nameOf } from '../lib/house.js'
import { band } from '../lib/parts.js'
import { clock, DAY, midnight, weekday, when } from '../lib/time.js'
import { icon, isPhone, say } from '../lib/ui.js'
import { html } from '../lib/view.js'
import { some, tabs } from './story-parts.js'

const versions = (cx) => cx.data?.versions ?? []
const chosen = (cx) => versions(cx).find((v) => v.id === cx.sub[0]) ?? versions(cx)[0] ?? null
const picture = (cx, v) => of(cx.id).url(`/canvas/picture?version=${v.id}`)

/** Can this browser close a page in? One of two frames may load a picture, the other has a list of allowed connections with
 *  nothing on it: only where that list is kept does the second one stay without. Asked once. */
let closesIn = null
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

let run = 0, page = null
async function start(cx) {
  const v = chosen(cx), me = ++run
  cx.set({ busy: true })
  let r = null
  try { r = await of(cx.id).post(`/canvas/live?version=${v.id}`) } catch { /* said below */ }
  if (me !== run) return
  if (!r) { cx.set({ busy: false }); say('It can’t be run right now.', { bad: true }); return }
  cx.state.live = { id: v.id, url: r.url, n: me }
  cx.set({ busy: false })
  document.getElementById('cvstop')?.focus()
}
/** Ends what runs. Nothing but a press starts it again. */
function stop(cx, focus) {
  run++
  cx.state.busy = false
  if (!cx.state.live) return
  cx.el.querySelector('.lv')?.replaceChildren()
  cx.set({ live: null })
  if (focus) document.getElementById('cvrun')?.focus()
}
const hide = () => { if (page) stop(page) }
/** The other picture; Back leads out of the page, not through every one that was looked at. */
const show = (cx, v) => { stop(cx); location.replace(cx.href('canvas', v === versions(cx)[0] ? {} : { sub: v.id })) }
const day = (ms) => (midnight(Date.now()) - midnight(ms) < DAY * 7 ? (midnight(ms) === midnight(Date.now()) ? `Today, ${clock(ms)}` : `${weekday(ms)}, ${clock(ms)}`) : `${when(ms)}, ${clock(ms)}`)

function noPicture(cx, v) {
  if (v.picture === false) return 'No picture could be made of this one.'
  if (cx.data.noBrowser) return 'There is no picture: the computer it lives on has no browser to make one with.'
  return v === versions(cx)[0] && !cx.data.ended ? 'Its picture isn’t made yet.' : 'No picture was made of this one.'
}
function main(cx, v) {
  const l = versions(cx), i = l.indexOf(v), live = cx.state.live?.id === v.id ? cx.state.live : null, name = nameOf(cx.creature)
  return html`<section class="cvm" style=${`--b:${live ? 'var(--ok)' : 'var(--edge)'}`} aria-label="The page"><div class="cvb">${live
    ? html`<span class="w"><b class="on">Live</b><span class="sm"> · closed in: it can’t reach the network or this app</span></span><button id="cvstop" type="button" class="btn red" onpointerdown=${() => stop(cx, true)} onclick=${() => stop(cx, true)}>Stop</button>`
    : html`${l.length > 1 ? html`<button type="button" class="btn ar" aria-label="Older one" ?disabled=${i === l.length - 1} onclick=${() => show(cx, l[i + 1])}>${icon('back')}</button><button type="button" class="btn ar" aria-label="Newer one" ?disabled=${i === 0} onclick=${() => show(cx, l[i - 1])}>${icon('next')}</button>` : ''}<span class="w">${day(v.at)}<span class="sm">${v.picture ? ' · a picture, it doesn’t move' : ''}</span></span>${closesIn ? html`<button id="cvrun" type="button" class="btn pri" ?disabled=${!!cx.state.busy} onclick=${() => start(cx)}>Run it live</button>` : ''}`}</div>
<div class="cvw">${live ? html`<div data-own class="lv" key=${`live${live.n}`}></div>` : v.picture ? html`<img key=${v.id} alt=${`The page ${name} made, as it was ${day(v.at)}`} src=${picture(cx, v)}>` : html`<p class="no">${noPicture(cx, v)}</p>`}</div>
${v.left?.length ? html`<p class="sm">Left out here, too large or with a name that is never shown: ${v.left.join(', ')}</p>` : ''}${i === 0 && cx.data.none ? html`<p class="sm">${name} has taken its page away since. This is how it was last.</p>` : ''}</section>`
}
function side(cx, v) {
  const l = versions(cx)
  return html`<aside class="cvs"><h2 class="lab">As it was · ${some(l.length, 'page')}</h2>${l.length > 1 ? html`<ol class="scr">${l.map((x) => html`<li key=${x.id}><button type="button" class="cvt" aria-pressed=${String(x === v)} onclick=${() => show(cx, x)}>${x.picture ? html`<span class="pic"><img alt="" loading="lazy" src=${picture(cx, x)}></span>` : html`<span class="pic none0">no picture</span>`}<span>${day(x.at)}</span></button></li>`)}</ol>` : ''}${house.now?.creature?.alive === false || cx.data.ended ? '' : html`<p class="sm">A change shows some minutes after a wake.</p>`}${closesIn === false ? html`<p class="sm">It can run live in Chrome and Edge 152 or newer. This browser shows the picture.</p>` : ''}</aside>`
}

export default {
  css: true, every: 30_000,
  async load(cx) {
    const d = await of(cx.id).get('/canvas', cx.signal)
    if (d.versions.length && closesIn === null) void canCloseIn().then((yes) => { closesIn = yes; cx.draw() })
    return d
  },
  enter(cx) { page = cx; addEventListener('pagehide', hide) },
  leave(cx) { stop(cx); page = null; removeEventListener('pagehide', hide) },
  turn(cx) { stop(cx) },
  drawn(cx) {
    const box = cx.el.querySelector('.lv'), live = cx.state.live
    if (!box || !live || box.firstChild) return
    const f = frame()
    f.title = 'Its page, running'
    box.append(f)
    // the page finds the frame at its full size from its first line on
    requestAnimationFrame(() => setTimeout(() => { if (cx.state.live === live) f.src = live.url }))
  },
  view(cx) {
    if (!cx.data) return ''
    const v = chosen(cx), name = nameOf(cx.creature), phone = isPhone()
    const head = band({ title: 'Its canvas', line: 'A page of its own. It can put anything here, or nothing.', who: cx.creature, right: tabs(cx, 'canvas') })
    if (!v) return html`${head}<div class="mainx"><section class="std cve"><h2>${cx.data.none ? 'There is no page here that can be shown' : 'It hasn’t put anything here yet'}</h2><p>${cx.data.none ? `${name} has a folder for it, but no page in it that can be opened.` : `${name} knows it has this page. Nobody told it what the page is for.`}</p></section></div>`
    return html`${head}<div class=${`mainx${phone ? '' : ' cvx'}`}><div class="cvg">${main(cx, v)}${side(cx, v)}</div></div>`
  },
}
