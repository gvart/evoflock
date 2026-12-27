// Writes down what the person says aloud to an agent, on this computer and for free. An agent reads: it can do little with a
// sound alone. How the model gets here is in src/speech-parts.ts; it is used in a process of its own, src/speech-worker.ts.
import { utilityProcess, type UtilityProcess } from 'electron'
import { rmSync } from 'node:fs'
import { isHere, partsFor, RATE, STAYS } from './speech-parts.ts'

/** can't: not on a computer like this one */
export type SpeechState = { state: 'cannot' | 'none' | 'fetching' | 'here'; percent: number; trouble: string | null; /** what is fetched, and what it takes on the disk, in MB */ fetches: number; takes: number }
const LONGEST = 30 * 60 * RATE
/** nobody spoke for so long: the memory is given back */
const REST = 3 * 60_000

export class Speech {
  private readonly dir: string
  private readonly file: string
  private readonly changed: () => void
  private readonly parts = partsFor(process.platform, process.arch)
  private worker: UtilityProcess | null = null
  private fetching = false
  private percent = 0
  private trouble: string | null = null
  private rest: NodeJS.Timeout | undefined
  private turn: Promise<unknown> = Promise.resolve()
  constructor(o: { dir: string; file: string; changed(): void }) { this.dir = o.dir; this.file = o.file; this.changed = o.changed }

  get state(): SpeechState {
    const mb = (n: number) => Math.round(n / 1e6)
    return { state: !this.parts ? 'cannot' : this.fetching ? 'fetching' : isHere(this.dir, this.parts) ? 'here' : 'none', percent: this.percent, trouble: this.trouble, fetches: mb(this.parts?.reduce((n, p) => n + p.size, 0) ?? 0), takes: mb(STAYS) }
  }
  /** What the page of the house may ask for. */
  async do(arg: unknown): Promise<unknown> {
    if (arg === 'state') return this.state
    if (arg === 'bring') { this.bring(); return this.state }
    if (arg instanceof Float32Array) return this.hear(arg)
    throw new Error('no such call')
  }
  /** Begins to fetch it; how far it is, is in the state. */
  bring(): void {
    if (this.state.state !== 'none') return
    this.fetching = true; this.percent = 0; this.trouble = null; this.changed()
    void this.ask({ do: 'bring' }, (percent) => { this.percent = percent; this.changed() }).catch((err: Error) => { this.trouble = err.message }).finally(() => { this.fetching = false; this.end(); this.changed() })
  }
  hear(sound: Float32Array): Promise<string> {
    if (this.state.state !== 'here') return Promise.reject(new Error('Nothing here writes down speech yet.'))
    if (sound.length > LONGEST) return Promise.reject(new Error('It is too long to be written down.'))
    // one after the other
    const mine = this.turn.then(async () => {
      clearTimeout(this.rest)
      try { return (await this.ask({ do: 'hear', sound })).words ?? '' } finally { clearTimeout(this.rest); this.rest = setTimeout(() => this.end(), REST); this.rest.unref() }
    })
    this.turn = mine.catch(() => {})
    return mine
  }
  /** Takes it from the disk again, also what was fetched of it so far. */
  remove(): void {
    this.end()
    rmSync(this.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    this.trouble = null; this.changed()
  }
  end(): void { clearTimeout(this.rest); const w = this.worker; this.worker = null; w?.kill() }

  private ask(what: object, percent: (n: number) => void = () => {}): Promise<{ words?: string }> {
    const w = this.worker ??= utilityProcess.fork(this.file, [this.dir], { serviceName: 'Evoflock speech' })
    return new Promise((done, fail) => {
      const off = () => { w.off('message', heard); w.off('exit', gone) }
      const heard = (m: { percent?: number; words?: string; wrong?: string }) => { if (m.percent !== undefined) return percent(m.percent); off(); if (m.wrong) fail(new Error(m.wrong)); else done(m) }
      const gone = () => { off(); if (this.worker === w) this.worker = null; fail(new Error('It broke off. Try it again.')) }
      w.on('message', heard); w.on('exit', gone)
      w.postMessage(what)
    })
  }
}
