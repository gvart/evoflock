import { chownSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statfsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BadFile, fileOfRow, rowOf, type Writer } from './house-file.ts'
import { accounts, COMING, movingDir, versionHere, type Guest, type Places } from './house-parts.ts'
import { Refused } from './minds.ts'
import { writeJson } from './move-in.ts'
import { daysIn, keysOf, newOwner, openStore, ownerOf, readBack, saveDay, stillOurs, Taken, tidy, type Day, type Keys } from './nightly-store.ts'
import { s3, StoreTrouble, type Bucket, type Store } from './s3.ts'
import { fromCode } from './s3-serve.ts'
import { readSealed, writeSealed, type Place } from './seal.ts'
import { Invalid } from './settings.ts'

/** Saving the whole home every night by itself, in a place away from this computer, and getting it back from there. The place
 *  is any S3 storage or another home; only what changed since the night before is sent (nightly-store.ts). */
export type NightlyCommand = { do: 'nightly-state' } | { do: 'nightly-start'; place: unknown; password: unknown; over?: unknown } | { do: 'nightly-now' } | { do: 'nightly-stop' } | { do: 'nightly-hour'; hour: unknown } | { do: 'nightly-off' }
  | { do: 'nightly-look'; place: unknown; password: unknown } | { do: 'nightly-fetch'; id: unknown }
export type Copy = { id: string; at: number; size: number; sent: number; names: string[] }
export type NightlyView = {
  /** where it is saved, without what opens it; null when it is not */
  place: { kind: 's3' | 'home'; address: string; bucket: string; folder: string } | null
  hour: number
  running: { phase: 'look' | 'save' | 'tidy'; step: number; of: number; who: number | null; read: number; sent: number } | null
  last: { at: number; size: number; sent: number } | null
  /** why the last try failed. taken: another home saves there now, and it is not tried again */
  failed: { at: number; error: string; taken?: true } | null
  copies: Copy[]; stored: number
  /** a copy that is on its way into this new home, and why the last one did not come */
  getting: { have: number; of: number } | null; lost: string | null
}
type Kind = 's3' | 'home'
/** What is remembered in the keeper's folder, where the pages can see it too. */
export type NightlyState = Pick<NightlyView, 'place' | 'hour' | 'last' | 'failed' | 'copies' | 'stored'> & { since: number; tried: number; /** stopped by its person: it goes on the next night */ stopped?: number }
type Secret = { kind: Kind; bucket: Bucket; master: string; mine: string }

const HOUR = 3_600_000, DAY = 24 * HOUR
export const STATE = 'nightly.json'
export const readNightly = (keeperData: string): NightlyState | null => { try { return JSON.parse(readFileSync(join(keeperData, STATE), 'utf8')) as NightlyState } catch { return null } }
/** What its person has to hear: a home that was not saved for more than a day, or that no longer can be. */
export function nightlyTrouble(s: NightlyState | null, now: number): { at: number; text: string } | null {
  if (!s?.place) return null
  if (s.failed?.taken) return { at: s.failed.at, text: 'This home is no longer saved every night: another one saves to the same place. See Backup.' }
  const from = s.last?.at ?? s.since, days = Math.floor((now - from) / DAY)
  return now - from > 30 * HOUR ? { at: from, text: `This home was not saved for ${days <= 1 ? 'more than a day' : `${days} days`}. ${s.failed?.error ?? ''} See Backup.`.replace('  ', ' ') } : null
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const bad = (error: string) => new Refused(400, error)
/** A place as the page sends it. */
export function checkPlace(v: unknown): { kind: Kind; bucket: Bucket } {
  if (!isObj(v)) throw bad('say where')
  const t = (k: string, most: number) => { const x = v[k] ?? ''; if (typeof x !== 'string' || x.length > most) throw bad(`${k} is no text, or too long`); return x.trim() }
  if (v.kind === 'home') {
    const b = fromCode(t('code', 2000))
    if (!b) throw bad('This is not a code of another home. Copy all of it.')
    return { kind: 'home', bucket: b }
  }
  if (v.kind !== 's3') throw bad('kind must be s3 or home')
  let u: URL
  try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(t('address', 500)) ? t('address', 500) : `https://${t('address', 500)}`) } catch { throw bad('This address can’t be read. It looks like https://minio.example.home:9000.') }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.search || u.hash) throw bad('This address can’t be read. It looks like https://minio.example.home:9000.')
  const bucket = t('bucket', 100), folder = t('folder', 200).replace(/^\/+|\/+$/g, ''), key = t('key', 300), secret = t('secret', 1000), region = t('region', 40), ca = t('ca', 50_000)
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{1,99}$/.test(bucket)) throw bad('A name of a bucket has only letters, digits, dots and dashes.')
  if (folder && (!/^[\w.-]+(\/[\w.-]+)*$/.test(folder) || /(^|\/)\.\.?(\/|$)/.test(folder))) throw bad('A name of a folder has only letters, digits, dots, dashes and underscores.')
  if (!key || !secret || /\s/.test(key) || /\s/.test(secret)) throw bad('Both keys are needed, without spaces.')
  if (region && !/^[a-z0-9-]+$/.test(region)) throw bad('This is not the name of a region.')
  if (ca && !/^-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----$/.test(ca)) throw bad('This is not a certificate. It begins with -----BEGIN CERTIFICATE-----.')
  return { kind: 's3', bucket: { address: u.origin + u.pathname.replace(/\/+$/, ''), bucket, folder, key, secret, ...(region ? { region } : {}), ...(ca ? { ca } : {}) } }
}

export type NightlyOptions = {
  places: Places; clock(): number; spare?: number
  /** ms of nothing after so many ms of work; without it, as long as the work took */
  rest?(ms: number): number
  store?(b: Bucket, signal?: AbortSignal): Store
  /** writes all of the home to `open()`; throws when it is being saved in a file */
  save(open: (about: { at: number; creatures: Guest[]; gone: number }) => Promise<Writer>, seen: (s: { step: number; of: number; who: number | null }) => void, stop: AbortSignal): Promise<void>
  /** whether nobody ever lived here, whether anybody lives here, and whether something else goes on that must not be mixed with this */
  empty(): boolean; used(): boolean; busy(): boolean
  /** a file came, and is opened with this */
  came(password: string): void
}

export function makeNightly(o: NightlyOptions) {
  const p = o.places, file = join(p.roots.keeperData, STATE), sealed: Place = { file: join(p.accounts, 'nightly.enc'), key: join(p.keys, 'nightly.key'), what: 'nightly copies' }
  const storeOf = (b: Bucket, signal?: AbortSignal) => (o.store ?? ((x, s) => s3(x, s ? { signal: s, patient: true } : {})))(b, signal)
  let running: (NonNullable<NightlyView['running']> & { stop: AbortController }) | null = null
  let there: { bucket: Bucket; keys: Keys; password: string; days: Day[] } | null = null
  let getting: { have: number; of: number; stop: AbortController } | null = null, lost: string | null = null, starting = false
  // stands there as long as a copy is brought: when it still does at a start, that was cut off
  const way = join(movingDir(p), 'fetching')
  if (existsSync(way)) {
    lost = 'It was cut off, because Evoflock or this computer was started anew. Get it once more.'
    for (const f of [way, join(movingDir(p), `${COMING}.part`)]) rmSync(f, { force: true })
  }
  const read = () => readNightly(p.roots.keeperData)
  function write(s: NightlyState): void {
    writeJson(file, s)
    const k = accounts()?.keeper
    if (k) chownSync(file, 0, k.gid)
  }
  const change = (set: Partial<NightlyState>) => { const s = read(); if (s) write({ ...s, ...set }) }
  const copyOf = (d: Day): Copy => ({ id: d.id, at: d.at, size: d.size, sent: d.sent, names: d.creatures.map((c) => c.name ?? 'No name yet') })
  const words = (err: unknown, other: string): string => {
    if (err instanceof StoreTrouble || err instanceof BadFile || err instanceof Invalid) return err.message
    console.error('the nightly copy:', (err as Error).message)
    return other
  }

  function view(): NightlyView {
    const s = read()
    return {
      place: s?.place ?? null, hour: s?.hour ?? 4, last: s?.last ?? null, failed: s?.failed ?? null, copies: s?.copies ?? [], stored: s?.stored ?? 0,
      running: running && { phase: running.phase, step: running.step, of: running.of, who: running.who, read: running.read, sent: running.sent },
      getting: getting && { have: getting.have, of: getting.of }, lost,
    }
  }

  async function run(): Promise<void> {
    if (running) return
    const stop = new AbortController(), r = running = { phase: 'look' as 'look' | 'save' | 'tidy', step: 0, of: 1, who: null as number | null, read: 0, sent: 0, stop }
    change({ tried: o.clock() })
    try {
      const s = readSealed(sealed) as Secret | undefined
      if (!s) throw new StoreTrouble('How it is saved cannot be read any more. Turn it off, and choose the place again.')
      const store = storeOf(s.bucket, stop.signal), k = keysOf(Buffer.from(s.master, 'base64'))
      await stillOurs(store, s.mine)
      let w: Awaited<ReturnType<typeof saveDay>> | null = null
      await o.save(async (about) => (w = await saveDay(store, k, { ...about, version: versionHere() }, { mine: s.mine, stop: stop.signal, seen: (x) => { Object.assign(r, x) }, rest: o.rest ?? ((ms) => ms) })), (x) => { Object.assign(r, x, { phase: 'save' }) }, stop.signal)
      const { day, stored } = w!.saved(), before = read()
      if (!before) return
      const copies = [copyOf(day), ...before.copies]
      write({ ...before, last: { at: day.at, size: day.size, sent: day.sent }, failed: null, copies, stored })
      r.phase = 'tidy'
      // it is saved; that the old ones could not be taken away is tried again the next night
      try { const t = await tidy(store, k, { mine: s.mine, stop: stop.signal }); if (t) change({ stored: t.stored, copies: copies.filter((c) => t.ids.includes(c.id)) }) } catch (err) { if (!stop.signal.aborted) console.error('old nightly copies:', (err as Error).message) }
    } catch (err) {
      if (stop.signal.aborted) change({ stopped: o.clock() })
      else change({ failed: { at: o.clock(), error: words(err, 'It could not be saved. The log on this computer has the details.'), ...(err instanceof Taken ? { taken: true as const } : {}) } })
    } finally { running = null }
  }

  const secretOf = (v: unknown): string => { if (typeof v !== 'string' || [...v].length < 12 || v.length > 200) throw bad('the password must be 12 to 200 characters'); return v }
  /** What the store or a file says goes to the page as it is. */
  async function said<T>(fn: () => Promise<T>): Promise<T> {
    try { return await fn() } catch (err) { if (err instanceof StoreTrouble) throw new Refused(502, err.message); if (err instanceof BadFile) throw new Refused(422, err.message); throw err }
  }

  async function start(c: Record<string, unknown>): Promise<void> {
    const { kind, bucket } = checkPlace(c.place), password = secretOf(c.password)
    if (!o.used()) throw new Refused(409, 'nobody lives here yet')
    if (running || starting) throw new Refused(409, 'it is being saved right now')
    starting = true
    try {
      await said(async () => {
        const store = storeOf(bucket), probe = `test-${newOwner().slice(0, 8)}`, mine = newOwner()
        // all that will be needed, before anything is promised
        await store.list('days/')
        await store.put(probe, Buffer.from(probe))
        const back = (await store.get(probe))?.toString() === probe
        await store.remove(probe)
        if (!back) throw new StoreTrouble('The storage gave back something else than was stored.')
        let old: string | undefined
        try { old = read()?.place ? (readSealed(sealed) as Secret | undefined)?.mine : undefined } catch { /* another one takes its place */ }
        const owner = await ownerOf(store)
        if (owner && owner !== old && c.over !== true) throw new Refused(409, 'Copies of a home are there already.')
        const keys = (await openStore(store, password, true))!, days = await daysIn(store, keys)
        await store.put('owner', Buffer.from(mine))
        mkdirSync(p.accounts, { recursive: true, mode: 0o700 })
        writeSealed(sealed, { kind, bucket, master: keys.master.toString('base64'), mine } satisfies Secret)
        write({ place: { kind, address: bucket.address, bucket: bucket.bucket, folder: bucket.folder }, hour: read()?.hour ?? 4, last: null, failed: null, copies: days.map(copyOf), stored: 0, since: o.clock(), tried: 0 })
      })
    } finally { starting = false }
    void run()
  }

  async function look(c: Record<string, unknown>): Promise<Copy[]> {
    const { bucket } = checkPlace(c.place)
    if (typeof c.password !== 'string' || !c.password || c.password.length > 1000) throw bad('the password is missing')
    if (!o.empty()) throw new Refused(409, 'somebody lives here already')
    const password = c.password
    return said(async () => {
      const store = storeOf(bucket), keys = await openStore(store, password, false)
      if (!keys) throw new StoreTrouble(bucket.folder ? `There are no copies in the folder ${bucket.folder}.` : 'There are no copies.')
      const days = await daysIn(store, keys)
      if (!days.length) throw new StoreTrouble('No copy was finished there yet.')
      there = { bucket, keys, password, days }
      return days.map(copyOf)
    })
  }
  async function fetchDay(id: string): Promise<void> {
    const t = there!, day = t.days.find((d) => d.id === id)!, stop = new AbortController(), g = getting = { have: 0, of: day.size, stop }, dir = movingDir(p), half = join(dir, `${COMING}.part`)
    lost = null
    try {
      mkdirSync(dir, { recursive: true, mode: 0o750 })
      for (const f of [half, join(dir, COMING)]) rmSync(f, { force: true })
      writeFileSync(way, '')
      // it is here twice for a moment: as it came, and unpacked
      const s = statfsSync(dir)
      if (s.bavail * s.bsize < day.size * 2 + (o.spare ?? 1024 ** 3)) throw new Invalid(`There is not enough room on the disk of this computer: it takes ${Math.ceil(day.size * 2 / 1e9)} GB for a moment.`)
      // it becomes the file that a home can be saved in by hand, and goes the same way in from there
      await fileOfRow(half, t.password, rowOf(readBack(storeOf(t.bucket, stop.signal), t.keys, id, (n) => { stop.signal.throwIfAborted(); g.have = n })))
      renameSync(half, join(dir, COMING))
      there = null
      o.came(t.password)
    } catch (err) {
      rmSync(half, { force: true })
      if (!stop.signal.aborted) lost = (err as NodeJS.ErrnoException).code === 'ENOSPC' ? 'There is not enough room on the disk of this computer.' : words(err, 'The log on this computer has the details.')
    } finally { getting = null; rmSync(way, { force: true }) }
  }

  const FIELDS: Record<string, string[]> = { 'nightly-start': ['place', 'password', 'over'], 'nightly-hour': ['hour'], 'nightly-look': ['place', 'password'], 'nightly-fetch': ['id'] }
  /** The time of tonight's copy, or of the last one that was due. */
  const slot = (hour: number, now: number) => { const d = new Date(now); d.setHours(hour, 0, 0, 0); if (d.getTime() > now) d.setDate(d.getDate() - 1); return d.getTime() }
  return {
    async handle(c: Record<string, unknown>): Promise<{ nightly: NightlyView; copies?: Copy[] }> {
      const extra = Object.keys(c).filter((k) => k !== 'do' && !FIELDS[String(c.do)]?.includes(k))
      if (extra.length) throw bad(`unexpected fields: ${extra.join(', ')}`)
      const on = () => { if (!read()?.place) throw new Refused(409, 'it is not saved every night') }
      switch (c.do) {
        case 'nightly-state': break
        case 'nightly-start': await start(c); break
        case 'nightly-now': on(); if (o.busy()) throw new Refused(409, 'the home is being saved in a file right now'); void run(); break
        case 'nightly-stop': running?.stop.abort(); getting?.stop.abort(); break
        case 'nightly-hour':
          on()
          if (!Number.isInteger(c.hour) || (c.hour as number) < 0 || (c.hour as number) > 23) throw bad('hour must be 0 to 23')
          change({ hour: c.hour as number })
          break
        case 'nightly-off':
          running?.stop.abort()
          for (const f of [file, sealed.file, sealed.key]) rmSync(f, { force: true })
          break
        case 'nightly-look': return { copies: await look(c), nightly: view() }
        case 'nightly-fetch':
          if (!o.empty()) throw new Refused(409, 'somebody lives here already')
          if (getting) throw new Refused(409, 'a copy is on its way already')
          if (!there?.days.some((d) => d.id === c.id)) throw new Refused(409, 'look for the copies first')
          void fetchDay(c.id as string)
          break
        default: throw bad('unknown command')
      }
      return { nightly: view() }
    },
    running: () => running !== null,
    /** Every minute: saves when its hour has come, and an hour after a try that failed. One that was off then saves when it is back. */
    async tick(): Promise<void> {
      const s = existsSync(file) ? read() : null, now = o.clock()
      if (!s?.place || running || starting || s.failed?.taken || !o.used() || o.busy()) return
      const due = slot(s.hour, now)
      if ((s.last?.at ?? 0) >= due || (s.stopped ?? 0) >= due || s.tried >= due && now - s.tried < HOUR || s.since >= due && s.tried === 0) return
      await run()
    },
  }
}
export type Nightly = ReturnType<typeof makeNightly>
