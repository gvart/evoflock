import { Invalid } from './settings.ts'

/** One of a creature's own accounts, as stored in /home/creature/accounts.json. Keyed by (service, username).
 *  by: 'maker' when added here, 'self' when the creature saved it itself; older entries have none. */
export type Account = { service: string; username: string; secret: string; note?: string; by?: 'self' | 'maker' }
export type AccountView = Omit<Account, 'secret'> & { /** from the list for all creatures, where it is changed */ central?: true }

const SERVICE = /^[A-Za-z0-9 ._@+-]{1,60}$/
// printable: no C0/C1 control characters, no line or paragraph separators
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/
const FIELDS = ['service', 'username', 'secret', 'note']

const printable = (v: unknown, min: number, max: number): v is string =>
  typeof v === 'string' && v.length >= min && v.length <= max && !CONTROL.test(v)

/** Service and username reach the prompt: a charset and a length cap. Errors name the field, never its value. */
export function checkName(service: unknown, username: unknown): { service: string; username: string } {
  if (typeof service !== 'string' || !SERVICE.test(service)) throw new Invalid('service must be 1 to 60 letters, digits, spaces or . _ @ + -')
  if (!printable(username, 1, 120)) throw new Invalid('username must be 1 to 120 printable characters')
  return { service, username }
}

export function checkAccount(v: unknown): Account {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Invalid('account must be an object')
  const o = v as Record<string, unknown>
  const extra = Object.keys(o).filter((k) => !FIELDS.includes(k))
  if (extra.length) throw new Invalid('account has unexpected fields')
  const { service, username } = checkName(o.service, o.username)
  if (typeof o.secret !== 'string' || o.secret.length < 1 || o.secret.length > 8000) throw new Invalid('secret must be 1 to 8000 characters')
  if (o.note !== undefined && !printable(o.note, 0, 500)) throw new Invalid('note must be up to 500 printable characters')
  return { service, username, secret: o.secret, ...(o.note ? { note: o.note as string } : {}) }
}

/** Bad JSON or a non-array is empty; invalid entries are dropped, extra fields on valid ones too. */
export function parseAccounts(raw: string): Account[] {
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch { return [] }
  return Array.isArray(parsed) ? cleanAccounts(parsed) : []
}
export function cleanAccounts(list: unknown[]): Account[] {
  return list.flatMap((e) => {
    if (typeof e !== 'object' || e === null) return []
    const { service, username, secret, note, by } = e as Record<string, unknown>
    try {
      const a = checkAccount({ service, username, secret, ...(note !== undefined ? { note } : {}) })
      return [by === 'self' || by === 'maker' ? { ...a, by } : a]
    } catch { return [] }
  })
}

const same = (a: AccountView, service: string, username: string) => a.service === service && a.username === username

export function addAccount(list: Account[], a: Account): Account[] {
  return [...removeAccount(list, a.service, a.username), a]
}

export function removeAccount(list: Account[], service: string, username: string): Account[] {
  return list.filter((a) => !same(a, service, username))
}

export const views = (list: Account[]): AccountView[] =>
  list.map((a) => ({ service: a.service, username: a.username, ...(a.note ? { note: a.note } : {}), ...(a.by ? { by: a.by } : {}) }))
