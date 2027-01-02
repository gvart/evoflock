// What came with a message, inside it: pictures that open large, films and sounds that play, texts that open beside the chat.
import { agentCard, isAgentFile } from './agent-card.js'
import { isTeamFile, teamCard } from './team-card.js'
import { isLookFile, lookCard } from './look-card.js'
import { isPage, isText, openText } from './artifact.js'
import { changed, fileUrl, onChat } from './chat.js'
import { textCard } from './rich.js'
import { ahead, had, whole, whyNot } from './sounds.js'
import { date } from './time.js'
import { dialog, icon, say, slider } from './ui.js'
import { html } from './view.js'

/** One that the person erased is none of them any more: only its name is left. */
export const sort = (f) => (!f.type || f.erased ? 'file' : f.type.startsWith('image/') ? 'pic' : f.type.startsWith('audio/') ? 'snd' : f.type.startsWith('video/') ? 'film' : 'file')
export const weight = (b) => (b < 1000 ? `${b} bytes` : b < 1e6 ? `${Math.round(b / 1000)} kB` : `${(b / 1e6).toFixed(1)} MB`)

/** file id -> what is known of a picture since it was drawn: `wide` and `tall`, or `bad` when it can't be shown; `n`: how often it was asked for again. */
const seen = new Map(), AGAIN = 6
export const seenOf = (f) => { if (!seen.has(f.id)) seen.set(f.id, { n: 0 }); return seen.get(f.id) }
/** Something did not load. It is broken only when it fails again while the home has it: the home may have been away just then, and it
 *  is asked for again when it is. */
export async function lost(f, p = seenOf(f)) {
  const s = await fetch(fileUrl(f.id), { headers: { range: 'bytes=0-0' } }).then((r) => (r.ok ? 'there' : r.status === 404 ? 'gone' : 'away'), () => 'away')
  if (s === 'gone' || (s === 'there' && p.twice)) { p.bad = true; return changed() }
  if (s === 'there') { p.twice = true; p.n++; return changed() }
  if (p.n < AGAIN) setTimeout(() => { p.n++; changed() }, 2000 * 2 ** p.n)
}
export const srcOf = (f, p = seenOf(f)) => `${fileUrl(f.id)}${p.n ? `?again=${p.n}` : ''}`

/** Pictures large, over the page; the arrows go on to the next one. */
export function look(l, at) {
  let i = at, full = false
  return dialog({ label: 'Pictures', wide: true, view: (close, draw) => {
    const f = l[i], p = seenOf(f), go = (d) => { i = (i + d + l.length) % l.length; full = false; draw() }
    // one larger than the room it has opens in its own size, to be read: a long screenshot is a thin strip otherwise
    const size = (e, b) => { const g = b.firstElementChild, r = b.getBoundingClientRect(), k = Math.min(r.width / g.naturalWidth, r.height / g.naturalHeight); if (!full && !(k < 0.99)) return; const x = (e.clientX - r.left) / r.width, y = e.clientY ? (e.clientY - r.top) / r.height : 0; full = !full; draw(); const w = b.closest('.lbp').querySelector('.lbv'); if (full) { w.scrollLeft = (w.scrollWidth - w.clientWidth) * x; w.scrollTop = (w.scrollHeight - w.clientHeight) * y } }
    const large = p.wide > 700 || p.tall > 500
    return html`<div class="lbx" tabindex="0" data-safe role="group" aria-label=${`${f.name}${l.length > 1 ? `, ${i + 1} of ${l.length}` : ''}`} onkeydown=${(e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d && l.length > 1) { e.preventDefault(); go(d) } }}><header><b class="el">${f.name}</b><span class="sm">${l.length > 1 ? `${i + 1} of ${l.length}` : ''}</span><a class="rnd" href=${fileUrl(f.id)} download=${f.name} aria-label="Save it" data-tip="Save it">${icon('save', 20)}</a><button type="button" class="rnd" aria-label="Close" onclick=${() => close()}>${icon('close', 20)}</button></header><div class="lbp">${l.length > 1 ? html`<button type="button" class="rnd" aria-label="The one before" onclick=${() => go(-1)}>${icon('back', 24)}</button>` : ''}<div class=${`lbv${full ? ' lbf' : ''}`} key=${f.id}><button type="button" class=${large ? 'lrg' : ''} aria-label=${full ? 'Show all of it' : 'Show it in its own size'} ?disabled=${!large} onclick=${size}><img src=${srcOf(f, p)} alt=${f.name} onload=${(e, g) => { p.wide = g.naturalWidth; p.tall = g.naturalHeight; draw() }}></button></div>${l.length > 1 ? html`<button type="button" class="rnd" aria-label="Next picture" onclick=${() => go(1)}>${icon('next', 24)}</button>` : ''}</div></div>`
  } })
}
const SHOWN = 4
/** One picture alone has its own shape: a small one its size, a long one its upper part. */
const MOST_W = 360, MOST_H = 360, LEAST = 120
function own({ wide: w, tall: h }) {
  const k = Math.min(1, MOST_W / w, MOST_H / h), a = Math.round(w * k), b = Math.round(h * k)
  if (w <= 200 && h <= 200) return { cls: ' mpo mps', style: `--w:${Math.max(a, 44)}px;--r:${Math.max(a, 44)} / ${Math.max(b, 44)}` }
  return { cls: ' mpo', style: `--w:${Math.max(a, LEAST)}px;--r:${Math.max(a, LEAST)} / ${Math.max(b, 60)}` }
}
function pictures(l) {
  const one = l.length === 1 && seenOf(l[0]).wide ? own(seenOf(l[0])) : null
  const few = l.slice(0, SHOWN), rest = l.length - few.length
  return html`<div class=${`mpx n${few.length}${one ? one.cls : ''}`} style=${one ? one.style : null} key="pics">${few.map((f, i) => html`<button type="button" key=${f.id} aria-label=${`Open ${f.name} large`} onclick=${() => look(l, i)}><img src=${srcOf(f, seenOf(f))} alt=${f.name} loading="lazy" onload=${(e, g) => { const p = seenOf(f); if (p.wide) return; p.wide = g.naturalWidth || 300; p.tall = g.naturalHeight || 200; if (l.length === 1) changed() }} onerror=${() => void lost(f, seenOf(f))}>${rest && i === SHOWN - 1 ? html`<span>+${rest}</span>` : ''}</button>`)}</div>`
}

const long = (s) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : ''), sounds = new Map()
function sound(f) {
  const p = sounds.get(f.id) ?? { on: false, at: 0, long: NaN, asked: false, wants: null }, src = fileUrl(f.id), o = { size: f.size, draw: changed }
  sounds.set(f.id, p)
  ahead(src, o)
  const s = had(src), ready = s?.state === 'ready', waits = p.wants && s?.state === 'loading'
  // what a browser recorded doesn't say how long it is: that is known once its end was looked for
  const length = (a) => { if (a.duration === Infinity && !p.asked) { p.asked = true; p.seeks = true; a.currentTime = 1e7 } else if (Number.isFinite(a.duration)) { p.long = a.duration; if (p.seeks) { p.seeks = false; a.currentTime = 0 } changed() } }
  const play = (a) => a.play().catch((err) => { const why = whyNot(err); if (why) say(why, { bad: true }) })
  async function press(b) {
    const a = b.closest('.lsn').querySelector('audio')
    if (ready) return void (a.paused ? play(a) : a.pause())
    // a second press while it comes: not wanted any more
    if (waits) { p.wants = null; return changed() }
    const mine = p.wants = {}
    const got = whole(src, o)
    changed()
    await got.done
    if (p.wants !== mine) return
    p.wants = null
    if (got.state === 'failed') return say(got.why, { bad: true })
    // drawn anew it has what to play; where it is gone from the page meanwhile, nothing begins
    changed()
    await new Promise((r) => { setTimeout(r, 50) })
    if (a.isConnected && a.src) play(a)
  }
  return html`<div class="lsn" key=${f.id}><audio src=${ready ? s.url : null} data-id=${f.id} preload="metadata" onplay=${() => { p.on = true; changed() }} onpause=${() => { p.on = false; changed() }} onloadedmetadata=${(e, a) => length(a)} ondurationchange=${(e, a) => length(a)} onended=${(e, a) => { a.currentTime = 0; p.at = 0; changed() }} ontimeupdate=${(e, a) => { if (!p.seeks) { p.at = a.currentTime; changed() } }}></audio><button type="button" class=${`pbt${waits ? ' wt' : ''}`} style=${waits ? `--p:${Math.round(s.part * 100)}%` : null} aria-label=${`${p.on || waits ? 'Stop' : 'Play'} ${f.name}`} onclick=${(e, b) => void press(b)}>${icon(p.on ? 'pause' : 'play', 20, 2)}</button><span><b class="el">${/^voice-/.test(f.name) ? 'Said aloud' : f.name}</b>${ready && Number.isFinite(p.long) ? slider({ value: Math.round(p.at * 10) / 10, max: Math.max(0.1, p.long), step: 0.1, label: 'Where in the sound', says: long(p.at) || '0:00', oninput: (v) => { document.querySelectorAll(`.lsn audio[data-id="${f.id}"]`).forEach((a) => { a.currentTime = v }) } }) : ''}</span><span class="sm">${waits ? `Loading ${Math.round(s.part * 100)}%` : p.at ? `${long(p.at)} of ${long(p.long)}` : long(p.long) || weight(f.size)}</span><a class="rnd" href=${src} download=${f.name} aria-label=${`Save ${f.name}`} data-tip="Save it">${icon('save', 18)}</a></div>`
}
// A film with the app's own buttons: the same on every computer, where a browser draws its own differently.
const films = new Map(), filmOf = (f) => { if (!films.has(f.id)) films.set(f.id, { on: false, at: 0, long: NaN, rate: 1, still: false, n: 0 }); return films.get(f.id) }, RATES = [1, 1.5, 2]
const DRAWN = { on10: 'M16 10a6 6 0 1 1-2-4.5M16 3.5v3h-3', back10: 'M4 10a6 6 0 1 0 2-4.5M4 3.5v3h3', loud: 'M3.5 8v4h3l4 3.5v-11L6.5 8zM13.5 7.5a3.5 3.5 0 0 1 0 5M15.5 5.5a6.5 6.5 0 0 1 0 9', still: 'M3.5 8v4h3l4 3.5v-11L6.5 8zM13.5 8l4 4M17.5 8l-4 4', small: 'M3 5h14v10H3zM10 10h5v3.5h-5z', whole: 'M4 8V4h4M16 8V4h-4M4 12v4h4M16 12v4h-4', go: 'M6.5 4.2v11.6L16 10z', halt: 'M6.5 4.5v11M13.5 4.5v11' }
function film(f) {
  const p = filmOf(f), src = srcOf(f, p), up = p.tall > p.wide
  const of = (el) => el.closest('.vpl').querySelector('video')
  const press = (v) => { if (v.paused) v.play().catch((err) => { const why = whyNot(err); if (why) say(why, { bad: true }) }); else v.pause() }
  const to = (v, s) => { v.currentTime = Math.max(0, Math.min(Number.isFinite(v.duration) ? v.duration : s, s)); p.at = v.currentTime; changed() }
  const keys = (e, el) => { const v = of(el), d = { ArrowLeft: -5, ArrowRight: 5 }[e.key]; if (e.target.tagName === 'INPUT') return; if (d) { e.preventDefault(); to(v, v.currentTime + d) } else if (e.key === 'k' || (e.key === ' ' && e.target === el)) { e.preventDefault(); press(v) } }
  const btn = (name, label, act, tip = label) => html`<button type="button" class="vpb" aria-label=${label} data-tip=${tip} onclick=${(e, b) => act(of(b), b)}>${icon(DRAWN[name], 18)}</button>`
  const big = (v, b) => { const w = b.closest('.vpl'); if (document.fullscreenElement === w) void document.exitFullscreen(); else void w.requestFullscreen?.().catch(() => {}) }
  const small = (v) => { if (document.pictureInPictureElement === v) void document.exitPictureInPicture(); else void v.requestPictureInPicture?.().catch(() => {}) }
  return html`<div class=${`vpl${up ? ' vpu' : ''}${p.on ? ' on' : p.at ? '' : ' new'}`} style=${up ? `--r:${Math.max(p.wide / p.tall, 9 / 16)}` : null} key=${f.id} tabindex="0" data-safe role="group" aria-label=${`Film ${f.name}`} onkeydown=${keys}><video src=${src} playsinline preload="metadata" aria-label=${f.name} onplay=${() => { p.on = true; changed() }} onpause=${() => { p.on = false; changed() }} onerror=${(e, v) => { p.on = false; if (v.error?.code === 3) { p.bad = true; changed() } else void lost(f, p) }} onloadedmetadata=${(e, v) => { p.long = v.duration; p.wide = v.videoWidth; p.tall = v.videoHeight; v.playbackRate = p.rate; v.muted = p.still; changed() }} ondurationchange=${(e, v) => { p.long = v.duration; changed() }} ontimeupdate=${(e, v) => { p.at = v.currentTime; changed() }} onended=${() => { p.on = false; changed() }} onclick=${(e, v) => press(v)}></video><div class="vpt" aria-hidden="true"><b class="el">${f.name}</b><span>${weight(f.size)}</span></div>${p.on ? '' : html`<button type="button" class="vpo" key="o" tabindex="-1" aria-hidden="true" onclick=${(e, b) => press(of(b))}>${icon(DRAWN.go, 24)}</button>`}<div class="vpc" key="c">${slider({ value: Math.round(p.at * 10) / 10, max: Math.max(0.1, Number.isFinite(p.long) ? p.long : 0.1), step: 0.1, label: 'Where in the film', says: long(p.at) || '0:00', oninput: (v) => { document.querySelectorAll('.vpl video').forEach((el) => { if (el.getAttribute('src') === src) { el.currentTime = v; p.at = v } }); changed() } })}<div class="vpr">${btn(p.on ? 'halt' : 'go', `${p.on ? 'Pause' : 'Play'} ${f.name}`, press, p.on ? 'Pause' : 'Play')}${btn('back10', 'Back 10 seconds', (v) => to(v, v.currentTime - 10))}${btn('on10', 'On 10 seconds', (v) => to(v, v.currentTime + 10))}<span class="vpn">${long(p.at) || '0:00'}${Number.isFinite(p.long) ? html` <i>/ ${long(p.long)}</i>` : ''}</span><span class="gap"></span><button type="button" class="vpb vps" aria-label=${`Speed ${p.rate} times`} data-tip="Speed" onclick=${(e, b) => { p.rate = RATES[(RATES.indexOf(p.rate) + 1) % RATES.length]; of(b).playbackRate = p.rate; changed() }}>${p.rate}×</button>${btn(p.still ? 'still' : 'loud', p.still ? 'Sound on' : 'Sound off', (v) => { p.still = !p.still; v.muted = p.still; changed() })}${document.pictureInPictureEnabled ? btn('small', 'Small window', small) : ''}<a class="vpb" href=${src} download=${f.name} aria-label=${`Save ${f.name}`} data-tip="Save it">${icon('save', 18)}</a>${btn('whole', 'Whole screen', big)}</div></div></div>`
}
/** What is known of a film since it was drawn: `long` in seconds, `wide` and `tall`; `bad` when it can't be played. */
export const factsOf = (f) => films.get(f.id) ?? null
/** Whether a file can be read, seen or heard here; any other can only be saved. */
export const opens = (f) => !f.erased && (sort(f) !== 'file' || isText(f.name))
/** Opens one over the page. `among`: the files it stands with, so that the arrows go on to the other pictures. */
export async function openFile(f, among = [f]) {
  if (f.erased) return void say(`${f.name} was erased.`)
  const kind = sort(f), pics = among.filter((x) => sort(x) === 'pic')
  if (kind === 'file') return openText({ name: f.name, url: fileUrl(f.id), live: liveOf(f, among) })
  if (kind === 'pic') return look(pics, pics.indexOf(f))
  let off = null
  const shut = dialog({ label: f.name, wide: true, view: (close, again) => { off ??= onChat(again); return html`<h2 class="dlh">${f.name}</h2>${media([f])}<div class="dlb"><a class="btn" href=${fileUrl(f.id)} download=${f.name}>Save it</a><button type="button" class="btn pri" onclick=${() => close()}>Close</button></div>` } })
  await shut
  off?.()
}
/** A file by its name, to press: it opens here where it can, else it is saved. */
export const fileLink = (f, inside, { among, cls = '' } = {}) => (f.erased ? html`<span class=${cls} title="Erased">${inside}</span>` : opens(f) ? html`<button type="button" class=${`fop ${cls}`} aria-label=${`Open ${f.name}`} onclick=${() => void openFile(f, among)}>${inside}</button>` : html`<a class=${cls} href=${fileUrl(f.id)} download=${f.name} aria-label=${`Save ${f.name}`}>${inside}</a>`)
/** What it takes to run a web page that was sent: itself, and what came with it, which it may load. */
const liveOf = (f, among) => (isPage(f.name) ? { id: f.id, with: among.filter((x) => x !== f).map((x) => x.id) } : null)
/** One file that is neither seen nor heard. */
const plain = (f, among = [], why = '') => (isText(f.name) ? textCard({ name: f.name, url: fileUrl(f.id), line: weight(f.size), live: liveOf(f, among) })
  : html`<a class="mcd" href=${fileUrl(f.id)} download=${f.name} aria-label=${`Save ${f.name}`}><span class="mci" aria-hidden="true">${icon('file', 22)}</span><span><b class="el">${f.name}</b><small>${why || weight(f.size)}, Save it</small></span></a>`)
/** One that was erased keeps its place. */
const erased = (f) => html`<span class="mcd mcg"><span class="mci" aria-hidden="true">${icon('file', 22)}</span><span><b class="el">${f.name}</b><small>You erased it on ${date(f.erased)}, ${weight(f.size)}</small></span></span>`
const card = (f, among) => (f.erased ? erased(f) : isAgentFile(f) ? agentCard(f, plain(f)) : isTeamFile(f) ? teamCard(f, plain(f), among) : isLookFile(f) ? lookCard(f, plain(f)) : plain(f, among))
export function media(files) {
  if (!files.length) return ''
  // what can't be shown or played here is a file to save
  const bad = files.filter((f) => (sort(f) === 'pic' ? seenOf(f).bad : sort(f) === 'film' && filmOf(f).bad)), by = (k) => files.filter((f) => sort(f) === k && !bad.includes(f)), pics = by('pic')
  return html`<div class="mda" key="media">${pics.length ? pictures(pics) : ''}${by('film').map(film)}${by('snd').map(sound)}${bad.length || by('file').length ? html`<div class="mfs" key="docs">${[...bad, ...by('file')].map((f) => html`<span class="mcw" key=${f.id}>${bad.includes(f) ? plain(f, files, sort(f) === 'film' ? 'Can\u2019t be played here' : 'Can\u2019t be shown here') : card(f, files)}</span>`)}</div>` : ''}</div>`
}
