// The microphone, in a window that is never seen (src/recorder.ts): the page of a house that is reached without https is given none.
let on = null
window.recorder = {
  async start() {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true }), rec = new MediaRecorder(stream, { mimeType: 'audio/webm' }), parts = []
    const heard = new AudioContext(), ear = heard.createAnalyser(), wave = new Uint8Array(ear.fftSize = 8192) // all that was heard since the last look, which is a tenth of a second ago
    heard.createMediaStreamSource(stream).connect(ear)
    rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data) }
    rec.start(1000)
    on = { rec, ear, wave, parts }
  },
  level() { on.ear.getByteTimeDomainData(on.wave); return Math.max(...on.wave.map((n) => Math.abs(n - 128))) / 128 },
  async stop() {
    await new Promise((done) => { on.rec.onstop = done; on.rec.stop() })
    return new Uint8Array(await new Blob(on.parts).arrayBuffer())
  },
}
