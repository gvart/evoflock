import { randomBytes } from 'node:crypto'
import { chmodSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { checkAccount, cleanAccounts, type Account } from './accounts.ts'
import { readAs, writeAs, type Owner } from './creature-fs.ts'
import type { Result } from './helper.ts'
import { Refused } from './minds.ts'
import { Invalid } from './settings.ts'
import { keyFor, readSealed, Sealed, writePlain, writeSealed, type Place as SealedAt } from './seal.ts'
import { wentWrong } from './full.ts'

/** The accounts made for creatures, set up once for all of them, encrypted in a folder only root can open, each with whom it
 *  was given to. A creature's own file never decides that: it can write there what it likes. */
export const ACCOUNTS_DIR = '/etc/creature-accounts'
type Name = { service: string; username: string }
/** `given`: to which creature, and in which of its lives. `was`: the names it had before, while one of them may still have
 *  it under one of these. */
type Central = Account & { id: string; given?: { creature: number; life: number }[]; was?: Name[] }
/** A creature that lives here, and the folder its accounts.json is in. `life`: null when its record cannot be read.
 *  `over`: its end has begun but is not finished: it gets nothing more, and what it has can only be taken out. */
export type Place = { id: number; life: number | null; over: boolean; home: string; owner: Owner }

/** A name save gives the list before it is whole. */
const HALF = /^accounts\.(json|sealed)\.[0-9a-f]{12}\.tmp$/
const CHANGE_IT = 'change the password at the service.'
/** Of what a creature made itself no more is listed: it could fill the page. */
const OWN_MAX = 50

const fileOf = (dir: string) => join(dir, 'accounts.json')
const sealedAt = (dir: string): SealedAt => ({ file: join(dir, 'accounts.sealed'), key: keyFor(dir, 'accounts'), what: 'accounts' })
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isName = (v: unknown): v is Name => isObj(v) && typeof v.service === 'string' && typeof v.username === 'string'
const isCentral = (v: unknown): v is Central => isName(v) && 'id' in v && typeof v.id === 'string' && 'secret' in v && typeof v.secret === 'string'
  && (!('was' in v) || (Array.isArray(v.was) && v.was.every(isName)))
  && (!('given' in v) || (Array.isArray(v.given) && v.given.every((g) => isObj(g) && typeof g.creature === 'number' && typeof g.life === 'number')))

const UNREADABLE = 'the list of accounts cannot be read; it is left as it is'
/** The list as it was kept before it was encrypted; undefined when there is none. */
function readOld(dir: string): Central[] | undefined {
  let v: unknown
  // what a parser says of a text quotes it: nothing of that goes on
  try { v = JSON.parse(readFileSync(fileOf(dir), 'utf8')) } catch (err) { if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined }
  if (!Array.isArray(v) || !v.every(isCentral)) throw new Refused(500, UNREADABLE)
  return v
}
function readNew(dir: string): Central[] | undefined {
  let v: unknown
  try { v = readSealed(sealedAt(dir)) } catch (err) { if (!(err instanceof Sealed)) throw err; console.error('accounts:', err.message); throw new Refused(500, UNREADABLE) }
  if (v === undefined) return undefined
  if (!Array.isArray(v) || !v.every(isCentral)) throw new Refused(500, UNREADABLE)
  return v
}
function readCentral(dir: string): Central[] {
  const old = readOld(dir), now = readNew(dir)
  // an older version was used in between and began a list of its own: nobody but a person knows which one counts
  if (old && now && !isDeepStrictEqual(old, now)) throw new Refused(500, 'there are two lists of accounts, an encrypted one and an older one, and they differ; move one of the two files away')
  return now ?? old ?? []
}
/** The passwords in it, to find them where they should not be. */
export const centralSecrets = (dir: string): string[] => readCentral(dir).map((a) => a.secret)
function save(dir: string, list: Central[]): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700)
  writeSealed(sealedAt(dir), list)
  // what it held is in the new one, which was read back
  rmSync(fileOf(dir), { force: true })
}
/** Encrypts a list that is still plain, and only then takes the plain one away. Can be done again at any time, also after a
 *  stop in the middle. How many accounts were moved; null when there was nothing to do. */
export function lockAccounts(dir: string): number | null {
  if (readOld(dir) === undefined) return null
  const list = readCentral(dir)
  save(dir, list)
  return list.length
}
/** The way back, for a version that knows only the plain list: the helper must not run. */
export function unlockAccounts(dir: string): number | null {
  if (readNew(dir) === undefined) return null
  const list = readCentral(dir)
  writePlain(fileOf(dir), list)
  if (!isDeepStrictEqual(readOld(dir), list)) throw new Refused(500, 'the plain list could not be written; the encrypted one is still there')
  rmSync(sealedAt(dir).file)
  return list.length
}

const same = (a: unknown, b: Name) => isName(a) && a.service === b.service && a.username === b.username
const names = (c: Central): Name[] => [c, ...(c.was ?? [])]
const isGiven = (c: Central, p: Pick<Place, 'id' | 'life'>) => !!c.given?.some((g) => g.creature === p.id && (p.life === null || g.life === p.life))
/** Whether an account has the name of one in the list; with `to`, only of one that was given to that creature. */
export function centralNames(dir: string, to?: Pick<Place, 'id' | 'life'>): (a: Name) => boolean {
  const all = readCentral(dir).filter((c) => !to || isGiven(c, to)).flatMap(names)
  return (a) => all.some((n) => same(a, n))
}
/** The same account, given to these only. */
const to = ({ given: _, ...a }: Central, given: Central['given'] = []): Central => ({ ...a, ...(given.length ? { given } : {}) })
/** What the birth and the death of one creature need of the list. */
export type CentralFor = { /** whether an account is from the list */ from(): (a: Account) => boolean; /** nothing is given to its place any more */ ungive(): void }
export const centralFor = (dir: string, creature: number): CentralFor => ({
  // by its secret, or by a name that the creature did not call its own
  from() {
    const secrets = new Set(readCentral(dir).map((c) => c.secret)), named = centralNames(dir)
    return (a) => secrets.has(a.secret) || (a.by !== 'self' && named(a))
  },
  // in whatever life: they are counted from 1 again when their record was lost
  ungive() {
    const all = readCentral(dir)
    if (all.some((c) => c.given?.some((g) => g.creature === creature))) save(dir, all.map((c) => to(c, c.given?.filter((g) => g.creature !== creature))))
  },
})
/** Half-written files with secrets in them, which a stop of the helper can leave in the list's folder. */
export function sweep(dir: string): void {
  try { for (const f of readdirSync(dir)) if (HALF.test(f)) rmSync(join(dir, f), { force: true }) } catch (err) { if ((err as NodeJS.ErrnoException).code !== 'ENOENT') console.error('accounts:', (err as Error).message) }
}

/** As it stands in a creature's file. */
const entryOf = (c: Central): Account => ({ service: c.service, username: c.username, secret: c.secret, ...(c.note ? { note: c.note } : {}), by: 'maker' })
const isOwn = (e: unknown) => isObj(e) && e.by === 'self'
const has = (e: unknown, c: Central) => !isOwn(e) && names(c).some((n) => same(e, n))
const upToDate = (held: unknown[], c: Central) => held.length === 1 && isObj(held[0]) && same(held[0], c) && held[0].secret === c.secret && (held[0].note || undefined) === c.note

/** The whole list in a creature's file, as it is. */
function listOf(p: Place): unknown[] {
  if (p.life === null) throw new Refused(500, 'the record of who lives here cannot be read, so no account is written')
  let raw = 'x'
  try { raw = readAs(p.owner, p.home, fileOf(p.home)) } catch (err) { console.error(`the accounts of creature ${p.id}:`, (err as Error).message) }
  let v: unknown = []
  if (raw !== '') try { v = JSON.parse(raw) } catch { v = null }
  if (!Array.isArray(v)) throw new Refused(409, 'its list of accounts cannot be read, so nothing is written over it')
  return v
}
/** Changes a creature's file by what it holds at this moment; null leaves it as it is. Whether it was written. */
function edit(p: Place, fn: (list: unknown[]) => unknown[] | null): boolean {
  const next = fn(listOf(p))
  if (!next) return false
  try { writeAs(p.owner, p.home, fileOf(p.home), JSON.stringify(next, null, 2) + '\n', 0o600) } catch (err) {
    console.error(`the accounts of creature ${p.id}:`, (err as Error).message)
    throw new Refused(500, 'its list of accounts could not be written; nothing was changed')
  }
  return true
}
/** The list with the account as it is now, in the place where it was. One the creature made itself is left alone. */
function withIt(list: unknown[], c: Central): unknown[] | null {
  const held = list.filter((e) => has(e, c))
  if (upToDate(held, c)) return null
  return held.length ? list.flatMap((e) => (e === held[0] ? [entryOf(c)] : held.includes(e) ? [] : [e])) : [...list, entryOf(c)]
}
function withoutIt(list: unknown[], c: Central): unknown[] | null {
  const rest = list.filter((e) => !has(e, c))
  return rest.length < list.length ? rest : null
}

/** One command about the list. `creature`: whom an account is given to or taken from. No answer holds a secret. */
export function handleCentral(dir: string, living: () => Place[], c: Record<string, unknown>, creature: number): Result {
  const wrote: NonNullable<Result['wrote']> = []
  /** Those it was given to for whom it did not work. */
  const each = (a: Central, what: 'accounts-add' | 'accounts-remove') => living().filter((p) => isGiven(a, p)).filter((p) => {
    const take = p.over || what === 'accounts-remove'
    try { if (edit(p, (l) => (take ? withoutIt(l, a) : withIt(l, a)))) wrote.push({ creature: p.id, do: take ? 'accounts-remove' : what }); return false } catch (err) { if (!(err instanceof Refused)) throw err; return true }
  })
  const ids = (l: Place[]) => l.map((p) => p.id)
  const about = (a: Central) => ({ id: a.id, service: a.service, username: a.username })
  const no = (status: number, error: string, who: number[], a: Central): Result => ({ ok: false, status, error, who, wrote, account: about(a) })
  try {
    const all = readCentral(dir)
    const known = (): Central => { const a = all.find((x) => x.id === c.id); if (!a) throw new Refused(404, 'no such account'); return a }
    const put = (x: Central) => save(dir, all.map((y) => (y.id === x.id ? x : y)))
    const alone = (a: Name, id?: string) => { if (all.some((x) => x.id !== id && names(x).some((n) => same(a, n)))) throw new Refused(409, 'an account with this service and username is in the list already') }
    switch (c.do) {
      case 'account-list': {
        const lists = living().filter((p) => !p.over).map((p) => { try { return { p, id: p.id, list: listOf(p) } } catch (err) { if (!(err instanceof Refused)) throw err; return { p, id: p.id, list: null } } })
        const held = (list: unknown[] | null, a: Central) => (list ?? []).filter((e) => has(e, a))
        return { ok: true, shared: {
          accounts: all.map((a) => ({ ...about(a), ...(a.note ? { note: a.note } : {}), who: lists.filter(({ p }) => isGiven(a, p)).map(({ id, list }) => {
            const h = held(list, a)
            return { creature: id, ...(!list || upToDate(h, a) ? {} : h.length ? { differs: true as const } : { missing: true as const }) }
          }), others: lists.filter(({ p, list }) => !isGiven(a, p) && held(list, a).length).map(({ id }) => id) })),
          creatures: lists.map(({ id, list }) => ({ creature: id, ...(list ? {} : { unreadable: true as const }) })),
          own: lists.flatMap(({ id, list }) => cleanAccounts((list ?? []).filter(isOwn).slice(0, OWN_MAX)).map((a) => ({ creature: id, service: a.service, username: a.username, ...(a.note ? { note: a.note } : {}) }))),
        } }
      }
      case 'account-add': {
        const { note, ...a } = checkAccount(c.account)
        alone(a)
        const next: Central = { id: `a${randomBytes(6).toString('hex')}`, ...a, ...(note ? { note } : {}) }
        save(dir, [...all, next])
        return { ok: true, account: about(next), wrote }
      }
      case 'account-change': {
        const old = known()
        if (!isObj(c.set)) throw new Refused(400, 'what to change must be an object')
        const { note, ...a } = checkAccount({ service: old.service, username: old.username, note: old.note, ...c.set, secret: c.set.secret || old.secret })
        alone(a, old.id)
        const was = names(old).filter((n) => !same(n, a)).map(({ service, username }) => ({ service, username }))
        const done: Central = { id: old.id, ...a, ...(note ? { note } : {}), ...(old.given ? { given: old.given } : {}) }
        const next = was.length ? { ...done, was } : done
        // before anything is changed: one it was given to may use the new name for one of its own
        if (was.length) {
          const taken = living().filter((p) => { if (isGiven(old, p) && !p.over) try { const l = listOf(p); return l.some((e) => isOwn(e) && same(e, a)) && !l.some((e) => !isOwn(e) && same(e, a)) } catch { /* said below */ } return false }).map((p) => p.id)
          if (taken.length) return no(409, 'a creature it was given to made an account of the new name itself, so nothing was changed', taken, old)
        }
        // kept with its old names until everyone has the new one, so nobody is left with an account the list does not know
        put(next)
        const missed = each(next, 'accounts-add')
        if (missed.length) return no(500, 'it was changed, but not for every creature it was given to; save it again', ids(missed), next)
        if (was.length) put(done)
        return { ok: true, account: about(next), wrote }
      }
      case 'account-remove': {
        const a = known()
        const missed = each(a, 'accounts-remove')
        // a creature could keep it in the list for good by spoiling its file
        save(dir, all.filter((x) => x !== a))
        return { ok: true, account: about(a), wrote, ...(missed.length ? { who: ids(missed), note: `It is removed, but not every file could be cleaned: ${CHANGE_IT}` } : {}) }
      }
      case 'account-give': {
        const a = known()
        if (typeof c.give !== 'boolean') throw new Refused(400, 'give must be true or false')
        const p = living().find((x) => x.id === creature)
        if (!p) throw new Refused(409, 'nobody lives here')
        const rest = (a.given ?? []).filter((g) => g.creature !== creature)
        if (c.give) {
          if (p.over) throw new Refused(409, 'its life is over, so nothing is given to it any more')
          const l = listOf(p)
          if (!isGiven(a, p) && l.some((e) => isOwn(e) && same(e, a))) throw new Refused(409, 'it has an account of that name that it made itself, so nothing was changed')
          // before its file: a stop in between must not leave it with an account that nobody gave
          put(to(a, [...rest, { creature, life: p.life! }]))
          try { if (edit(p, (now) => withIt(now, a))) wrote.push({ creature, do: 'accounts-add' }) } catch (err) {
            // not given after all, unless it has the secret
            let there = false
            try { there = listOf(p).some((e) => isObj(e) && e.secret === a.secret) } catch { /* nothing says that it has */ }
            if (!there) put(a)
            throw err
          }
        } else if (isGiven(a, p)) {
          const missed = each(to(a, [{ creature, life: p.life ?? 0 }]), 'accounts-remove')
          // whatever became of its file: it must not be able to prevent this
          put(to(a, rest))
          if (missed.length) return { ok: true, account: about(a), wrote, who: ids(missed), note: `It is no longer given, but its file could not be cleaned: ${CHANGE_IT}` }
        }
        return { ok: true, account: about(a), wrote }
      }
      default: throw new Refused(400, 'unknown command')
    }
  } catch (err) {
    if (err instanceof Invalid) return { ok: false, error: err.message, status: err instanceof Refused ? err.status : 400, wrote }
    console.error('accounts:', (err as Error).message)
    return { ok: false, error: wentWrong(err, 'the accounts could not be read or saved; the log has the details'), status: 500, wrote }
  }
}
