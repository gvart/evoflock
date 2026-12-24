// Saying something aloud: the browser records it, and it is sent as a file like any other. Nobody writes down what was said.
import { bringFiles, draftOf, sendDraft } from '../lib/chat.js'
import { icon, say } from '../lib/ui.js'
import { html } from '../lib/view.js'

/** Browsers give no microphone to a page that came without https, unless it is from this computer. */
export const canRecord = () => !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder === 'function'
const KINDS = [['audio/webm', 'weba'], ['audio/mp4', 'm4a'], ['audio/ogg', 'ogg']]
const MIC = 'M10 3a2.500 2.500 0 0 1 2.500 2.500v4a2.500 2.500 0 0 1-5 0v-4A2.500 2.500 0 0 1 10 3zM5 9.500a5 5 0 0 0 10 0M10 14.500V17'
const letGo = (v) => { clearInterval(v.timer); for (const t of v.stream?.getTracks() ?? []) t.stop() }

async function begin(S, room) {
  const v = S.voice = { room, since: 0, busy: false, file: null, parts: [] }
  S.draw()
  try { v.stream = await navigator.mediaDevices.getUserMedia({ audio: true }) } catch (err) {
    if (S.voice === v) { S.voice = null; S.draw() }
    return say(err.name === 'NotFoundError' ? 'This device has no microphone.' : 'Your browser keeps the microphone closed. Allow it for this page, then try again.', { bad: true })
  }
  // thrown away while the browser was still asking
  if (S.voice !== v) return letGo(v)
  const [type, end] = KINDS.find(([t]) => MediaRecorder.isTypeSupported(t)) ?? ['', 'weba'], now = new Date()
  v.name = `voice-${[now.getHours(), now.getMinutes(), now.getSeconds()].map((n) => String(n).padStart(2, '0')).join('-')}.${end}`
  v.rec = new MediaRecorder(v.stream, type ? { mimeType: type } : {})
  v.rec.ondataavailable = (e) => { if (e.data.size) v.parts.push(e.data) }
  v.rec.start(1000); v.since = Date.now(); v.timer = setInterval(() => S.draw(), 1000)
  S.draw()
}
/** Throws away what is being recorded. */
export function dropVoice(S) { const v = S.voice; if (!v) return; S.voice = null; if (v.rec?.state === 'recording') v.rec.stop(); letGo(v) }
/** Ends the recording and sends it. True when it was sent; what could not be sent stays, to try again. */
async function finish(S) {
  const v = S.voice
  if (!v?.since || v.busy) return false
  v.busy = true
  if (!v.file) {
    v.long = Date.now() - v.since
    if (v.rec.state === 'recording') await new Promise((done) => { v.rec.onstop = done; v.rec.stop() })
    letGo(v)
    v.file = new File(v.parts, v.name)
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

const time = (ms) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`
export const micButton = (S, room) => (canRecord() ? html`<button type="button" class="rnd" key="mic" aria-label="Say it aloud" data-tip="Say it aloud" onclick=${() => void begin(S, room).then(() => S.el.querySelector('.tvo .snb')?.focus())}>${icon(MIC, 20)}</button>` : '')
/** Stands where the words are written, while the microphone is open. `sent`: called when it is on its way. */
export function voiceRow(S, sent) {
  const v = S.voice
  return html`<div class="tcr tvo" key="voice"><button type="button" class="rnd" aria-label="Throw it away" data-tip="Throw it away" ?disabled=${v.busy} onclick=${() => { dropVoice(S); S.draw(); sent(false) }}>${icon('trash', 20)}</button><p role="status"><i class=${v.since && !v.file ? 'on' : ''}></i>${!v.since ? 'Waiting for the microphone' : v.busy ? 'Sending it' : v.file ? 'Not sent yet' : 'Listening to you'}</p><span class="sm">${v.since ? time(v.long ?? Date.now() - v.since) : ''}</span><button type="button" class="rnd snb" aria-label="Send what you said" ?disabled=${!v.since || v.busy} onclick=${() => void finish(S).then((ok) => { S.draw(); sent(ok) })}>${icon('up', 22, 2)}</button></div>`
}
