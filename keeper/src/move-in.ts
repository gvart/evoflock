import { chmodSync, chownSync, createWriteStream, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { readHouse, type Head } from './house-file.ts'
import { accounts, ARRIVED, COMING, FAILED, FOLLOW, KEEPER_STAYS, markerFile, movingDir, SETTLING, unpack, type Marker, type Places } from './house-parts.ts'
import type { Owner } from './creature-fs.ts'
import { FIRST_UID, pathsOf, readRegistry, writeRegistry } from './creatures.ts'
import { readLives } from './lives.ts'
import { note } from './note.ts'
import { pause } from './pause.ts'
import { readSetup, writeSetup } from './setup.ts'

/** Who came here and is not at home yet. `enable`: their program is still to be made ready and started; `waiting`: they sleep
 *  until their person lets them go on; `go`: that was said. */
export type Arrived = { saved: number; came: number; waiting: number[]; enable: number[]; go: boolean; trouble: Record<string, string> }

const TRIES = 2
const readJson = <T>(f: string): T | null => { try { return JSON.parse(readFileSync(f, 'utf8')) as T } catch { return null } }
export function writeJson(f: string, v: unknown, mode = 0o640): void { writeFileSync(`${f}.tmp`, JSON.stringify(v), { mode }); renameSync(`${f}.tmp`, f) }
export const readMarker = (p: Places) => readJson<Marker>(markerFile(p))
export const readArrived = (p: Places) => readJson<Arrived>(join(movingDir(p), ARRIVED))

/** Unpacks the file that waits, if one does, before anything here runs. Whatever cuts it short, the next start begins again:
 *  all it writes over is a house where nobody ever lived. When it cannot be done, that house is empty again and says why. */
export async function moveIn(p: Places, now: () => number = Date.now, say: (s: string) => void = console.log): Promise<boolean> {
  const m = readMarker(p)
  if (!m) return false
  const dir = movingDir(p), file = join(dir, COMING)
  const fail = (why: string) => {
    say(`the house could not move in: ${why}`)
    clear(p, m)
    writeSetup(p.roots.keeperData, { setupDone: false, passwordChanged: m.passwordChanged, choices: {} })
    writeJson(join(dir, FAILED), { at: now(), error: why })
  }
  try {
    if (!existsSync(file)) fail('The file is not here any more.')
    else if (m.tries >= TRIES) fail('It broke off twice. Look whether there is enough room on the disk of this computer.')
    else {
      writeJson(markerFile(p), { ...m, tries: m.tries + 1 }, 0o600)
      say('a house moves in; this can take some minutes')
      clear(p, m)
      try { await fill(p, m, file); settleIn(p, m, now()) } catch (err) { console.error(err); fail((err as Error).message); }
    }
  } finally {
    rmSync(markerFile(p), { force: true })
    rmSync(file, { force: true })
    give([dir, ...readdirSync(dir).map((f) => join(dir, f))], accounts()?.keeper)
  }
  return existsSync(join(dir, ARRIVED))
}

const give = (files: string[], who?: Owner) => { if (who) for (const f of files) try { chownSync(f, who.uid, who.gid) } catch { /* it is gone */ } }
const inside = (dir: string, but: string[] = []) => (existsSync(dir) ? readdirSync(dir).filter((f) => !but.includes(f)).map((f) => join(dir, f)) : [])
const oneComes = (m: Marker) => m.creatures.some((c) => c.id === 1)

/** Nothing of what was here, or came half. */
function clear(p: Places, m: Marker): void {
  const { roots } = p
  for (const f of [...inside(roots.keeperData, KEEPER_STAYS), ...inside(roots.creaturesDir), ...inside(roots.livesDir), ...inside(p.models), ...inside(p.accounts), ...inside(p.connections), ...inside(p.keys),
    ...inside(p.relay).filter((x) => /\.db(-\w+)?$/.test(x)), ...inside(roots.envDir).filter((x) => /\/\d+\.env$/.test(x)),
    ...(oneComes(m) ? [...inside(p.one.data), join(p.one.home, 'engine'), join(p.one.home, 'home')] : [])]) rmSync(f, { recursive: true, force: true })
}

async function fill(p: Places, m: Marker, file: string): Promise<void> {
  const { roots } = p, who = accounts()
  const ownerOf = (id: number): Owner => (id === 1 ? (({ uid, gid }) => ({ uid, gid }))(lstatSync(p.one.data)) : { uid: m.creatures.find((c) => c.id === id)!.uid ?? FIRST_UID + id, gid: m.creatures.find((c) => c.id === id)!.uid ?? FIRST_UID + id })
  const make = (dir: string, o: Owner | undefined, mode: number) => { mkdirSync(dir, { recursive: true }); give([dir], o); chmodSync(dir, mode) }
  const write = async (to: string, from: AsyncIterable<Buffer>, o: Owner | undefined, mode: number) => {
    for (const x of ['', '-wal', '-shm', '-journal']) rmSync(to + x, { force: true })
    await pipeline(from, createWriteStream(`${to}.tmp`, { mode, flush: true }))
    give([`${to}.tmp`], o); chmodSync(`${to}.tmp`, mode)
    renameSync(`${to}.tmp`, to)
  }
  const top: Partial<Record<string, string>> = { keeper: roots.keeperData, lives: roots.livesDir, models: p.models, accounts: p.accounts, connections: p.connections, keys: p.keys, env: roots.envDir }
  const place = (h: Head): { id: number; data: string; home: string } => {
    const id = h.creature as number
    if (!m.creatures.some((c) => c.id === id)) throw new Error('the file has the things of somebody who is not in its list')
    return id === 1 ? { id, data: p.one.data, home: p.one.home } : { id, ...pathsOf(roots, id) }
  }
  let end = false
  for await (const { head: h, data } of readHouse(file, Buffer.from(m.key, 'base64'))) {
    if (h.kind === 'house') { end = true; continue }
    if (h.kind === 'tree' && top[String(h.of)]) { mkdirSync(top[String(h.of)]!, { recursive: true }); await unpack(top[String(h.of)]!, data, undefined, h.of === 'keeper' ? KEEPER_STAYS : []) }
    else if (h.kind === 'db' && (h.of === 'keeper' || h.of === 'relay')) {
      const path = normalize(String(h.path)), root = h.of === 'keeper' ? roots.keeperData : p.relay
      if (path.startsWith('..') || path.startsWith('/')) throw new Error('the file has a name that leads out of its folder')
      mkdirSync(dirname(join(root, path)), { recursive: true })
      await write(join(root, path), data, who?.[h.root === true ? 'root' : h.of], h.of === 'relay' ? 0o600 : typeof h.mode === 'number' ? h.mode & 0o660 : 0o640)
    } else if ((h.kind === 'tree' || h.kind === 'db') && (h.of === 'data' || h.of === 'home')) {
      const at = place(h), o = ownerOf(at.id)
      if (at.id !== 1) { mkdirSync(roots.creaturesDir, { recursive: true }); chmodSync(roots.creaturesDir, 0o755); mkdirSync(join(at.data, '..'), { recursive: true }); chmodSync(join(at.data, '..'), 0o711); make(at.data, who ? o : undefined, 0o700); make(at.home, who ? o : undefined, 0o700) }
      if (h.kind === 'db') await write(join(at.data, 'brain.db'), data, who ? o : undefined, 0o640)
      // its own files are written as it: whatever they are, they get no more rights than it has
      else await unpack(h.of === 'data' ? at.data : at.home, data, at.id === 1 && h.of === 'home' ? null : o)
    } else if (h.kind === 'file' && h.of === 'one-env' && p.one.can) await write(p.one.env, data, undefined, 0o600)
  }
  if (!end) throw new Error('the file says nothing of who is in it')
}

/** Everybody is there: now they sleep until they are let go on, and no day of that counts for their lives. */
function settleIn(p: Places, m: Marker, now: number): void {
  const { roots } = p, who = accounts(), dir = movingDir(p)
  const list = readRegistry(roots.keeperData)
  const enable = [...m.creatures.filter((c) => c.id === 1), ...list.filter((c) => c.enabled && m.creatures.some((g) => g.id === c.id))].map((c) => c.id)
  writeRegistry(roots.keeperData, list.map((c) => ({ ...c, enabled: false, containerId: null })))
  give([join(roots.keeperData, 'creatures.json')], who?.keeper)
  const waiting: number[] = []
  for (const c of m.creatures) {
    const at = c.id === 1 ? { data: p.one.data, keeper: roots.keeperData } : pathsOf(roots, c.id), st = lstatSync(at.data), owner = { uid: st.uid, gid: c.id === 1 ? st.gid : st.uid }
    if (c.awake && readLives(at.keeper).some((l) => l.diedAt === null)) {
      pause({ dataDir: at.data, keeperData: at.keeper, owner, clock: () => m.at }, null)
      give([join(at.keeper, 'pause.json')], who?.keeper)
      waiting.push(c.id)
    }
    // read by the keeper through its group, also what is written there from now on
    if (who && c.id !== 1) forAll(at.data, (f, isDir) => { chownSyncL(f, st.uid, who.keeper.gid); if (isDir) chmodSync(f, (lstatSync(f).mode & 0o777) | 0o2000) })
  }
  const text = `Everybody here came from a file that was saved on ${new Date(m.at).toISOString().slice(0, 16).replace('T', ' ')} UTC`
  for (const k of [roots.keeperData, ...m.creatures.filter((c) => c.id !== 1).map((c) => pathsOf(roots, c.id).keeper)]) {
    const f = join(k, 'events.db')
    try { note(f, 'owner-update', text, () => now) } catch (err) { console.error('note failed:', (err as Error).message) }
    give([f, `${f}-wal`, `${f}-shm`], who?.keeper)
  }
  // the password is the one of this house
  writeSetup(roots.keeperData, { ...readSetup(roots.keeperData), setupDone: true, passwordChanged: m.passwordChanged })
  give([join(roots.keeperData, 'setup.json')], who?.keeper)
  // the next version of the engine has to follow the one they brought
  writeFileSync(join(dir, FOLLOW), '')
  writeFileSync(join(dir, SETTLING), '')
  rmSync(join(dir, FAILED), { force: true })
  writeJson(join(dir, ARRIVED), { saved: m.at, came: now, waiting, enable, go: false, trouble: {} } satisfies Arrived)
}

const chownSyncL = (f: string, uid: number, gid: number) => { if (!lstatSync(f).isSymbolicLink()) chownSync(f, uid, gid) }
/** Folders before what is in them; no link is followed. */
function forAll(dir: string, fn: (f: string, isDir: boolean) => void): void {
  fn(dir, true)
  for (const e of readdirSync(dir, { withFileTypes: true })) { const f = join(dir, e.name); if (e.isDirectory()) forAll(f, fn); else if (e.isFile()) fn(f, false) }
}
