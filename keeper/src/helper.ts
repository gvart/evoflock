import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:net'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { utcStamp } from './clock.ts'

export type Command =
  | { do: 'pause' } | { do: 'resume' } | { do: 'wake-now' } | { do: 'message'; text: string }
  | { do: 'limits'; weeklyShare?: number; fiveHourReserve?: number; weeklyReserve?: number }
  | { do: 'backup' } | { do: 'restore'; name: string }
export type HelperEnv = { dataDir: string; backupDir: string; service(action: 'stop' | 'start'): void; clock: () => number }
export type Result = { ok: boolean; error?: string }

const KEEP = 14
const MAX_TEXT = 4000
const MAX_REQUEST = 16 * 1024
const BACKUP_NAME = /^brain-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.db$/
const LIMIT_KEYS = ['weeklyShare', 'fiveHourReserve', 'weeklyReserve'] as const

class Invalid extends Error {}

function parse(cmd: unknown): Command {
  if (typeof cmd !== 'object' || cmd === null || Array.isArray(cmd)) throw new Invalid('command must be an object')
  const o = cmd as Record<string, unknown>
  const keys = Object.keys(o)
  const only = (allowed: string[]) => {
    const extra = keys.filter((k) => k !== 'do' && !allowed.includes(k))
    if (extra.length) throw new Invalid(`unexpected fields: ${extra.join(', ')}`)
  }
  switch (o.do) {
    case 'pause': case 'resume': case 'wake-now': case 'backup':
      only([]); return { do: o.do }
    case 'message':
      only(['text'])
      if (typeof o.text !== 'string' || o.text.length === 0 || o.text.length > MAX_TEXT) throw new Invalid(`text must be a string of 1 to ${MAX_TEXT} characters`)
      return { do: 'message', text: o.text }
    case 'restore':
      only(['name'])
      if (typeof o.name !== 'string') throw new Invalid('name must be a string')
      return { do: 'restore', name: o.name }
    case 'limits': {
      only([...LIMIT_KEYS])
      const out: Record<string, number> = {}
      for (const k of LIMIT_KEYS) {
        if (!(k in o)) continue
        const v = o[k]
        if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) throw new Invalid(`${k} must be a number from 0 to 1`)
        out[k] = v
      }
      return { do: 'limits', ...out }
    }
    default: throw new Invalid('unknown command')
  }
}

/** Writes a whole file: a temp file in the same folder, then a rename. */
function writeWhole(path: string, data: string): void {
  mkdirSync(join(path, '..'), { recursive: true })
  const tmp = path + '.tmp'
  writeFileSync(tmp, data)
  renameSync(tmp, path)
}

export function listBackups(backupDir: string): string[] {
  if (!existsSync(backupDir)) return []
  return readdirSync(backupDir).filter((f) => BACKUP_NAME.test(f)).sort()
}

function integrity(path: string): boolean {
  let db: DatabaseSync | undefined
  try {
    db = new DatabaseSync(path, { readOnly: true })
    const rows = db.prepare('PRAGMA integrity_check').all() as { integrity_check: string }[]
    return rows.length === 1 && rows[0].integrity_check === 'ok'
  } catch {
    return false
  } finally {
    try { db?.close() } catch { /* ignore */ }
  }
}

function vacuumInto(from: string, to: string): void {
  const db = new DatabaseSync(from)
  try { db.prepare('VACUUM INTO ?').run(to) } finally { db.close() }
}

function backup(env: HelperEnv): void {
  mkdirSync(env.backupDir, { recursive: true })
  const target = join(env.backupDir, `brain-${utcStamp(env.clock())}.db`)
  vacuumInto(join(env.dataDir, 'brain.db'), target)
  if (!integrity(target)) {
    rmSync(target, { force: true })
    throw new Error('backup failed its integrity check and was deleted')
  }
  for (const old of listBackups(env.backupDir).slice(0, -KEEP)) rmSync(join(env.backupDir, old), { force: true })
}

function restore(env: HelperEnv, name: string): void {
  if (name.includes('/') || name.includes('..') || !listBackups(env.backupDir).includes(name)) throw new Invalid('no such backup')
  const source = join(env.backupDir, name)
  if (!integrity(source)) throw new Error('backup failed its integrity check; nothing was changed')
  const brain = join(env.dataDir, 'brain.db')
  env.service('stop')
  let failure: unknown
  try {
    const keep = join(env.backupDir, `before-restore-${utcStamp(env.clock())}.db`)
    try { vacuumInto(brain, keep) } catch { copyFileSync(brain, keep) }
    copyFileSync(source, brain)
    rmSync(brain + '-wal', { force: true })
    rmSync(brain + '-shm', { force: true })
  } catch (err) {
    failure = err
  }
  try {
    env.service('start')
  } catch (err) {
    failure ??= err
  }
  if (failure) throw failure
}

function limits(env: HelperEnv, patch: Record<string, number>): void {
  const path = join(env.dataDir, 'control', 'limits.json')
  let current: Record<string, unknown> = {}
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) current = parsed as Record<string, unknown>
  } catch { /* missing or unreadable: start fresh */ }
  writeWhole(path, JSON.stringify({ ...current, ...patch }))
}

export function handle(cmd: unknown, env: HelperEnv): Result {
  let c: Command
  try { c = parse(cmd) } catch (err) { return { ok: false, error: (err as Error).message } }
  const control = join(env.dataDir, 'control')
  try {
    switch (c.do) {
      case 'pause': writeWhole(join(control, 'pause'), ''); break
      case 'resume': rmSync(join(control, 'pause'), { force: true }); break
      case 'wake-now': writeWhole(join(control, 'wake-now'), ''); break
      case 'message': writeWhole(join(control, 'inbox', `${env.clock()}-${randomBytes(4).toString('hex')}.json`), JSON.stringify({ text: c.text })); break
      case 'limits': { const { do: _do, ...patch } = c; limits(env, patch as Record<string, number>); break }
      case 'backup': backup(env); break
      case 'restore': restore(env, c.name); break
    }
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/** One JSON line in, one JSON line out, per connection. */
export function startHelper(opts: { socketPath: string; env: HelperEnv }): Promise<Server> {
  rmSync(opts.socketPath, { force: true })
  const server = createServer((socket) => {
    let buf = ''
    let done = false
    const reply = (r: Result) => { if (!done) { done = true; socket.end(JSON.stringify(r) + '\n') } }
    socket.setEncoding('utf8')
    socket.setTimeout(10_000, () => socket.destroy())
    socket.on('error', () => { /* client went away */ })
    socket.on('data', (chunk: string) => {
      if (done) return
      buf += chunk
      const nl = buf.indexOf('\n')
      if (nl >= 0 && nl <= MAX_REQUEST) {
        let cmd: unknown
        try { cmd = JSON.parse(buf.slice(0, nl)) } catch { return reply({ ok: false, error: 'invalid JSON' }) }
        return reply(handle(cmd, opts.env))
      }
      if (buf.length > MAX_REQUEST) reply({ ok: false, error: 'request too large' })
    })
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(opts.socketPath, () => {
      try { chmodSync(opts.socketPath, 0o660) } catch (err) { return reject(err) }
      resolve(server)
    })
  })
}
