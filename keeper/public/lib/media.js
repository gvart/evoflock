// What came with a message, inside it: pictures that open large, films and sounds that play, texts that open beside the chat.
import { isText } from './artifact.js'
import { changed, fileUrl } from './chat.js'
import { textCard } from './rich.js'
import { dialog, icon, say, slider } from './ui.js'
import { html } from './view.js'

export const sort = (f) => (f.type.startsWith('image/') ? 'pic' : f.type.startsWith('audio/') ? 'snd' : f.type.startsWith('video/') ? 'film' : 'file')
export const weight = (b) => (b < 1000 ? `${b} bytes` : b < 1e6 ? `${Math.round(b / 1000)} kB` : `${(b / 1e6).toFixed(1)} MB`)

/** Pictures large, over the page; the arrows go on to the next one. */
export function look(l, at) {
  let i = at
  return dialog({ label: 'Pictures', wide: true, view: (close, draw) => {
    const f = l[i], go = (d) => { i = (i + d + l.length) % l.length; draw() }
    return html`<div class="lbx" tabindex="0" data-safe role="group" aria-label=${`${f.name}${l.length > 1 ? `, ${i + 1} of ${l.length}` : ''}`} onkeydown=${(e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d && l.length > 1) { e.preventDefault(); go(d) } }}><header><b class="el">${f.name}</b><span class="sm">${l.length > 1 ? `${i + 1} of ${l.length}` : ''}</span><a class="rnd" href=${fileUrl(f.id)} download=${f.name} aria-label="Save it" data-tip="Save it">${icon('save', 20)}</a><button type="button" class="rnd" aria-label="Close" onclick=${() => close()}>${icon('close', 20)}</button></header><div class="lbp">${l.length > 1 ? html`<button type="button" class="rnd" aria-label="The one before" onclick=${() => go(-1)}>${icon('back', 24)}</button>` : ''}<img src=${fileUrl(f.id)} alt=${f.name}>${l.length > 1 ? html`<button type="button" class="rnd" aria-label="Next picture" onclick=${() => go(1)}>${icon('next', 24)}</button>` : ''}</div></div>`
  } })
}
const SHOWN = 4
function pictures(l) {
  const few = l.slice(0, SHOWN), rest = l.length - few.length
  return html`<div class=${`mpx n${few.length}`} key="pics">${few.map((f, i) => html`<button type="button" key=${f.id} aria-label=${`Open ${f.name} large`} onclick=${() => look(l, i)}><img src=${fileUrl(f.id)} alt=${f.name} loading="lazy">${rest && i === SHOWN - 1 ? html`<span>+${rest}</span>` : ''}</button>`)}</div>`
}

const long = (s) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : ''), sounds = new Map()
function sound(f) {
  const p = sounds.get(f.id) ?? { on: false, at: 0, long: NaN, asked: false }, near = (b) => b.closest('.lsn').querySelector('audio')
  sounds.set(f.id, p)
  // what a browser recorded doesn't say how long it is: that is known once its end was looked for
  const length = (a) => { if (a.duration === Infinity && !p.asked) { p.asked = true; p.seeks = true; a.currentTime = 1e7 } else if (Number.isFinite(a.duration)) { p.long = a.duration; if (p.seeks) { p.seeks = false; a.currentTime = 0 } changed() } }
  return html`<div class="lsn" key=${f.id}><audio src=${fileUrl(f.id)} preload="metadata" onplay=${(e, a) => { p.on = true; for (const x of document.querySelectorAll('.lsn audio')) if (x !== a) x.pause(); changed() }} onpause=${() => { p.on = false; changed() }} onloadedmetadata=${(e, a) => length(a)} ondurationchange=${(e, a) => length(a)} onended=${(e, a) => { a.currentTime = 0; p.at = 0; changed() }} ontimeupdate=${(e, a) => { if (!p.seeks) { p.at = a.currentTime; changed() } }}></audio><button type="button" class="pbt" aria-label=${`${p.on ? 'Stop' : 'Play'} ${f.name}`} onclick=${(e, b) => { const a = near(b); if (a.paused) a.play().catch(() => say('This sound can’t be played here.', { bad: true })); else a.pause() }}>${icon(p.on ? 'pause' : 'play', 20, 2)}</button><span><b class="el">${/^voice-/.test(f.name) ? 'Said aloud' : f.name}</b>${Number.isFinite(p.long) ? slider({ value: Math.round(p.at * 10) / 10, max: Math.max(0.1, p.long), step: 0.1, label: 'Where in the sound', says: long(p.at) || '0:00', oninput: (v) => { document.querySelectorAll(`.lsn audio[src="${fileUrl(f.id)}"]`).forEach((a) => { a.currentTime = v }) } }) : ''}</span><span class="sm">${p.at ? `${long(p.at)} of ${long(p.long)}` : long(p.long)}</span><a class="rnd" href=${fileUrl(f.id)} download=${f.name} aria-label=${`Save ${f.name}`} data-tip="Save it">${icon('save', 18)}</a></div>`
}
/** One file that is neither seen nor heard. */
const card = (f) => (isText(f.name) ? textCard({ name: f.name, url: fileUrl(f.id), line: weight(f.size) })
  : html`<a class="mcd" href=${fileUrl(f.id)} download=${f.name} aria-label=${`Save ${f.name}`}><span class="mci" aria-hidden="true">${icon('file', 22)}</span><span><b class="el">${f.name}</b><small>${weight(f.size)} · Save it</small></span></a>`)
export function media(files) {
  if (!files.length) return ''
  const by = (k) => files.filter((f) => sort(f) === k), pics = by('pic')
  return html`<div class="mda" key="media">${pics.length ? pictures(pics) : ''}${by('film').map((f) => html`<video key=${f.id} src=${fileUrl(f.id)} controls playsinline preload="metadata" aria-label=${f.name}></video>`)}${by('snd').map(sound)}${by('file').map((f) => html`<span class="mcw" key=${f.id}>${card(f)}</span>`)}</div>`
}
