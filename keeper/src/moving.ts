import { spawnSync } from 'node:child_process'
import { chmodSync, chownSync, existsSync, mkdirSync, readFileSync, rmSync, statfsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { ACCOUNTS_DIR } from './central-accounts.ts'
import { CONNECTIONS_DIR } from './connection-store.ts'
import { readAs, writeAs, type Owner } from './creature-fs.ts'
import type { Roots } from './creatures.ts'
import { BadFile, DAMAGED, openKey, readHouse } from './house-file.ts'
import { accounts, ARRIVED, COMING, FAILED, MADE, markerFile, movingDir, SETTLING, isLater, versionHere, type Manifest, type Marker, type Places } from './house-parts.ts'
import { saveHouse, saveInto, type Saved } from './house-save.ts'
import type { NightlyOptions } from './nightly.ts'
import { Refused } from './minds.ts'
import { MODELS_DIR } from './models.ts'
import { readArrived, writeJson, type Arrived } from './move-in.ts'
import { rootsFromEnv } from './names.ts'
import { keyFor } from './seal.ts'
import { Invalid } from './settings.ts'
import { readSetup } from './setup.ts'

/** Saving the whole house in one file, and starting a house from such a file. */
export type MoveCommand = { do: 'house-state' } | { do: 'house-save'; password: unknown; moving: unknown } | { do: 'house-drop' } | { do: 'house-open'; password: unknown } | { do: 'house-in' } | { do: 'house-leave' } | { do: 'house-go' }
export type HouseFile = {
  /** nobody ever lived here, so a file may be brought */
  empty: boolean
  saving: { step: number; of: number; who: number | null; bytes: number; moving: boolean } | null
  /** the file that is ready to be downloaded, and when it is taken away again */
  made: { at: number; size: number; moving: boolean; until: number } | null
  /** when a file was last made, wherever it is now */
  last: { at: number; moving: boolean } | null
  /** why the last one was not made */
  error: string | null
  /** a file that was brought. bytes: how far it is read. holds: known when all of it was found whole */
  coming: { size: number; reading: boolean; bytes: number; error: string | null; holds: { at: number; moving: boolean; gone: number; creatures: { id: number; name: string | null; bornAt: number; colours?: string[] }[] } | null } | null
  /** those who moved in and sleep. ready: they can go on. trouble: why one cannot yet */
  arrived: { saved: number; go: boolean; waiting: { id: number; ready: boolean; trouble: string | null }[] } | null
  /** why the last file that was brought could not move in */
  failed: string | null
}

/** Stands there as long as the house is being saved, with those who were put to sleep for it. */
const SAVING = 'saving.json'
const KEPT_MS = 24 * 3_600_000, AGAIN_MS = 60_000
export const MIN_PASSWORD = 12

export function placesHere(keeperData: string, env = process.env): Places {
  return {
    roots: rootsFromEnv(keeperData),
    one: { can: env.BARE_HOST !== 'off', home: env.CREATURE_HOME ?? '/home/creature', data: env.CREATURE_DATA ?? '/var/lib/creature', env: '/etc/creature.env' },
    models: MODELS_DIR, accounts: ACCOUNTS_DIR, connections: CONNECTIONS_DIR, keys: join(keyFor(ACCOUNTS_DIR, 'x'), '..'), relay: '/var/lib/keeper-relay',
  }
}

export type MoveOptions = {
  places: Places
  /** starts everything here again, and with that what waits is unpacked first */
  begin(): void
  spare?: number
  /** for tests: another store, and no rests */
  nightly?: Pick<NightlyOptions, 'rest' | 'store'>
}
/** What the steward knows of those who live here. */
export type Home = {
  clock(): number
  roots: Roots
  /** everybody who lives here now */
  guests(moving: boolean): Promise<Saved[]>
  gone(): number
  /** whether anybody lives here, or ever did */
  used(): boolean
  pause(id: number): Promise<void>
  resume(id: number): Promise<void>
  paused(id: number): boolean
  where(id: number): { data: string; owner: Owner } | null
  /** gets the packages of its engine and starts its program */
  ready(id: number): Promise<void>
  /** whether the home is saving itself for the night right now (nightly.ts): one at a time */
  nightly?(): boolean
}

const day = (ms: number) => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
const readJson = <T>(f: string): T | null => { try { return JSON.parse(readFileSync(f, 'utf8')) as T } catch { return null } }

export function makeMoving(o: MoveOptions, h: Home) {
  const p = o.places, dir = movingDir(p), at = (f: string) => join(dir, f)
  let saving: (NonNullable<HouseFile['saving']> & { stop: AbortController }) | null = null
  let error: string | null = null
  let coming: { reading: boolean; bytes: number; error: string | null; manifest: Manifest | null; key: Buffer | null; of: string } | null = null
  const folder = () => {
    mkdirSync(dir, { recursive: true })
    const k = accounts()?.keeper
    if (k) chownSync(dir, k.uid, k.gid)
    chmodSync(dir, 0o750)
  }
  const size = (f: string) => { try { return statSync(at(f)).size } catch { return 0 } }
  const stamp = (f: string) => { try { const s = statSync(at(f)); return `${s.ino} ${s.size} ${s.mtimeMs}` } catch { return '' } }
  const made = (): HouseFile['made'] => {
    const m = readJson<{ at: number; size: number; moving: boolean; until: number }>(at('made.json'))
    return m && existsSync(at(MADE)) ? m : null
  }
  const dropMade = () => { for (const f of [MADE, 'made.json']) rmSync(at(f), { force: true }) }
  const dropComing = () => { coming = null; rmSync(at(COMING), { force: true }) }
  const empty = () => !h.used() && !readArrived(p)

  function view(): HouseFile {
    const m = made(), a = readArrived(p), c = existsSync(at(COMING)) ? coming ?? { reading: false, bytes: 0, error: null, manifest: null } : null
    return {
      empty: empty(), saving: saving && { step: saving.step, of: saving.of, who: saving.who, bytes: size(`${MADE}.part`), moving: saving.moving },
      made: m, last: readJson<HouseFile['last']>(at('last.json')), error,
      coming: c && { size: size(COMING), reading: c.reading, bytes: c.bytes, error: c.error, holds: c.manifest && !c.reading ? { at: c.manifest.at, moving: c.manifest.moving, gone: c.manifest.gone, creatures: c.manifest.creatures.map(({ id, name, bornAt, colours }) => ({ id, name, bornAt, ...(colours ? { colours } : {}) })) } : null },
      arrived: a && { saved: a.saved, go: a.go, waiting: a.waiting.map((id) => ({ id, ready: !a.enable.includes(id), trouble: a.trouble[id] ?? null })) },
      failed: readJson<{ error: string }>(at(FAILED))?.error ?? null,
    }
  }

  const password = (v: unknown): string => {
    if (typeof v !== 'string' || [...v].length < MIN_PASSWORD || v.length > 200) throw new Refused(400, `the password must be ${MIN_PASSWORD} to 200 characters`)
    return v
  }

  /** When this program or the computer went off while the house was being saved: whoever was put to sleep for it goes on. */
  async function afterCut(): Promise<void> {
    const cut = readJson<{ asleep: number[] }>(at(SAVING))
    if (!cut || saving) return
    // the file was whole already: then they sleep because they moved
    if (!made()) {
      for (const f of [`${MADE}.part`, 'one.part']) rmSync(at(f), { force: true })
      error = 'It was cut off, because Evoflock or this computer was started anew. Everybody goes on as before. Start it again when you like.'
      for (const id of cut.asleep) if (h.paused(id)) await h.resume(id)
    }
    rmSync(at(SAVING), { force: true })
  }

  async function save(secret: string, moving: boolean): Promise<void> {
    const stop = new AbortController(), mine: number[] = []
    const s = saving = { step: 0, of: 1, who: null as number | null, bytes: 0, moving, stop }
    error = null
    try {
      folder()
      dropMade()
      writeJson(at(SAVING), { asleep: [] })
      const creatures = await h.guests(moving), when = h.clock()
      // before anything is copied: from here on nobody goes on living in two places
      if (moving) for (const c of creatures) if (c.awake) { writeJson(at(SAVING), { asleep: [...mine, c.id] }); await h.pause(c.id); mine.push(c.id) }
      const n = await saveHouse({ places: p, password: secret, at: when, moving, creatures, gone: h.gone(), stop: stop.signal, seen: (x) => { Object.assign(s, x) }, ...(o.spare === undefined ? {} : { spare: o.spare }) })
      writeJson(at('made.json'), { at: when, size: n, moving, until: h.clock() + KEPT_MS })
      writeJson(at('last.json'), { at: when, moving })
    } catch (err) {
      for (const id of mine) try { await h.resume(id) } catch (e) { console.error(`creature ${id} could not go on:`, (e as Error).message) }
      if (!stop.signal.aborted) {
        console.error('the house could not be saved:', (err as Error).message)
        error = err instanceof Invalid ? err.message : 'It could not be saved. The log on this computer has the details.'
      }
    } finally { rmSync(at(SAVING), { force: true }); saving = null }
  }

  /** Reads all of it once before anything here is touched. */
  async function look(secret: string): Promise<void> {
    const c: NonNullable<typeof coming> = { reading: true, bytes: 0, error: null, manifest: null, key: null, of: stamp(COMING) }
    coming = c
    try {
      const key = await openKey(at(COMING), secret)
      let bytes = 0, manifest: Manifest | null = null
      for await (const { head, data } of readHouse(at(COMING), key, (n) => { c.bytes = n })) {
        if (coming !== c) return
        if (head.kind === 'house') {
          manifest = head as unknown as Manifest
          const here = versionHere()
          if ((head as { v?: unknown }).v !== 1 || (here && manifest.version && isLater(manifest.version, here))) throw new BadFile(`This file was made by a newer version${manifest.version ? ` (${manifest.version})` : ''}. Bring this one up to date first.`)
          if (!p.one.can && manifest.creatures.some((x) => x.id === 1)) throw new BadFile(`${manifest.creatures.find((x) => x.id === 1)!.name ?? 'One of them'} lives directly on its computer, not in a container, and this house has only containers. Start from this file on a computer that Evoflock was installed on without them.`)
        }
        for await (const b of data) bytes += b.length
      }
      if (!manifest) throw new BadFile(DAMAGED)
      for (const f of [p.roots.keeperData, p.roots.creaturesDir]) if (existsSync(f)) { const s = statfsSync(f); if (s.bavail * s.bsize < bytes * 1.05 + (o.spare ?? 512 * 1024 ** 2)) throw new BadFile(`There is not enough room on the disk of this computer: it takes ${Math.ceil(bytes / 1e9)} GB.`) }
      if (stamp(COMING) !== c.of) throw new BadFile(DAMAGED)
      c.key = key; c.manifest = manifest
    } catch (err) {
      if (!(err instanceof BadFile)) console.error('the file could not be read:', (err as Error).message)
      c.error = err instanceof BadFile ? err.message : 'The file could not be read. The log on this computer has the details.'
    } finally { c.reading = false }
  }

  function goIn(): void {
    const c = coming
    if (!c?.manifest || !c.key || c.reading || stamp(COMING) !== c.of) throw new Refused(409, 'open the file first')
    if (!empty()) throw new Refused(409, 'somebody lives here already')
    mkdirSync(p.roots.envDir, { recursive: true, mode: 0o700 })
    writeJson(markerFile(p), { key: c.key.toString('base64'), at: c.manifest.at, tries: 0, passwordChanged: readSetup(p.roots.keeperData).passwordChanged, creatures: c.manifest.creatures } satisfies Marker, 0o600)
    o.begin()
  }

  const again = new Map<number, number>()
  let settling = false
  const change = (fn: (a: Arrived) => void) => { const a = readArrived(p); if (a) { fn(a); writeJson(at(ARRIVED), a) } }
  function tell(id: number, saved: number): void {
    const w = h.where(id)
    if (!w) return
    const file = join(w.data, 'control', 'notice.json')
    let before = ''
    try { before = String((JSON.parse(readAs(w.owner, w.data, file) || '{}') as { text?: unknown }).text ?? '') } catch { /* no notice */ }
    const text = `You were asleep until now. All you are and have was saved on ${day(saved)} UTC and brought back from there, maybe on another computer than before. Whatever happened after that time is not with you. A program that you installed outside of your home folder may be missing.`
    writeAs(w.owner, w.data, file, JSON.stringify({ text: before ? `${before}\n\n${text}` : text }))
  }

  return {
    async handle(c: Record<string, unknown>): Promise<HouseFile> {
      const extra = Object.keys(c).filter((k) => !['do', ...(c.do === 'house-save' ? ['password', 'moving'] : c.do === 'house-open' ? ['password'] : [])].includes(k))
      if (extra.length) throw new Refused(400, `unexpected fields: ${extra.join(', ')}`)
      switch (c.do) {
        case 'house-state': break
        case 'house-save': {
          const secret = password(c.password)
          if (typeof c.moving !== 'boolean') throw new Refused(400, 'moving must be true or false')
          if (saving || h.nightly?.()) throw new Refused(409, saving ? 'the house is being saved already' : 'the home is being saved for the night right now; try again when that is done')
          if (!h.used()) throw new Refused(409, 'nobody lives here yet')
          if (readArrived(p)?.enable.length) throw new Refused(409, 'those who moved in are not at home yet; try again in some minutes')
          await afterCut()
          void save(secret, c.moving)
          break
        }
        case 'house-drop': saving?.stop.abort(); dropMade(); error = null; break
        case 'house-open':
          if (typeof c.password !== 'string' || !c.password || c.password.length > 1000) throw new Refused(400, 'the password is missing')
          if (!empty()) throw new Refused(409, 'somebody lives here already')
          if (!existsSync(at(COMING))) throw new Refused(409, 'there is no file yet')
          if (coming?.reading) throw new Refused(409, 'the file is being read already')
          rmSync(at(FAILED), { force: true })
          void look(c.password)
          break
        case 'house-in': goIn(); break
        case 'house-leave': dropComing(); rmSync(at(FAILED), { force: true }); break
        case 'house-go':
          if (!readArrived(p)) throw new Refused(409, 'nobody waits')
          change((a) => { a.go = true })
          void this.settle()
          break
        default: throw new Refused(400, 'unknown command')
      }
      return view()
    },
    /** What the nightly copy needs of this. */
    nightly: {
      places: p, clock: () => h.clock(), empty, used: () => h.used(), busy: () => saving !== null || existsSync(at(ARRIVED)), ...(o.spare === undefined ? {} : { spare: o.spare }),
      async save(open, seen, stop) {
        const creatures = await h.guests(false), when = h.clock(), gone = h.gone()
        folder()
        await saveInto({ places: p, at: when, moving: false, creatures, gone, stop, seen, ...(o.spare === undefined ? {} : { spare: o.spare }) }, () => open({ at: when, gone, creatures: creatures.map(({ id, name, uid, bornAt, awake, colours }) => ({ id, name, uid, bornAt, awake, ...(colours ? { colours } : {}) })) }))
      },
      came: (secret) => { rmSync(at(FAILED), { force: true }); folder(); void look(secret) },
    } satisfies NightlyOptions as NightlyOptions,
    /** While those who came here sleep, nothing else begins with them. */
    held: (): boolean => existsSync(at(ARRIVED)),
    /** Every few seconds: whoever came gets what its program needs, and goes on when its person said so. */
    async settle(): Promise<void> {
      if (settling) return
      settling = true
      try {
        await afterCut()
        const m = made()
        if (m && h.clock() > m.until) dropMade()
        const a = readArrived(p)
        if (!a) return rmSync(at(SETTLING), { force: true })
        for (const id of a.enable) {
          if (Date.now() < (again.get(id) ?? 0)) continue
          try {
            await h.ready(id)
            again.delete(id)
            change((x) => { x.enable = x.enable.filter((n) => n !== id); delete x.trouble[id] })
          } catch (err) {
            if (!again.has(id)) console.error(`creature ${id} is not at home yet:`, (err as Error).message)
            again.set(id, Date.now() + AGAIN_MS)
            change((x) => { x.trouble[id] = err instanceof Invalid ? err.message : 'What its program needs could not be fetched. It is tried again every minute; this computer has to be on the internet for it.' })
          }
        }
        // each had its turn: an update may come to those who are ready
        rmSync(at(SETTLING), { force: true })
        for (const id of readArrived(p)?.waiting ?? []) {
          const now = readArrived(p)!
          if (now.enable.includes(id)) continue
          if (h.paused(id)) {
            if (!now.go) continue
            tell(id, now.saved)
            await h.resume(id)
          }
          // or it was let go on from its own page
          change((x) => { x.waiting = x.waiting.filter((n) => n !== id) })
        }
        const left = readArrived(p)
        if (left && !left.waiting.length && !left.enable.length) rmSync(at(ARRIVED), { force: true })
      } finally { settling = false }
    },
  }
}
export type Moving = ReturnType<typeof makeMoving>

/** Its engine's packages from an engine of ours, for one that may not fetch any: only when its list of them is the same. As
 *  its own user, which can read the other engine. */
export function samePackages(from: string, engine: string, owner: Owner): void {
  const r = spawnSync('sh', ['-c', 'cmp -s "$1/package.json" "$2/package.json" && cmp -s "$1/package-lock.json" "$2/package-lock.json" || exit 9; rm -rf "$2/node_modules" && cp -R "$1/node_modules" "$2/node_modules"', 'sh', from, engine],
    { ...(process.getuid?.() === 0 ? { uid: owner.uid, gid: owner.gid } : {}), cwd: '/', env: { PATH: '/usr/local/bin:/usr/bin:/bin' }, stdio: 'ignore', timeout: 300_000 })
  if (r.status === 9) throw new Invalid('It may not use the internet or start programs, and it has its own list of packages, so they cannot be fetched for it. Allow it both under Costs and safety for a moment.')
  if (r.status !== 0) throw new Error('its packages could not be copied')
}
