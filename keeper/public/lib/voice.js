// Saying something aloud: it is recorded, and sent as a sound like any other. Nobody writes down what was said.
// In the desktop app the app records it: a browser gives no microphone to a page of a house that is reached without https.
import { bringFiles, draftOf, pickFiles, sendDraft } from './chat.js'
import { hush } from './playing.js'
import { dialog, icon, isPhone, say } from './ui.js'
import { html } from './view.js'

const app = () => window.wrenApp?.record ?? null
const inPage = () => !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder === 'function'
export const canRecord = () => !!app() || inPage()
const KINDS = [['audio/webm', 'weba'], ['audio/mp4', 'm4a'], ['audio/ogg', 'ogg']]
const MIC = 'M10 3a2.500 2.500 0 0 1 2.500 2.500v4a2.500 2.500 0 0 1-5 0v-4A2.500 2.500 0 0 1 10 3zM5 9.500a5 5 0 0 0 10 0M10 14.500V17'
const BARS = 28

/** Both ways to record: {level() 0 to 1, stop() gives the bytes and their type, drop()} */
async function throughApp() {
  const ask = app()
  await ask('start')
  return { level: () => ask('level'), stop: async () => { const r = await ask('stop'); return { bytes: r.bytes, type: r.type } }, drop: () => void ask('drop').catch(() => {}) }
}
async function throughPage() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true }), type = KINDS.find(([t]) => MediaRecorder.isTypeSupported(t))?.[0] ?? '', parts = []
  const rec = new MediaRecorder(stream, type ? { mimeType: type } : {}), heard = new AudioContext(), ear = heard.createAnalyser(), wave = new Uint8Array(ear.fftSize = 512)
  heard.createMediaStreamSource(stream).connect(ear)
  rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data) }
  rec.start(1000)
  const end = () => { for (const t of stream.getTracks()) t.stop(); void heard.close().catch(() => {}) }
  return {
    level: () => { ear.getByteTimeDomainData(wave); let most = 0; for (const n of wave) most = Math.max(most, Math.abs(n - 128)); return most / 128 },
    stop: async () => { if (rec.state === 'recording') await new Promise((done) => { rec.onstop = done; rec.stop() }); end(); return { bytes: new Blob(parts), type: type || rec.mimeType } },
    drop: () => { if (rec.state === 'recording') rec.stop(); end() },
  }
}

async function begin(S, room) {
  const v = S.voice = { room, since: 0, busy: false, file: null, bars: Array(BARS).fill(0) }
  // what plays would be in the recording
  hush()
  S.draw()
  try { v.rec = await (app() ? throughApp() : throughPage()) } catch (err) {
    if (S.voice === v) { S.voice = null; S.draw() }
    return say(err.name === 'NotFoundError' ? 'This device has no microphone.' : app() ? err.message : 'Your browser keeps the microphone closed. Allow it for this page, then try again.', { bad: true })
  }
  // thrown away while the browser was still asking
  if (S.voice !== v) return v.rec.drop()
  v.since = Date.now(); v.timer = setInterval(() => S.draw(), 1000)
  v.ear = setInterval(async () => {
    const n = await Promise.resolve(v.rec.level()).catch(() => 0)
    v.bars.push(Math.min(1, n * 1.6)); v.bars.shift()
    S.el.querySelectorAll('.tvl > i').forEach((e, i) => { e.style.setProperty('--h', v.bars[i].toFixed(2)) })
  }, 110)
  S.draw()
}
const quiet = (v) => { clearInterval(v.timer); clearInterval(v.ear) }
/** Throws away what is being recorded. */
export function dropVoice(S) { const v = S.voice; if (!v) return; S.voice = null; quiet(v); if (!v.file) v.rec?.drop() }
/** Ends the recording and sends it. True when it was sent; what could not be sent stays, to try again. */
async function finish(S) {
  const v = S.voice
  if (!v?.since || v.busy) return false
  v.busy = true
  if (!v.file) {
    v.long = Date.now() - v.since
    quiet(v); S.draw()
    try {
      const { bytes, type } = await v.rec.stop(), now = new Date()
      v.file = new File([bytes], `voice-${[now.getHours(), now.getMinutes(), now.getSeconds()].map((n) => String(n).padStart(2, '0')).join('-')}.${KINDS.find(([t]) => type.startsWith(t))?.[1] ?? 'weba'}`)
    } catch (err) { if (S.voice === v) S.voice = null; S.draw(); say(err.message, { bad: true }); return false }
  }
  S.draw()
  const d = draftOf(v.room), had = d.files.length
  if (!v.brought) { await bringFiles(v.room, [v.file]); v.brought = d.files.length > had }
  v.busy = false
  if (!v.brought) { S.draw(); return false }
  // it is with the draft now, where it stays if the sending goes wrong
  if (S.voice === v) S.voice = null
  return sendDraft(v.room)
}

/** No microphone for this page: a phone has a recorder of its own, elsewhere it is said why. */
async function instead(room) {
  if (isPhone()) return pickFiles(room, 'sound', true)
  const go = await dialog({ label: 'No microphone here', view: (close) => html`<h2 class="dlh">No microphone here</h2><p class="dlt">A browser gives the microphone only to a page with a safe address (https). This one has none. In the Evoflock app it works, or you can bring a sound that you recorded elsewhere.</p><div class="dlb"><button type="button" class="btn qt" data-safe onclick=${() => close()}>Not now</button><button type="button" class="btn pri" onclick=${() => close(true)}>Choose a sound</button></div>` })
  if (go) pickFiles(room, 'sound')
}
const time = (ms) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`
export const micButton = (S, room, off = false) => html`<button type="button" class="rnd" key="mic" aria-label="Say it aloud" data-tip="Say it aloud" ?disabled=${off} onclick=${() => (canRecord() ? void begin(S, room).then(() => S.el.querySelector('.tvo .snb')?.focus()) : void instead(room))}>${icon(MIC, 20)}</button>`
/** Stands where the words are written, while the microphone is open. `sent`: called when it is on its way. */
export function voiceRow(S, sent) {
  const v = S.voice
  return html`<div class="tvo" key="voice"><button type="button" class="rnd" aria-label="Throw it away" data-tip="Throw it away" ?disabled=${v.busy} onclick=${() => { dropVoice(S); S.draw(); sent(false) }}>${icon('trash', 20)}</button><p role="status"><i class=${v.since && !v.file && !v.busy ? 'on' : ''}></i>${!v.since ? 'Waiting for the microphone' : v.busy ? 'Sending it' : v.file ? 'Not sent yet' : 'Listening to you'}</p><span class="tvl" aria-hidden="true">${v.since ? v.bars.map(() => html`<i></i>`) : ''}</span><span class="sm">${v.since ? time(v.long ?? Date.now() - v.since) : ''}</span><button type="button" class="rnd snb" aria-label="Send what you said" ?disabled=${!v.since || v.busy} onclick=${() => void finish(S).then((ok) => { S.draw(); sent(ok) })}>${icon('up', 22, 2)}</button></div>`
}
