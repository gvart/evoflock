// A house on another computer that brings itself to this app's version: asked through the Evoflock that runs there, as
// the Environments page does, so that no login to that computer is needed. Houses from 0.12.0 on can do it, where Evoflock
// runs on the system itself; for the others the app signs in to the computer as before (other.ts).
import { LoginNeeded, type Observatory } from './observatory.ts'

/** A house elsewhere that is older than this app. `version` null: older than 0.12.0, which says none. `self`: it can
 *  bring itself up to date; 'login' when only someone signed in to the house may ask that; null while it is asked. */
export type OldHouse = { origin: string; version: string | null; self: boolean | 'login' | null; updating: boolean; error: string | null; step: UpdateStep | null; since: number | null }
/** Where an update stands, as far as it can be seen from outside: the house was asked, it fetches and installs (it still
 *  answers, with its old version), it starts anew (it answers nothing), it has the version and is opened. */
export type UpdateStep = 'ask' | 'install' | 'restart' | 'open'
export type Standing = { version: string | null; upgrades: boolean; upgrade: { to: string; state: 'running' | 'failed'; error?: string } | null }

type Parts = {
  observatory: (origin: string) => Pick<Observatory, 'standing' | 'upgrade' | 'enter'>
  /** the key of a house that the app set up; null for one it only opened */
  key: (origin: string) => string | null
  /** the version the house says it has now; undefined while it does not answer */
  versionOf: (origin: string) => Promise<string | null | undefined>
  isOlder: (house: string | null, app: string) => boolean
  wait?: (ms: number) => Promise<void>
  now?: () => number
}
export const EVERY_MS = 4000, AT_MOST_MS = 50 * 60_000
const NOT_IN = 'Sign in to your house first: go on without the update, sign in, and update it under Settings, Environments.'

export class SelfUpdate {
  private readonly p: Parts
  constructor(p: Parts) { this.p = p }
  /** Asks as the person who is signed in; a house the app set up lets it in by its key. */
  private async asked<T>(origin: string, fn: (o: Pick<Observatory, 'standing' | 'upgrade' | 'enter'>) => Promise<T>): Promise<T> {
    const o = this.p.observatory(origin)
    try { return await fn(o) } catch (err) {
      const key = this.p.key(origin)
      if (!(err instanceof LoginNeeded) || !key || !await o.enter(key)) throw err
      return fn(o)
    }
  }
  /** Whether that house can bring itself up to date. 'login': it tells that only to someone who is signed in to it. One
   *  that can't be asked at all can't. */
  async can(origin: string): Promise<boolean | 'login'> {
    try { return (await this.asked(origin, (o) => o.standing())).upgrades } catch (err) { return err instanceof LoginNeeded ? 'login' : false }
  }
  /** Signs in to the house with its own password. */
  async signIn(origin: string, password: string): Promise<boolean> { return this.p.observatory(origin).enter(password) }
  /** Starts it. Throws in plain words what stands in the way. */
  async start(origin: string, version: string): Promise<void> {
    try { await this.asked(origin, (o) => o.upgrade(version)) } catch (err) { throw err instanceof LoginNeeded ? new Error(NOT_IN) : err }
  }
  /** Waits until the house has that version. Gives back null then, else why it has not. While the house starts anew it
   *  does not answer, which is no failure. */
  async follow(origin: string, version: string, onStep: (step: UpdateStep) => void = () => {}): Promise<string | null> {
    const wait = this.p.wait ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms))), now = this.p.now ?? Date.now, until = now() + AT_MOST_MS
    let silent = false
    onStep('install')
    while (now() < until) {
      await wait(EVERY_MS)
      const has = await this.p.versionOf(origin)
      if (has !== undefined && !this.p.isOlder(has, version)) { onStep('open'); return null }
      // once it has gone silent it is past installing, also when the old one answers once more
      if (has === undefined) { silent = true; onStep('restart'); continue }
      if (!silent) onStep('install')
      try {
        const s = await this.asked(origin, (o) => o.standing())
        if (s.upgrade?.state === 'failed') return s.upgrade.error ?? 'The update did not work.'
      } catch { /* it is busy with itself */ }
    }
    return 'The update did not come to an end.'
  }
}
