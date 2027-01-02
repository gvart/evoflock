// Who is signed in with the password. Kept in the home's folder, so a restart or an update asks nobody again: only the hash of
// each sign-in, when it ends, and a mark of the password that let it in. Whoever reads the file can't come in with it.
// It is no part of a backup (house-parts.ts, KEEPER_STAYS). Whatever can't be read there means signing in again.
import { createHash } from 'node:crypto'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const FILE = 'sign-ins.json'
/** More than anybody has. The oldest go first. */
const MOST = 500
type Entry = { until: number; by: string }
const hashOf = (s: string): string => createHash('sha256').update(s).digest('hex')
const HEX = /^[0-9a-f]{64}$/

export class SignIns {
  private readonly all = new Map<string, Entry>()
  private readonly file: string | null
  /** `dir`: null keeps them only while this program runs. `valid`: the hashes of what lets somebody in now. A sign-in by
   *  another password, one that was changed while the home stood still, is over. */
  constructor(dir: string | null, now: number, valid: string[] = []) {
    this.file = dir === null ? null : join(dir, FILE)
    if (!this.file) return
    try {
      const v: unknown = JSON.parse(readFileSync(this.file, 'utf8')), marks = new Set(valid.map(hashOf))
      if (!Array.isArray(v)) throw new Error('it is not a list')
      for (const e of v as unknown[]) {
        const { is, until, by } = (typeof e === 'object' && e !== null ? e : {}) as Record<string, unknown>
        if (typeof is === 'string' && HEX.test(is) && typeof until === 'number' && Number.isSafeInteger(until) && until > now && typeof by === 'string' && marks.has(by)) this.all.set(is, { until, by })
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') console.error('who was signed in cannot be read, so everybody signs in again:', (err as Error).message)
    }
  }
  has(token: string, now: number): boolean {
    const is = hashOf(token), e = this.all.get(is)
    if (!e) return false
    if (e.until > now) return true
    this.all.delete(is); this.save()
    return false
  }
  /** `until`: Infinity for the home itself, which is kept nowhere. `by`: the hash of the password that was given. */
  add(token: string, until: number, now: number, by = ''): void {
    for (const [is, e] of this.all) if (e.until <= now) this.all.delete(is)
    const people = [...this.all].filter(([, e]) => e.until !== Infinity).sort((a, b) => a[1].until - b[1].until)
    for (const [is] of people.slice(0, Math.max(0, people.length - MOST + 1))) this.all.delete(is)
    this.all.set(hashOf(token), { until, by: hashOf(by) })
    this.save()
  }
  end(token: string): void { if (this.all.delete(hashOf(token))) this.save() }
  /** Everybody but this one is signed out, and but the home itself. `by`: the new password, chosen from there. */
  only(token?: string, by?: string): void {
    const mine = token === undefined ? null : hashOf(token)
    for (const [is, e] of this.all) if (e.until !== Infinity) { if (is !== mine) this.all.delete(is); else if (by !== undefined) e.by = hashOf(by) }
    this.save()
  }
  private save(): void {
    if (!this.file) return
    const list = [...this.all].filter(([, e]) => e.until !== Infinity).map(([is, e]) => ({ is, until: e.until, by: e.by }))
    try {
      writeFileSync(`${this.file}.tmp`, JSON.stringify(list), { mode: 0o600, flush: true })
      renameSync(`${this.file}.tmp`, this.file)
    } catch (err) {
      console.error('who is signed in cannot be kept, so everybody signs in again after a restart:', (err as Error).message)
      // an older list could let in somebody who was signed out
      for (const f of [this.file, `${this.file}.tmp`]) try { rmSync(f, { force: true }) } catch (e) { console.error('the list of who was signed in cannot be removed:', (e as Error).message) }
    }
  }
}
