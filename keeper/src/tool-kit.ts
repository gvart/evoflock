import type { Does } from './connection-asks.ts'
import type { May, Values } from './connection-kinds.ts'
import type { Uses } from './connection-uses.ts'
import { Refused } from './formats.ts'
import { shownTime, typedTime } from './ical.ts'
import { pieceOf, type Held } from './held-files.ts'

/** What the tools of a connection are made of. A creature names a tool and gives its inputs; what the service itself speaks
 *  is spoken here. */
export type Input = { type: 'string' | 'boolean' | 'integer' | 'array'; description: string; maxLength?: number; minimum?: number; maximum?: number; items?: { type: 'string'; maxLength?: number }; maxItems?: number }
/** A file that came with the call, or a large one that was handed over before it: then `data` is empty and `held` says where it is. */
export type File = { name: string; data: Buffer; held?: Held }
export const sizeOfFile = (f: File): number => f.held?.size ?? f.data.length
export const partOf = (f: File, from: number, length: number): Buffer => (f.held ? pieceOf(f.held.path, from, length) : f.data.subarray(from, from + length))
/** `key`: of this connection as it is now and of who calls, for what is remembered between two calls. */
export type At = { values: Values; signal: AbortSignal; zone: string; now: number; key: string; /** the key of a sign-in as it is now; `was`: one that did not work any more */ fresh?(was?: string): Promise<string>; /** a large file that whoever calls handed over */ held?(id: string): Held | null; /** what the person set for single projects */ projects?: Record<string, May>; /** as whom whoever calls works in single projects at GitHub (github-app.ts); as the app where nothing is said */ by?: Record<string, 'app' | 'me'>; /** whether a branch there was pushed by whoever calls */ mine?(repo: number, branch: string): boolean; /** what the teams of the home let whoever calls send out */ delivery?: Delivers }
/** What a team's work allows one of its members at GitHub, as the home's projects say it: nobody merges what was not checked by another one. */
export type Delivers = { /** the commit at which this pull request was checked, when it is whoever calls that sends it out */ passed(repo: string, number: number): string | null; /** it went out through a team that whoever calls is in, and may be taken back */ undoes(repo: string, number: number): boolean; /** whoever calls sends things out in a team */ operator: boolean; /** its person handed this project to a team that whoever calls is in, and named it themself */ handed(repo: string): boolean; /** an agent of this home pushed that branch there */ ours(repo: number, branch: string): boolean; /** the home has said, since this began, what its teams allow. Before that nothing is known, which is not the same as no */ told: boolean; /** a pull request that takes one back needs no check of its own. Kept over a restart */ allow(repo: string, number: number, commit: string, undoes: number): void; /** the newest pull request made here that takes this one back, and its commit then */ undoneBy(repo: string, number: number): { number: number; sha: string } | null; /** workflows started by hand here; null when that cannot be kept */ started: Uses['started'] | null }
/** One call with the secret of a connection: what a person typed, or the key that a sign-in gave. That one is made new once when it is not accepted. */
export async function withSecret(at: At, call: (secret: string) => Promise<Response>): Promise<Response> {
  if (!at.fresh) return call(String(at.values.secret ?? ''))
  const key = await at.fresh(), r = await call(key)
  if (r.status !== 401) return r
  const next = await at.fresh(key)
  if (next === key) return r
  await r.body?.cancel()
  return call(next)
}
export const SIGN_AGAIN = 'Your person has to sign in again on the page of this connection'
/** One line of what a person reads before they say yes. */
export type Line = { name: string; value: string; /** words of the service itself, which can have a form */ rich?: true }
/** `failed`: the tool ran, and says that it did not work. */
export type Result = { body: Buffer; type: string; failed?: true; /** what came of it, for the person */ say?: string }
export type Tool = {
  name: string; about: string; /** it only reads */ looks: boolean; does?: Does; input: Record<string, Input>; needs: string[]; /** it takes files */ files?: true; /** what it wants, after "It wants to" */ wants?: string; /** also those too large to come with the call */ large?: true
  /** each use waits for a yes, also where the connection may be used without one: what it does is seen by everyone */ always?: true
  /** how far whoever calls may go with what these inputs name, such as one project: the stricter of this and of what the connection says holds */ may?(a: Record<string, unknown>, at: At): Promise<May>
  run(a: Record<string, unknown>, at: At, files: File[]): Promise<Result>
  /** Looks at what it sent out some time later: what is wrong with it now, in words, or null. `got` is what it answered then. */
  after?(a: Record<string, unknown>, got: Record<string, unknown>, at: At): Promise<string | null>
  /** For the person: what stands in the place of an input that says little by itself, such as an id. null leaves one out. */
  shows?(a: Record<string, unknown>, at: At, files: File[]): Promise<Record<string, string | Line[] | null>>
}
/** What a service asks in the middle of a call, before it does it. The person answers that, never whoever calls. `state` goes back
 *  to the service just as it came; `field`: where the choice goes, null when a plain yes is all it wants. */
export type Back = { state?: string; key: string; field: string | null; choices: { value: string; label: string }[]; /** how it calls a no */ no?: string }
export class AsksBack extends Error { readonly back: Back; readonly says: string; constructor(back: Back, says: string) { super('it asks something back'); this.back = back; this.says = says } }
/** It went wrong, and nobody knows whether it was done. */
export class Unsure extends Refused {}
export const answerOf = (v: unknown): Result => ({ body: Buffer.from(JSON.stringify(v)), type: 'application/json' })

/** The inputs as the tool takes them, or what is wrong with them in words that help to do it right. */
export function inputsOf(t: Pick<Tool, 'name' | 'input' | 'needs'>, given: Record<string, unknown>): Record<string, unknown> {
  const names = Object.keys(t.input), out: Record<string, unknown> = {}
  const other = Object.keys(given).filter((k) => !names.includes(k))
  if (other.length) throw new Refused(400, `${t.name} has no input ${JSON.stringify(other[0]!.slice(0, 60))}; it has ${names.length ? names.join(', ') : 'none'}`)
  for (const [k, s] of Object.entries(t.input)) {
    let v = given[k]
    if (v === undefined || v === null || (v === '' && t.needs.includes(k))) { if (t.needs.includes(k)) throw new Refused(400, `${t.name} needs ${k}: ${s.description}`); continue }
    const no = (what: string) => new Refused(400, `${k} must be ${what}: ${s.description}`)
    if (s.type === 'array') {
      if (typeof v === 'string') v = [v]
      if (!Array.isArray(v) || !v.every((x) => typeof x === 'string')) throw no('a list of texts')
      if (v.length > (s.maxItems ?? 50)) throw no(`a list of at most ${s.maxItems ?? 50}`)
      if (v.some((x: string) => x.length > (s.items?.maxLength ?? 1000))) throw no('a list of shorter texts')
      if (!v.length) { if (t.needs.includes(k)) throw no('a list with something in it'); continue }
    } else if (s.type === 'integer') {
      if (typeof v === 'string' && /^\d+$/.test(v)) v = Number(v)
      if (!Number.isSafeInteger(v) || (v as number) < (s.minimum ?? 0) || (v as number) > (s.maximum ?? Number.MAX_SAFE_INTEGER)) throw no(`a whole number${s.maximum === undefined ? '' : ` from ${s.minimum ?? 0} to ${s.maximum}`}`)
    } else if (s.type === 'boolean') {
      if (v === 'true' || v === 'false') v = v === 'true'
      if (typeof v !== 'boolean') throw no('true or false')
    } else {
      if (typeof v !== 'string') throw no('a text')
      if (v.length > (s.maxLength ?? 1000)) throw no(`at most ${s.maxLength ?? 1000} characters`)
    }
    out[k] = v
  }
  return out
}

/** The bytes of an answer, up to a size. */
export async function sizeOf(r: Response, max: number): Promise<Buffer> {
  const parts: Uint8Array[] = []
  let size = 0
  for await (const p of r.body ?? []) { size += p.length; if (size > max) throw new Refused(502, 'its answer is too long'); parts.push(p) }
  return Buffer.concat(parts)
}

const MAX_KEPT = 200
const kept = new Map<string, { until: number; value: Promise<unknown> }>()
/** What a service says of itself is asked once and kept for a while, not at every call. */
export function remembered<T>(at: Pick<At, 'key' | 'now'>, what: string, ask: () => Promise<T>, ms = 5 * 60_000): Promise<T> {
  const key = `${at.key} ${what}`, had = kept.get(key)
  if (had && had.until > at.now) return had.value as Promise<T>
  while (kept.size >= MAX_KEPT) kept.delete(kept.keys().next().value!)
  const value = ask()
  kept.set(key, { until: at.now + ms, value })
  value.catch(() => { if (kept.get(key)?.value === value) kept.delete(key) })
  return value
}
export const forgotten = (at: Pick<At, 'key'>, what: string): void => { kept.delete(`${at.key} ${what}`) }
/** The time from which everyone is to see something, as an agent gives it. null: at once. `agreed`: the person said yes to it, which the card
 *  told them means at once when that time is over by then: nobody asks them a second time. */
export function laterTime(v: unknown, at: At, agreed = false): number | null {
  if (v === undefined) return null
  const t = typedTime(String(v), at.zone)
  if (!t || t.day) throw new Refused(400, 'publish_at must be a day and a time, such as 2026-12-24T18:00')
  // a service would take it as now, which is not what was asked
  if (t.at <= at.now && agreed) return null
  if (t.at <= at.now) throw new Refused(400, `publish_at is over: it is ${shownTime(at.now, at.zone)} now. Ask again with a later time`)
  return t.at
}
/** What the card says of that time. */
export const fromThen = (t: number, at: At): string => `Everyone from ${clockOf(t, at)}. Without a yes by then it gets a new day, which you see here`
/** What an agent is told when that was so. */
export const WENT_LATE = 'The time in publish_at was over when your person said yes, so it went out at once.'
/** 2026-12-24, 18:00 */
export const clockOf = (t: number, at: At): string => shownTime(t, at.zone).slice(0, 16).replace('T', ', ')
