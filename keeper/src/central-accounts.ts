import { randomBytes } from 'node:crypto'
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkAccount, cleanAccounts, type Account } from './accounts.ts'
import { readAs, writeAs, type Owner } from './creature-fs.ts'
import type { Result } from './helper.ts'
import { Refused } from './minds.ts'
import { Invalid } from './settings.ts'

/** The accounts made for creatures, set up once for all of them, in a folder only root can open. Who has one is not kept
 *  here: it is read from each creature's own file. */
export const ACCOUNTS_DIR = '/etc/creature-accounts'
type Name = { service: string; username: string }
/** `was`: the names it had before, while a creature may still have it under one of them. */
type Central = Account & { id: string; was?: Name[] }
/** A creature that lives here, and the folder its accounts.json is in. */
export type Place = { id: number; home: string; owner: Owner }

const fileOf = (dir: string) => join(dir, 'accounts.json')
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isName = (v: unknown): v is Name => isObj(v) && typeof v.service === 'string' && typeof v.username === 'string'
const isCentral = (v: unknown): v is Central => isName(v) && 'id' in v && typeof v.id === 'string' && 'secret' in v && typeof v.secret === 'string'
  && (!('was' in v) || (Array.isArray(v.was) && v.was.every(isName)))

function readCentral(dir: string): Central[] {
  let v: unknown
  // what a parser says of a text quotes it: nothing of that goes on
  try { v = JSON.parse(readFileSync(fileOf(dir), 'utf8')) } catch (err) { if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [] }
  if (!Array.isArray(v) || !v.every(isCentral)) throw new Refused(500, 'the list of accounts cannot be read; it is left as it is')
  return v
}
function save(dir: string, list: Central[]): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700)
  const tmp = `${fileOf(dir)}.${randomBytes(6).toString('hex')}.tmp`
  try {
    writeFileSync(tmp, JSON.stringify(list, null, 2) + '\n', { mode: 0o600, flag: 'wx', flush: true })
    renameSync(tmp, fileOf(dir))
  } catch (err) { rmSync(tmp, { force: true }); throw err }
}

const same = (a: unknown, b: Name) => isName(a) && a.service === b.service && a.username === b.username
const names = (c: Central): Name[] => [c, ...(c.was ?? [])]
/** Whether that is the name of an account in the list. */
export function centralNames(dir: string): (a: Name) => boolean {
  const all = readCentral(dir).flatMap(names)
  return (a) => all.some((n) => same(a, n))
}

/** As it stands in a creature's file. */
const entryOf = (c: Central): Account => ({ service: c.service, username: c.username, secret: c.secret, ...(c.note ? { note: c.note } : {}), by: 'maker' })
const isOwn = (e: unknown) => isObj(e) && e.by === 'self'
const has = (e: unknown, c: Central) => !isOwn(e) && names(c).some((n) => same(e, n))
const upToDate = (held: unknown[], c: Central) => held.length === 1 && isObj(held[0]) && same(held[0], c) && held[0].secret === c.secret && (held[0].note || undefined) === c.note

/** The whole list in a creature's file, as it is. */
function listOf(p: Place): unknown[] {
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
/** The list with the account as it is now, in the place where it was. Never over one the creature made itself. */
function withIt(list: unknown[], c: Central): unknown[] | null {
  if (list.some((e) => isOwn(e) && same(e, c))) throw new Refused(409, 'it has an account of that name that it made itself, so nothing was changed')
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
  /** Those of them for whom it did not work. */
  const each = (what: 'accounts-add' | 'accounts-remove', fn: (list: unknown[]) => unknown[] | null) => living().filter((p) => {
    try { if (edit(p, fn)) wrote.push({ creature: p.id, do: what }); return false } catch (err) { if (!(err instanceof Refused)) throw err; return true }
  }).map((p) => p.id)
  const about = (a: Central) => ({ id: a.id, service: a.service, username: a.username })
  const no = (status: number, error: string, who: number[], a: Central): Result => ({ ok: false, status, error, who, wrote, account: about(a) })
  try {
    const all = readCentral(dir)
    const known = (): Central => { const a = all.find((x) => x.id === c.id); if (!a) throw new Refused(404, 'no such account'); return a }
    const alone = (a: Name, id?: string) => { if (all.some((x) => x.id !== id && names(x).some((n) => same(a, n)))) throw new Refused(409, 'an account with this service and username is in the list already') }
    switch (c.do) {
      case 'account-list': {
        const lists = living().map((p) => { try { return { id: p.id, list: listOf(p) } } catch (err) { if (!(err instanceof Refused)) throw err; return { id: p.id, list: null } } })
        return { ok: true, shared: {
          accounts: all.map((a) => ({ ...about(a), ...(a.note ? { note: a.note } : {}), who: lists.flatMap(({ id, list }) => {
            const held = (list ?? []).filter((e) => has(e, a))
            return held.length ? [{ creature: id, ...(upToDate(held, a) ? {} : { differs: true as const }) }] : []
          }) })),
          creatures: lists.map(({ id, list }) => ({ creature: id, ...(list ? {} : { unreadable: true as const }) })),
          own: lists.flatMap(({ id, list }) => cleanAccounts((list ?? []).filter(isOwn)).map((a) => ({ creature: id, service: a.service, username: a.username, ...(a.note ? { note: a.note } : {}) }))),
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
        const done: Central = { id: old.id, ...a, ...(note ? { note } : {}) }
        const next = was.length ? { ...done, was } : done
        // before anything is changed: a creature that has it may use the new name for one of its own
        if (was.length) {
          const taken = living().filter((p) => { try { const l = listOf(p); return l.some((e) => has(e, next)) && l.some((e) => isOwn(e) && same(e, a)) } catch { return false } }).map((p) => p.id)
          if (taken.length) return no(409, 'a creature that has it made an account of the new name itself, so nothing was changed', taken, old)
        }
        // kept with its old names until everyone has the new one, so nobody is left with an account the list does not know
        const put = (x: Central) => save(dir, all.map((y) => (y.id === x.id ? x : y)))
        put(next)
        const missed = each('accounts-add', (l) => (l.some((e) => has(e, next)) ? withIt(l, next) : null))
        if (missed.length) return no(500, 'it was changed, but not every creature\'s list could be read and written, so one may still have it as it was; save it again', missed, next)
        if (was.length) put(done)
        return { ok: true, account: about(next), wrote }
      }
      case 'account-remove': {
        const a = known()
        const missed = each('accounts-remove', (l) => withoutIt(l, a))
        if (missed.length) return no(500, 'it stays in the list, because it could not be taken from every creature', missed, a)
        save(dir, all.filter((x) => x !== a))
        return { ok: true, account: about(a), wrote }
      }
      case 'account-give': {
        const a = known()
        if (typeof c.give !== 'boolean') throw new Refused(400, 'give must be true or false')
        const p = living().find((x) => x.id === creature)
        if (!p) throw new Refused(409, 'nobody lives here')
        if (edit(p, (l) => (c.give ? withIt(l, a) : withoutIt(l, a)))) wrote.push({ creature, do: c.give ? 'accounts-add' : 'accounts-remove' })
        return { ok: true, account: about(a), wrote }
      }
      default: throw new Refused(400, 'unknown command')
    }
  } catch (err) {
    if (err instanceof Invalid) return { ok: false, error: err.message, status: err instanceof Refused ? err.status : 400, wrote }
    console.error('accounts:', (err as Error).message)
    return { ok: false, error: 'the accounts could not be read or saved; the log has the details', status: 500, wrote }
  }
}
