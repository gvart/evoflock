// A process of its own for speech: the model takes about 1 GB of memory while it is loaded, and this process ends soon after
// it was used (src/speech.ts). What was said goes from the page to here and nowhere else.
import { net } from 'electron'
import { createRequire } from 'node:module'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { bring, partsFor, pieces, RATE, Trouble } from './speech-parts.ts'

type Stream = { acceptWaveform(x: { sampleRate: number; samples: Float32Array }): void }
type Recognizer = { createStream(): Stream; decode(s: Stream): void; getResult(s: Stream): { text: string } }
const dir = process.argv[2]!
let ears: Recognizer | null = null
function load(): Recognizer {
  if (ears) return ears
  const { OfflineRecognizer } = createRequire(join(dir, 'node_modules', 'any.js'))('sherpa-onnx-node') as { OfflineRecognizer: new (o: object) => Recognizer }
  const at = (n: string) => join(dir, 'model', n)
  return ears = new OfflineRecognizer({ modelConfig: { transducer: { encoder: at('encoder.int8.onnx'), decoder: at('decoder.int8.onnx'), joiner: at('joiner.int8.onnx') }, tokens: at('tokens.txt'), modelType: 'nemo_transducer', numThreads: Math.max(1, Math.min(4, availableParallelism() - 1)) } })
}
function hear(sound: Float32Array): string {
  const r = load()
  return pieces(sound).map((samples) => { const s = r.createStream(); s.acceptWaveform({ sampleRate: RATE, samples }); r.decode(s); return r.getResult(s).text.trim() }).filter(Boolean).join(' ')
}

const say = (m: object) => process.parentPort.postMessage(m)
process.parentPort.on('message', async ({ data }: { data: { do: 'bring' } | { do: 'hear'; sound: Float32Array } }) => {
  try {
    if (data.do === 'hear') return say({ words: hear(data.sound) })
    await bring(dir, partsFor(process.platform, process.arch)!, { fetch: ((url: string, init?: RequestInit) => net.fetch(url, init)) as typeof fetch, signal: new AbortController().signal, tell: (percent) => say({ percent }) })
    say({ here: true })
  } catch (err) {
    console.error('speech:', err)
    say({ wrong: err instanceof Trouble ? err.message : data.do === 'hear' ? 'It could not be written down.' : 'It could not be fetched. Is this computer on the internet?' })
  }
})
