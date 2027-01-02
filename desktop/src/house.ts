// The one thing the shell keeps in mind: who lives there, looked at again and again, and "Pause all".
import { Observatory, type Creature } from './observatory.ts'
import { allPaused, creaturesOf, needKey, news, type Look, type Notice } from './words.ts'
import type { Settings } from './settings.ts'

const EVERY = 20_000
/** A pause shows on the observatory once the creature's program has seen it. Until then the app says what it asked for. */
const ASKED_FOR = 90_000

type Parts = {
  settings: Settings
  observatory(origin: string): Observatory
  changed(): void
  tell(n: Notice[]): void
  clock?(): number
  /** the key to a house that the app set up itself, and what is to be done once it opened the door */
  key?(origin: string): string | null
  entered?(): void
}

export class House {
  look: Look
  private readonly p: Parts
  private obs: Observatory | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private running: Promise<void> | null = null
  private again = false
  private asked = new Map<string, { paused: boolean; until: number }>()
  /** the last good look, kept over a short loss of the network so that nothing is told twice or missed */
  private lastGood: Look = { status: 'none' }
  /** the look up to which everything was told: an older one while the person wants no word */
  private toldAt: Look = { status: 'none' }

  constructor(p: Parts) {
    this.p = p
    this.look = { status: 'none' }
    this.open()
  }
  private now() { return (this.p.clock ?? Date.now)() }
  get observatory(): Observatory | null { return this.obs }

  /** Looks at the address in the settings from now on. */
  open(): void {
    const { origin } = this.p.settings.now
    this.obs = origin === null ? null : this.p.observatory(origin)
    this.asked.clear()
    this.notBefore = 0
    this.lastGood = this.toldAt = { status: 'none' }
    this.look = { status: this.obs ? 'looking' : 'none' }
    this.p.changed()
    if (this.obs) void this.refresh()
  }

  /** One look at a time. Asked for during one, another follows it. */
  refresh(): Promise<void> {
    if (this.running) { this.again = true; return this.running }
    this.running = (async () => {
      do { this.again = false; await this.once() } while (this.again)
    })().finally(() => {
      this.running = null
      if (this.timer) clearTimeout(this.timer)
      this.timer = setTimeout(() => void this.refresh(), EVERY)
    })
    return this.running
  }
  stop(): void { if (this.timer) clearTimeout(this.timer) }

  private async once(): Promise<void> {
    const obs = this.obs
    if (!obs) return
    let seen = await obs.look()
    if (seen.status === 'login' && await this.enter(obs)) seen = await obs.look()
    if (obs !== this.obs) return // the address was changed meanwhile
    const last = this.lastGood.status === 'ok' ? this.lastGood : null
    // a list that could not be read this time is as it was: nothing in it is new when it can be read again
    const after: Look = seen.status === 'ok' ? { status: 'ok', creatures: seen.creatures.map((c) => this.asAsked(c)), asks: seen.asks ?? last?.asks ?? null, done: seen.done ?? last?.done ?? null, signedOut: seen.signedOut ?? last?.signedOut ?? null, ...(seen.quiet ? { quiet: true as const } : {}) } : seen
    this.look = after
    if (after.status === 'ok') {
      const { away } = this.p.settings.now
      // an alert that is over is forgotten, so the same one is told again when it comes back
      const current = new Set(after.creatures.flatMap((c) => (c.reachable ? c.needs.map((n) => needKey(c.id, n)) : away.filter((k) => k.startsWith(`${c.id} `)))))
      if (away.some((k) => !current.has(k))) this.p.settings.set({ away: away.filter((k) => current.has(k)) })
      // in the quiet hours nothing is told; what still waits after them is
      const held = after.quiet && this.toldAt.status === 'ok', told = held ? [] : news(this.toldAt, after)
      this.lastGood = after
      if (!held) this.toldAt = after
      this.p.changed()
      if (told.length) this.p.tell(told)
    } else this.p.changed()
  }
  private notBefore = 0
  /** A house that the app set up knows its key. One that doesn't is asked again after a while only: it counts wrong ones. */
  private async enter(obs: Observatory): Promise<boolean> {
    const key = this.p.key?.(obs.origin)
    if (!key || this.now() < this.notBefore) return false
    try {
      if (!await obs.enter(key)) { this.notBefore = this.now() + 600_000; return false }
    } catch { return false }
    this.p.entered?.()
    return true
  }
  private asAsked(c: Creature): Creature {
    const a = this.asked.get(c.id)
    if (!a || !c.reachable) return c
    if (a.paused === c.paused || this.now() >= a.until) { this.asked.delete(c.id); return c }
    return { ...c, paused: a.paused, awake: a.paused ? false : c.awake, line: a.paused ? 'Paused' : 'Goes on' }
  }

  private async each(ids: string[], paused: boolean): Promise<string[]> {
    const obs = this.obs
    if (!obs) throw new Error('no observatory yet')
    const done: string[] = []
    let failed: string | null = null
    await Promise.all(ids.map(async (id) => {
      try {
        await (paused ? obs.pause(id) : obs.resume(id))
        this.asked.set(id, { paused, until: this.now() + ASKED_FOR })
        done.push(id)
      } catch (err) { failed = (err as Error).message }
    }))
    const { pausedHere } = this.p.settings.now
    const left = paused ? [...new Set([...pausedHere, ...done])] : pausedHere.filter((id) => !done.includes(id))
    this.p.settings.set({ pausedHere: left, ...(left.length ? {} : { pausedByClose: false }) })
    await this.refresh()
    if (failed !== null) throw new Error(`${done.length} of ${ids.length} ${paused ? 'paused' : 'go on'}: ${failed}`)
    return done
  }
  async pauseAll(byClose = false): Promise<void> {
    await this.refresh() // the last look may be from before somebody was let go on
    // who was paused before stays out of it, and is not woken by "Go on"
    const ids = creaturesOf(this.look).filter((c) => c.reachable && !c.paused).map((c) => c.id)
    if (!ids.length) return
    if (byClose) this.p.settings.set({ pausedByClose: true })
    await this.each(ids, true)
  }
  async resumeAll(): Promise<void> {
    const cs = creaturesOf(this.look).filter((c) => c.paused)
    const here = cs.filter((c) => this.p.settings.now.pausedHere.includes(c.id))
    const ids = (here.length ? here : cs).map((c) => c.id)
    if (ids.length) await this.each(ids, false)
  }
  /** Ends a pause that closing the window began, and only that one: whoever was paused before stays paused. */
  async wokenByWindow(): Promise<void> {
    if (!this.p.settings.now.pausedByClose) return
    await this.refresh()
    if (this.look.status !== 'ok') return // not reached, or not logged in: the next look that is good tries again
    const { pausedHere } = this.p.settings.now
    // also one that does not show as paused yet: its program may not have seen the pause so soon after it
    const ids = creaturesOf(this.look).filter((c) => pausedHere.includes(c.id)).map((c) => c.id)
    if (ids.length) await this.each(ids, false)
    else this.p.settings.set({ pausedHere: [], pausedByClose: false })
  }
  get paused(): boolean { return allPaused(creaturesOf(this.look)) }
}
