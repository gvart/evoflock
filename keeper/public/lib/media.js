// What came with a message, inside it: pictures that open large, films and sounds that play, texts that open beside the chat.
import { agentCard, isAgentFile } from './agent-card.js'
import { isTeamFile, teamCard } from './team-card.js'
import { isText, openText } from './artifact.js'
import { changed, fileUrl, onChat } from './chat.js'
import { textCard } from './rich.js'
import { ahead, had, whole, whyNot } from './sounds.js'
import { dialog, icon, say, slider } from './ui.js'
import { html } from './view.js'

export const sort = (f) => (!f.type ? 'file' : f.type.startsWith('image/') ? 'pic' : f.type.startsWith('audio/') ? 'snd' : f.type.startsWith('video/') ? 'film' : 'file')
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
/** Whether a file can be read, seen or heard here; any other can only be saved. */
export const opens = (f) => sort(f) !== 'file' || isText(f.name)
/** Opens one over the page. `among`: the files it stands with, so that the arrows go on to the other pictures. */
export async function openFile(f, among = [f]) {
  const kind = sort(f), pics = among.filter((x) => sort(x) === 'pic')
  if (kind === 'file') return openText({ name: f.name, url: fileUrl(f.id) })
  if (kind === 'pic') return look(pics, pics.indexOf(f))
  let off = null
  const shut = dialog({ label: f.name, wide: true, view: (close, again) => { off ??= onChat(again); return html`<h2 class="dlh">${f.name}</h2>${media([f])}<div class="dlb"><a class="btn" href=${fileUrl(f.id)} download=${f.name}>Save it</a><button type="button" class="btn pri" onclick=${() => close()}>Close</button></div>` } })
  await shut
  off?.()
}
/** A file by its name, to press: it opens here where it can, else it is saved. */
export const fileLink = (f, inside, { among, cls = '' } = {}) => (opens(f) ? html`<button type="button" class=${`fop ${cls}`} aria-label=${`Open ${f.name}`} onclick=${() => void openFile(f, among)}>${inside}</button>` : html`<a class=${cls} href=${fileUrl(f.id)} download=${f.name} aria-label=${`Save ${f.name}`}>${inside}</a>`)
/** One file that is neither seen nor heard. */
const plain = (f) => (isText(f.name) ? textCard({ name: f.name, url: fileUrl(f.id), line: weight(f.size) })
  : html`<a class="mcd" href=${fileUrl(f.id)} download=${f.name} aria-label=${`Save ${f.name}`}><span class="mci" aria-hidden="true">${icon('file', 22)}</span><span><b class="el">${f.name}</b><small>${weight(f.size)} · Save it</small></span></a>`)
const card = (f) => (isAgentFile(f) ? agentCard(f, plain(f)) : isTeamFile(f) ? teamCard(f, plain(f)) : plain(f))
export function media(files) {
  if (!files.length) return ''
  const by = (k) => files.filter((f) => sort(f) === k), pics = by('pic')
  return html`<div class="mda" key="media">${pics.length ? pictures(pics) : ''}${by('film').map((f) => html`<video key=${f.id} src=${fileUrl(f.id)} controls playsinline preload="metadata" aria-label=${f.name}></video>`)}${by('snd').map(sound)}${by('file').map((f) => html`<span class="mcw" key=${f.id}>${card(f)}</span>`)}</div>`
}
