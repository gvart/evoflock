import { execFileSync, fork, type ChildProcess } from 'node:child_process'
import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from 'node:fs'
import { DatabaseSync, type SQLInputValue, type SQLOutputValue } from 'node:sqlite'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { MessageChannel, receiveMessageOnPort, Worker, workerData, type MessagePort } from 'node:worker_threads'
import { brainState } from './brain-as.ts'

/** Reading a creature's brain from the web, the board and the host agent. A creature can write in its brain.db what never
 *  answers: a view, or an ordinary table whose pages lead to each other. SQLite cannot be stopped inside a process, nor
 *  in a thread of it, so one process beside this one does the reading and is killed when a brain takes too long. The
 *  views stay plain code: this thread waits for each answer, a thread between the two keeps the time. */
const LIMIT_MS = 3000 // for the slow answers of one brain in a minute
const SLOW_MS = 500
const CRASH_MS = 1000 // what a brain is charged that ended its reader
const MINUTE = 60_000
const MAX_REST = 10 * MINUTE
const MAX_CHARS = 16 * 1024 * 1024
const MAX_ROWS = 50_000
const SQLITE_BYTES = 64 * 1024 * 1024
const ROOM_BYTES = 384 * 1024 * 1024 // for SQLite and JavaScript together: MAX_CHARS of two bytes each, several times over on their way out

export type BrainDb = {
  prepare(sql: string): { get(...args: SQLInputValue[]): Record<string, SQLOutputValue> | undefined; all(...args: SQLInputValue[]): Record<string, SQLOutputValue>[] }
  close(): void
}
type Read = { id: number; /** which question it is, as the flag says it back */ n: number; path: string; do: 'get' | 'all'; sql: string; args: SQLInputValue[] }
type Question = Read | { id: number; do: 'close' }
type Answer = { json?: string; error?: string }
type Relay = { port: MessagePort; flag: Int32Array }

let relay: Relay | undefined
let lastId = 0
let asked = 0

function ask(o: Omit<Read, 'n'>): string | undefined {
  if (!relay) {
    const { port1, port2 } = new MessageChannel(), flag = new Int32Array(new SharedArrayBuffer(4))
    new Worker(new URL(import.meta.url), { workerData: { brainRelay: { port: port2, flag } }, transferList: [port2] }).unref()
    relay = { port: port1, flag }
  }
  const { port, flag } = relay
  const q: Read = { ...o, n: asked = asked % 0x7fffffff + 1 }
  port.postMessage(q)
  // the thread always answers within LIMIT_MS once the reader runs; longer means that one of them could not start
  // woken is not answered: the call of the answer before can come this late, and going on by it alone would give each
  // question from then on the answer of the one before it
  const until = performance.now() + 20_000
  for (let is = Atomics.load(flag, 0); is !== q.n; is = Atomics.load(flag, 0)) {
    if (Atomics.wait(flag, 0, is, Math.max(0, until - performance.now())) === 'timed-out') { port.close(); relay = undefined; throw new Error('the reader of brains does not run') }
  }
  const a = receiveMessageOnPort(port)!.message as Answer
  if (a.error !== undefined) throw new Error(a.error)
  return a.json
}

// ---- answers that still hold. The app asks for the same every few seconds, and most brains are asleep: what was read is
// said again for as long as the files of that brain were not touched.
const QUIET_MS = 1000 // a write shows in the file a moment before others can read it, on a slow disk longer
const KEEP_CHARS = 64 * 1024 // of one answer
const KEEP_ALL = 8 * 1024 * 1024
const kept = new Map<string, { stamp: string; json: string | undefined }>() // the one used last is at the end
let keptChars = 0
const sizeOf = (key: string, json: string | undefined) => key.length + (json?.length ?? 0)

/** How the files of a brain stand, or null while it is being written or can't be told. By the time of the change, which its
 *  creature cannot set, unlike that of the last writing. */
function stampOf(path: string): string | null {
  const parts: string[] = []
  for (const file of [path, `${path}-wal`]) {
    let s
    try { s = statSync(file, { bigint: true, throwIfNoEntry: false }) } catch { return null }
    if (!s) { if (file === path) return null; parts.push('-'); continue }
    if (!s.isFile() || Date.now() - Number(s.ctimeMs) < QUIET_MS) return null
    parts.push(`${s.dev}:${s.ino}:${s.size}:${s.ctimeNs}`)
  }
  return parts.join(' ')
}
function drop(key: string): void {
  const k = kept.get(key)
  if (k && kept.delete(key)) keptChars -= sizeOf(key, k.json)
}
function askOrKeep(o: Omit<Read, 'n'>): unknown {
  const stamp = o.args.some((a) => typeof a === 'bigint' || ArrayBuffer.isView(a)) ? null : stampOf(o.path)
  if (stamp === null) return parsed(ask(o))
  const key = JSON.stringify([o.path, o.do, o.sql, o.args]), had = kept.get(key)
  if (had?.stamp === stamp) { kept.delete(key); kept.set(key, had); return parsed(had.json) }
  const json = ask(o)
  drop(key)
  if ((json?.length ?? 0) <= KEEP_CHARS && stampOf(o.path) === stamp) {
    kept.set(key, { stamp, json }); keptChars += sizeOf(key, json)
    for (const old of kept.keys()) { if (keptChars <= KEEP_ALL) break; drop(old) }
  }
  return parsed(json)
}
const parsed = (json: string | undefined): unknown => (json === undefined ? undefined : JSON.parse(json))

/** A brain, read-only. Any read throws when it cannot be opened or does not answer. */
export function openBrain(path: string): BrainDb {
  const id = ++lastId
  return {
    prepare: (sql) => ({
      get: (...args) => askOrKeep({ id, path, do: 'get', sql, args }) as Record<string, SQLOutputValue> | undefined,
      all: (...args) => askOrKeep({ id, path, do: 'all', sql, args }) as Record<string, SQLOutputValue>[],
    }),
    close: () => { relay?.port.postMessage({ id, do: 'close' } satisfies Question) },
  }
}

// ---- the thread between: it keeps the time
function keepTime({ port, flag }: Relay): void {
  let reader: ChildProcess | undefined
  const start = () => new Promise<ChildProcess>((resolve, reject) => {
    const p = fork(fileURLToPath(import.meta.url), ['read-brains'], { cwd: '/', env: {}, stdio: ['ignore', 'ignore', 'ignore', 'ipc'], execArgv: ['--disable-warning=ExperimentalWarning', '--max-old-space-size=128'] })
    p.once('exit', () => { if (reader === p) reader = undefined; reject(new Error('the reader of brains does not start')) })
    p.once('message', () => resolve(p))
    p.on('error', reject) // later: what could not be sent to one that just ended, and its exit is the answer
  })
  // a brain that used up its time rests, each time longer
  const times = new Map<string, { left: number; until: number; rest: number }>()
  port.on('message', async (q: Question) => {
    if (q.do === 'close') { reader?.send(q); return }
    let t = times.get(q.path)
    if (!t || performance.now() >= t.until) times.set(q.path, t = { left: LIMIT_MS, until: performance.now() + MINUTE, rest: t && t.left <= 0 ? Math.min(t.rest * 2, MAX_REST) : MINUTE })
    let a: Answer = { error: 'this brain does not answer' }
    if (t.left > 0) try {
      const p = reader ??= await start()
      const began = performance.now()
      const late = setTimeout(() => p.kill('SIGKILL'), Math.max(t.left, 1000))
      let crash = 0
      a = await new Promise<Answer>((resolve) => {
        const gone = () => { crash = CRASH_MS; resolve(a) }
        p.once('exit', gone)
        p.once('message', (m) => { p.off('exit', gone); resolve(m as Answer) })
        p.send(q)
      })
      clearTimeout(late)
      const took = performance.now() - began + crash
      // on a slow machine many quick answers of an honest brain come to seconds: they count for little, but not for nothing
      t.left -= took > SLOW_MS ? took : took / 4
      if (t.left <= 0) t.until = performance.now() + t.rest
    } catch (err) { a = { error: (err as Error).message } }
    port.postMessage(a)
    Atomics.store(flag, 0, q.n)
    Atomics.notify(flag, 0)
  })
}

// ---- the process that reads
/** A running engine leaves a -wal, so read through it. A stopped WAL-mode brain has none: nothing is uncheckpointed, so
 *  open it immutable and create no -shm or -wal in a folder we may not write. A non-WAL file keeps a plain open, so locks
 *  still count. */
function open(path: string): DatabaseSync {
  if (brainState(path) === 'missing') throw new Error('brain.db does not exist')
  const stoppedWal = !existsSync(path + '-wal') && isWalMode(path)
  return new DatabaseSync(stoppedWal ? pathToFileURL(path).href + '?immutable=1' : path, { readOnly: true, timeout: 300, limits: { length: SQLITE_BYTES } }) // of one value or row; Node before 24.15 has no limits
}

function isWalMode(path: string): boolean {
  let fd: number | undefined
  try {
    fd = openSync(path, 'r')
    const head = Buffer.alloc(2) // header bytes 18-19, file format write/read versions: 2 = WAL
    return readSync(fd, head, 0, 2, 18) === 2 && head[0] === 2 && head[1] === 2
  } catch { return false } finally { if (fd !== undefined) closeSync(fd) }
}

/** What this whole process may take. SQLite's own limit does nothing in the builds of nodejs.org, which count no memory
 *  (SQLITE_DEFAULT_MEMSTATUS=0), so on Linux the kernel keeps one: what the process has by now, and ROOM_BYTES. Past it a
 *  read is out of memory. If it cannot be set, there is no reader. */
function limitMemory(): void {
  new DatabaseSync(':memory:').exec(`PRAGMA hard_heap_limit = ${SQLITE_BYTES}`)
  if (process.platform !== 'linux') return
  // Node reserves hundreds of MB that it does not use, and how much differs by machine
  const has = Number(/^VmData:\s+(\d+) kB$/m.exec(readFileSync('/proc/self/status', 'utf8'))![1]) * 1024
  execFileSync('prlimit', ['--pid', String(process.pid), `--data=${has + ROOM_BYTES}`], { stdio: 'ignore' })
}

function read(): void {
  limitMemory()
  const dbs = new Map<number, DatabaseSync>()
  const answer = (q: Read): string | undefined => {
    let db = dbs.get(q.id)
    if (!db) dbs.set(q.id, db = open(q.path))
    const s = db.prepare(q.sql)
    if (q.do === 'get') { const r = JSON.stringify(s.get(...q.args)); if (r && r.length > MAX_CHARS) throw new Error('too much to read'); return r }
    const rows: string[] = []
    let n = 0
    for (const r of s.iterate(...q.args)) {
      const j = JSON.stringify(r)
      if ((n += j.length) > MAX_CHARS || rows.length === MAX_ROWS) throw new Error('too much to read')
      rows.push(j)
    }
    return `[${rows.join()}]`
  }
  process.on('message', (q: Question) => {
    if (q.do === 'close') { dbs.get(q.id)?.close(); dbs.delete(q.id); return }
    let a: Answer
    try { a = { json: answer(q) } } catch (err) { a = { error: (err as Error).message } }
    process.send!(a)
  })
  process.on('disconnect', () => process.exit())
  process.send!('ready')
}

if (workerData?.brainRelay) keepTime(workerData.brainRelay as Relay)
else if (process.argv[2] === 'read-brains' && process.argv[1] === fileURLToPath(import.meta.url)) read()
