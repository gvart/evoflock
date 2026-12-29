import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statfsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { writeHouse, type Head, type Writer } from './house-file.ts'
import { copyDb, HOME_WITHOUT, KEEPER_NEVER, KEEPER_STAYS, liveDbs, MADE, movingDir, NIGHTLY_STAYS, ONE_WITHOUT, pack, readFileParts, versionHere, type Guest, type Manifest, type Of, type Places } from './house-parts.ts'
import type { Owner } from './creature-fs.ts'
import { pathsOf } from './creatures.ts'
import { Invalid } from './settings.ts'

/** Somebody whose mind and files are saved. `still`: does this in its turn, while nothing else opens its brain, and in a
 *  move also while its program does not run. */
export type Saved = Guest & { owner: Owner; copyMind(to: string): Promise<void>; still<T>(fn: () => Promise<T>): Promise<T> }
export type SaveOptions = {
  places: Places; at: number; moving: boolean; creatures: Saved[]; gone: number
  /** hears whose turn it is, and how large the file is so far */
  seen(what: { step: number; of: number; who: number | null }): void
  stop?: AbortSignal
  /** the least that stays free on this computer's disk */
  spare?: number
}
const SPARE = 1024 ** 3
const NO_ROOM = 'There is not enough room on the disk of this computer. Make some, and try again.'

/** Everything in one file, sealed as it is written: nothing of it is ever on the disk open, but for one database at a time that
 *  is on its way. Gives the size of the file. When it fails, nothing is left. */
export async function saveHouse(o: SaveOptions & { password: string }): Promise<number> {
  const dir = movingDir(o.places), half = join(dir, `${MADE}.part`)
  mkdirSync(dir, { recursive: true, mode: 0o750 })
  rmSync(half, { force: true })
  try {
    await saveInto(o, () => writeHouse(half, o.password))
    renameSync(half, join(dir, MADE))
    return statSync(join(dir, MADE)).size
  } catch (err) { rmSync(half, { force: true }); throw err }
}

/** All parts of the house, to whoever writes them. */
export async function saveInto(o: SaveOptions, open: () => Writer | Promise<Writer>): Promise<void> {
  const { places: p, creatures } = o, dir = movingDir(p), { roots } = p
  mkdirSync(dir, { recursive: true, mode: 0o750 })
  const one = join(dir, 'one.part')
  const room = () => { const s = statfsSync(dir); if (s.bavail * s.bsize < (o.spare ?? SPARE)) throw new Invalid(NO_ROOM) }
  rmSync(one, { force: true })
  room()
  const w = await open()
  const watch = setInterval(() => { try { room() } catch (err) { trouble ??= err as Error } }, 1000)
  let trouble: Error | null = null
  async function* checked(from: AsyncIterable<Buffer>) { for await (const b of from) { o.stop?.throwIfAborted(); if (trouble) throw trouble; yield b } }
  let n = 0
  const steps = 1 + creatures.length
  const step = (who: number | null) => o.seen({ step: ++n, of: steps, who })
  const part = (head: Head & { of: Of }, from: AsyncIterable<Buffer>) => w.part(head, checked(from))
  const tree = async (of: Of, from: string, t: Parameters<typeof pack>[1] & { creature?: number } = {}) => {
    const { creature, ...how } = t
    if (existsSync(from)) await part({ kind: 'tree', of, ...(creature === undefined ? {} : { creature }) }, pack(from, how))
  }
  /** `turn`: only the copy is made in it, and what is done with that takes as long as it takes */
  const db = async (of: Of, path: string, copy: (to: string) => Promise<void>, creature?: number, from?: string, turn: Saved['still'] = (fn) => fn()) => {
    // some are for the helper alone
    const st = from === undefined ? null : statSync(from)
    try { await turn(() => copy(one)); await part({ kind: 'db', of, path, ...(st ? { mode: st.mode & 0o777, root: st.uid === 0 } : {}), ...(creature === undefined ? {} : { creature }) }, readFileParts(one)) } finally { rmSync(one, { force: true }) }
  }
  try {
    const guests = creatures.map(({ id, name, uid, bornAt, awake, colours }): Guest => ({ id, name, uid, bornAt, awake, ...(colours ? { colours } : {}) }))
    await w.part({ kind: 'house', v: 1, at: o.at, moving: o.moving, creatures: guests, gone: o.gone, version: versionHere() } satisfies Manifest)
    step(null)
    const dbs = liveDbs(roots.keeperData)
    await tree('keeper', roots.keeperData, { without: [...KEEPER_STAYS, 'copies', ...dbs], never: KEEPER_NEVER })
    for (const f of dbs) await db('keeper', f, (to) => copyDb(join(roots.keeperData, f), to), undefined, join(roots.keeperData, f))
    // files in the folder of an ended life are as large as when it lived
    await tree('lives', roots.livesDir, { never: ['engine/node_modules'] })
    // where this home saves itself is its own matter: whoever starts from the copy must not go on saving over it
    for (const what of ['models', 'accounts', 'connections', 'keys'] as const) await tree(what, p[what], { without: NIGHTLY_STAYS })
    for (const f of existsSync(p.relay) ? readdirSync(p.relay).filter((x) => x.endsWith('.db')) : []) await db('relay', f, (to) => copyDb(join(p.relay, f), to))
    const envs = existsSync(roots.envDir) ? readdirSync(roots.envDir).filter((f) => /^\d+\.env$/.test(f)) : []
    if (envs.length) await tree('env', roots.envDir, { names: envs })
    for (const c of creatures) {
      step(c.id)
      const at = c.id === 1 ? { data: p.one.data, home: p.one.home } : pathsOf(roots, c.id)
      const mind = async (turn?: Saved['still']) => {
        try { await db('data', 'brain.db', c.copyMind, c.id, undefined, turn) } catch (err) { 
          o.stop?.throwIfAborted()
          throw trouble ?? ((err as NodeJS.ErrnoException).code === 'ENOSPC' ? err : new Invalid(`The mind of ${c.name ?? `creature ${c.id}`} could not be copied: ${(err as Error).message}`))
         }
        await tree('data', at.data, { creature: c.id, who: c.owner, without: ['brain.db', 'brain.db-wal', 'brain.db-shm', 'brain.db-journal', 'brain.db-copy', 'brain.db-copy-journal'] })
      }
      // on the computer itself some of its files may belong to root: it may do that there
      const home = () => tree('home', at.home, { creature: c.id, who: c.id === 1 ? null : c.owner, without: [...HOME_WITHOUT, ...(c.id === 1 ? ONE_WITHOUT : [])] })
      // a home can be large. Only in a move does everything else about it wait so long
      if (o.moving) await c.still(async () => { await mind(); await home() })
      else { await mind(c.still); await home() }
      if (c.id === 1 && existsSync(p.one.env)) await part({ kind: 'file', of: 'one-env' }, readFileParts(p.one.env))
    }
    await w.end()
  } catch (err) {
    w.drop()
    throw (err as NodeJS.ErrnoException).code === 'ENOSPC' ? new Invalid(NO_ROOM) : err
  } finally { clearInterval(watch); rmSync(one, { force: true }) }
}
