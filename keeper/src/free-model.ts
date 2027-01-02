import { createHash, randomBytes } from 'node:crypto'
import { chmodSync, createReadStream, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, statSync, truncateSync, writeFileSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { totalmem } from 'node:os'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { BARE, type Runner } from './container.ts'
import { Refused } from './minds.ts'

/** A small free model on this very machine, for someone with no account anywhere: it is downloaded, its server is started in
 *  a container of its own, and it is saved as a local model like any other. It lives here and not where the page is looked
 *  at: a creature wakes at night too, when a laptop is shut, and nothing has to be opened to the network this way. */
export type Offer = {
  id: string; name: string
  /** the model's own name, which the creature is told */
  modelId: string
  maker: string; licence: string; licenceUrl: string
  bytes: number; sha256: string
  /** the memory a machine should have in all, in bytes */
  memory: number
  /** what someone should know before they take it */
  note: string
}
// Both answered and used a tool when tried through Pi. The files are the ones Docker packs, under its name ai/qwen3.5
// (4b-q4_K_M and 2b-q4_K_M), and are asked for by their checksum: what arrives is this file or none.
export const OFFERS: Offer[] = [
  { id: 'qwen4b', name: 'Qwen3.5 4B', modelId: 'qwen3.5-4b', maker: 'Alibaba', licence: 'Apache 2.0', licenceUrl: 'https://www.apache.org/licenses/LICENSE-2.0',
    bytes: 2_740_937_888, sha256: '00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4', memory: 7_000_000_000, note: 'The better of the two, also at using its tools.' },
  { id: 'qwen2b', name: 'Qwen3.5 2B', modelId: 'qwen3.5-2b', maker: 'Alibaba', licence: 'Apache 2.0', licenceUrl: 'https://www.apache.org/licenses/LICENSE-2.0',
    bytes: 1_280_835_840, sha256: 'aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223', memory: 3_500_000_000, note: 'About twice as fast, but it understands less and sometimes forgets that it has tools.' },
]
/** The server for it: llama.cpp (MIT), as its makers publish it for both kinds of processor, there tagged server-b13642.
 *  `bytes`: what is downloaded. */
export const PROGRAM = {
  image: 'ghcr.io/ggml-org/llama.cpp@sha256:f023d5250214d4f28efa3edba6d095d8fe60cd8717d18f195135bf51827c4170',
  bytes: { x64: 316_315_477, arm64: 308_838_101 } as Partial<Record<string, number>>,
  /** what it takes on the disk once it is unpacked */
  unpacked: 1_300_000_000,
}
export const FREE_PORT = 8092
const NAME = 'free-model'
const BLOBS = 'https://registry-1.docker.io/v2/ai/qwen3.5/blobs/sha256:'
const TOKEN = 'https://auth.docker.io/token?service=registry.docker.io&scope=repository:ai/qwen3.5:pull'
const MINUTE = 60_000

/** `model`: its file is on the way. `program`: the server is. A `failed` one can be begun again, and goes on where it was. */
export type FreePhase = 'none' | 'model' | 'checking' | 'program' | 'starting' | 'testing' | 'ready' | 'failed'
export type FreeView = {
  phase: FreePhase; id: string | null; have: number; error: string | null
  /** a failed one that is tried again by itself: only the internet was missing */
  goes: boolean
  /** its entry in the list of models, once it runs */
  model: string | null
  /** what this machine has, in bytes */
  memory: number
  offers: (Omit<Offer, 'sha256' | 'memory' | 'modelId'> & { needs: number; program: number; no: string | null; best: boolean })[]
}
export type FreeOptions = {
  /** a folder of its own, root's */
  dir: string
  runner: Runner
  /** saves it as a model with this key; gives the entry's id */
  save(o: Offer, at: { baseUrl: string; key: string; contextWindow: number }): string
  /** the test every model gets; what it finds is kept with the entry */
  test(entry: string): Promise<unknown>
  // the rest is for tests
  offers?: Offer[]; image?: string; port?: number; memory?: number; arch?: string
  room?(): number
  blobs?: string; token?: string
  /** how long between two tries, and until a server that says nothing is given up */
  waitMs?: number; startMs?: number; silentMs?: number
}
/** What is wanted here, kept over a restart. `entry`: it was up once, and is in the list. */
type Kept = { id: string; key: string; entry: string | null }

/** Why it stopped, in words for the page. */
class Trouble extends Error {
  /** it may be gone in a while, with nobody doing anything */
  readonly passing: boolean
  constructor(message: string, passing = false) { super(message); this.passing = passing }
}
class Ended extends Error {}

export function freeModel(o: FreeOptions) {
  const offers = o.offers ?? OFFERS, image = o.image ?? PROGRAM.image, port = o.port ?? FREE_PORT
  const memory = o.memory ?? totalmem(), waitMs = o.waitMs ?? 5000
  const programBytes = PROGRAM.bytes[o.arch ?? process.arch]
  // more text at once where there is room for it
  const contextWindow = memory >= 15_000_000_000 ? 65_536 : 32_768
  const file = join(o.dir, 'wanted.json')
  const at = (id: string) => join(o.dir, `${id}.gguf`)
  const size = (f: string) => { try { return statSync(f).size } catch { return 0 } }

  let kept: Kept | null = null
  try { kept = JSON.parse(readFileSync(file, 'utf8')) as Kept } catch { /* none is wanted */ }
  if (kept && !offers.some((x) => x.id === kept!.id)) kept = null
  let phase: FreePhase = !kept ? 'none' : kept.entry ? 'ready' : 'model'
  let error: string | null = null, goes = false
  /** One that was ended says nothing more. */
  const to = (p: FreePhase, signal: AbortSignal) => { if (signal.aborted) throw new Ended(); phase = p }
  let job: { stop: AbortController; done: Promise<void> } | null = null
  // one that was up and is down is tried again, each time after a longer pause
  let again = { at: 0, ms: 0 }

  const keep = (k: Kept) => {
    mkdirSync(o.dir, { recursive: true, mode: 0o700 })
    writeFileSync(`${file}.tmp`, JSON.stringify(k), { mode: 0o600 })
    renameSync(`${file}.tmp`, file)
    kept = k
  }
  const offerOf = (id: unknown) => offers.find((x) => x.id === id)
  const no = (x: Offer) => (programBytes === undefined ? 'It cannot run on this kind of processor.' : memory < x.memory ? 'This computer has too little memory for it.' : null)
  const quiet = (args: string[]) => o.runner.runAsync(args).catch(() => '')

  /** The file, from where it broke off. A line that breaks is taken up again as long as something comes. */
  async function download(x: Offer, signal: AbortSignal): Promise<void> {
    if (size(at(x.id)) === x.bytes) return
    const part = `${at(x.id)}.part`
    if (size(part) > x.bytes) rmSync(part)
    const fs = statfsSync(o.dir)
    const room = o.room?.() ?? fs.bavail * fs.bsize, full = () => new Trouble(`There is too little room on the disk: it needs about ${Math.ceil((x.bytes - size(part) + PROGRAM.unpacked) / 1e8) / 10} GB free.`)
    if (room < x.bytes - size(part) + PROGRAM.unpacked) throw full()
    for (let empty = 0; size(part) < x.bytes;) {
      const from = size(part)
      try { await piece(x, part, from, signal) } catch (err) {
        if (signal.aborted) throw new Ended()
        if (err instanceof Trouble) throw err
        if ((err as NodeJS.ErrnoException).code === 'ENOSPC') throw full()
        console.error('the free model: the download broke off:', (err as Error).message)
      }
      empty = size(part) > from ? 0 : empty + 1
      if (empty >= 5) throw new Trouble('The download does not go on. Check the internet connection of this computer, and try again.', true)
      if (size(part) < x.bytes) await sleep(waitMs * Math.max(1, empty), undefined, { signal }).catch(() => { throw new Ended() })
    }
    to('checking', signal)
    const hash = createHash('sha256')
    await pipeline(createReadStream(part), hash, { signal }).catch((err) => { throw signal.aborted ? new Ended() : err })
    if (hash.digest('hex') !== x.sha256) { rmSync(part, { force: true }); throw new Trouble('What was downloaded is not the right file, so it was deleted. Try again.') }
    // the server has an account of its own, which may read it and nothing else
    chmodSync(part, 0o644)
    renameSync(part, at(x.id))
  }
  async function piece(x: Offer, part: string, from: number, signal: AbortSignal): Promise<void> {
    const silent = new AbortController()
    let timer: NodeJS.Timeout | undefined
    const heard = () => { clearTimeout(timer); timer = setTimeout(() => silent.abort(new Error('nothing came any more')), o.silentMs ?? MINUTE) }
    const both = AbortSignal.any([signal, silent.signal])
    heard()
    try {
      const t = await fetch(o.token ?? TOKEN, { signal: both })
      if (!t.ok) throw new Error(`no permission to download (${t.status})`)
      const { token } = await t.json() as { token: string }
      heard()
      // the permission is not sent on to where the file is: fetch drops it at another address
      const r = await fetch((o.blobs ?? BLOBS) + x.sha256, { signal: both, headers: { authorization: `Bearer ${token}`, ...(from ? { range: `bytes=${from}-` } : {}) } })
      if (r.status === 429) throw new Trouble('Too much was downloaded from this internet connection today. Try again in a few hours.')
      if (!r.ok || !r.body) throw new Error(`the server answered ${r.status}`)
      if (from && r.status !== 206) truncateSync(part, 0)
      const f = await open(part, 'a', 0o600)
      try {
        let have = r.status === 206 ? from : 0
        for await (const c of r.body) {
          heard()
          have += c.length
          if (have > x.bytes) { rmSync(part, { force: true }); throw new Trouble('What was downloaded is not the right file, so it was deleted. Try again.') }
          await f.writeFile(c)
        }
      } finally { await f.close() }
    } finally { clearTimeout(timer) }
  }

  const has = async () => (await quiet(['image', 'inspect', '--format', '{{.Id}}', image])).trim() !== ''
  /** The label tells one made for an earlier program. */
  const running = async () => (await quiet(['inspect', '--format', `{{.State.Running}} {{index .Config.Labels "${NAME}"}}`, NAME])).trim() === `true ${image}`
  const health = async () => { try { return (await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(3000) })).ok } catch { return false } }

  async function start(x: Offer, key: string, signal: AbortSignal): Promise<void> {
    if (!(await has())) {
      to('program', signal)
      try { await o.runner.runAsync(['pull', '-q', image], { timeout: 60 * MINUTE }) } catch (err) {
        console.error('the free model: its program could not be downloaded:', (err as Error).message)
        throw new Trouble('The program that runs the model could not be downloaded. Check the internet connection of this computer, and try again.', true)
      }
    }
    to('starting', signal)
    await quiet(['rm', '-f', NAME])
    if (!(await quiet(['network', 'inspect', NAME])).trim()) await o.runner.runAsync(['network', 'create', NAME])
    await o.runner.runAsync([
      'run', '-d', '--name', NAME, '--label', `${NAME}=${image}`, '--restart=no', '--user', '65534:65534', '--read-only', '--tmpfs', '/tmp', ...BARE, '--network', NAME,
      // this machine alone reaches it. Everything else here goes first, and when memory runs out it is the first to go
      '-p', `127.0.0.1:${port}:8080`, '--cpu-shares', '256', '--oom-score-adj', '500',
      '-v', `${at(x.id)}:/model.gguf:ro`, '-e', 'HOME=/tmp', '-e', 'LLAMA_API_KEY', '--entrypoint', '/app/llama-server', image,
      '--model', '/model.gguf', '--alias', x.modelId, '--host', '0.0.0.0', '--port', '8080', '--ctx-size', String(contextWindow),
      // one answer at a time: more would share its memory. Without thinking first, which takes minutes on a small machine
      '--parallel', '1', '--cache-ram', '512', '--reasoning', 'off', '--no-ui', '--offline',
    ], { env: { LLAMA_API_KEY: key }, timeout: 5 * MINUTE })
    for (const until = Date.now() + (o.startMs ?? 5 * MINUTE); !(await health());) {
      if (signal.aborted) throw new Ended()
      if (Date.now() > until || !(await running())) {
        console.error('the free model does not start:', (await quiet(['logs', '--tail', '20', NAME])).slice(-2000))
        await quiet(['rm', '-f', NAME])
        throw new Trouble('The model was downloaded, but it does not start on this computer. It may have too little free memory.')
      }
      await sleep(Math.min(1000, waitMs))
    }
  }

  function work(): void {
    const k = kept!, x = offerOf(k.id)!, stop = new AbortController()
    error = null; goes = false
    phase = 'model'
    const mine = { stop, done: Promise.resolve() }
    job = mine
    mine.done = (async () => {
      try {
        await download(x, stop.signal)
        await start(x, k.key, stop.signal)
        if (stop.signal.aborted) throw new Ended()
        const first = kept!.entry === null
        if (first) keep({ ...k, entry: o.save(x, { baseUrl: `http://127.0.0.1:${port}`, key: k.key, contextWindow }) })
        again = { at: 0, ms: 0 }
        if (first) {
          to('testing', stop.signal)
          // it stays in the list whatever comes of it: the list says so, and it can be tested again there
          await o.test(kept!.entry!).catch((err) => console.error('the free model was not tested:', (err as Error).message))
        }
        to('ready', stop.signal)
      } catch (err) {
        if (stop.signal.aborted || err instanceof Ended) return
        if (!(err instanceof Trouble)) console.error('the free model:', (err as Error).message)
        error = err instanceof Trouble ? err.message : 'It could not be set up on this computer; the log there has the details. Try again.'
        goes = err instanceof Trouble && err.passing
        phase = 'failed'
        const ms = Math.min(again.ms * 2 || MINUTE, 10 * MINUTE)
        again = { at: Date.now() + ms, ms }
      } finally { if (job === mine) job = null }
    })()
  }

  return {
    view: (): FreeView => ({
      phase, id: kept?.id ?? null, error, goes, model: kept?.entry ?? null, memory,
      have: kept ? size(at(kept.id)) || size(`${at(kept.id)}.part`) : 0,
      offers: offers.map((x) => ({
        id: x.id, name: x.name, maker: x.maker, licence: x.licence, licenceUrl: x.licenceUrl, bytes: x.bytes, note: x.note,
        needs: x.memory, program: programBytes ?? 0, no: no(x), best: offers.find((y) => !no(y)) === x,
      })),
    }),
    /** Its entry in the list of models. */
    get entry() { return kept?.entry ?? null },
    begin(id: unknown): void {
      const x = offerOf(id)
      if (!x) throw new Refused(400, 'there is no such free model')
      const why = no(x)
      if (why) throw new Refused(409, why)
      if (kept?.entry) throw new Refused(409, 'there is a free model on this computer already; delete it from the list first')
      if (job) { if (kept?.id === x.id) return; throw new Refused(409, 'another free model is on its way; stop that one first') }
      if (kept?.id !== x.id) {
        mkdirSync(o.dir, { recursive: true, mode: 0o700 })
        // what is left of another one that did not get here
        for (const f of readdirSync(o.dir)) if (!f.startsWith(`${x.id}.`)) rmSync(join(o.dir, f), { force: true })
        keep({ id: x.id, key: randomBytes(24).toString('hex'), entry: null })
      }
      again = { at: 0, ms: 0 }
      work()
    },
    /** Ends what runs and deletes all of it. Its entry in the list is the caller's to remove, before this. */
    async remove(): Promise<void> {
      const was = job
      was?.stop.abort()
      job = null
      kept = null; phase = 'none'; error = null; goes = false; again = { at: 0, ms: 0 }
      rmSync(file, { force: true })
      // a program on its way cannot be stopped; what it does afterwards is nothing
      if (was) await Promise.race([was.done, sleep(2000)])
      if (kept) return // begun again meanwhile
      await quiet(['rm', '-f', NAME])
      await quiet(['network', 'rm', NAME])
      await quiet(['rmi', image])
      if (!kept) rmSync(o.dir, { recursive: true, force: true })
    },
    /** At the helper's start and every few seconds: a download that a restart or a missing internet cut off goes on, and a server that is down is started. */
    async keep(): Promise<void> {
      if (!kept || job || (phase === 'failed' && !kept.entry && !goes) || Date.now() < again.at) return
      if (kept.entry && await running()) return
      if (kept && !job) work()
    },
    /** For tests: when what runs now is over. */
    get done() { return job?.done ?? Promise.resolve() },
  }
}
export type FreeModel = ReturnType<typeof freeModel>
