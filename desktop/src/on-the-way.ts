// What the page has sent to the house and not heard back about: a message, a press, a file. Quitting waits a moment for
// these, so that a press on "Send" right before "Quit" is not cut in the middle.
export class OnTheWay {
  private readonly open = new Set<number>()
  private waiting: (() => void)[] = []
  /** Something that changes the house went out. Looking (GET) is not counted: nothing is lost with it. */
  began(id: number, method: string): void { if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') this.open.add(id) }
  /** It was answered, or it failed: either way nothing more comes of waiting for it. */
  ended(id: number): void {
    if (!this.open.delete(id) || this.open.size) return
    for (const done of this.waiting.splice(0)) done()
  }
  get count(): number { return this.open.size }
  /** Resolves true once nothing is on its way, or false when that took longer than `ms`. */
  idle(ms: number): Promise<boolean> {
    if (!this.open.size) return Promise.resolve(true)
    return new Promise((done) => {
      const t = setTimeout(() => { this.waiting = this.waiting.filter((w) => w !== yes); done(false) }, ms)
      const yes = () => { clearTimeout(t); done(true) }
      this.waiting.push(yes)
    })
  }
}
