import type { Clock } from "./clock.ts";

// What is left of the money for its model, from the server its model is behind. That one counts and decides:
// what is done with the answer here can only be stricter.
export type Left = {
  share: number; // 0..1, the smaller of the day's and the week's
  opens: boolean; // enough to begin a wake or a sleep
  ending: boolean; // only just enough to finish well
  more: number | null; // when more comes, epoch ms; null: not known, or there is enough
  say: string | null; // why there is none
  spent: number; // dollars since the time asked about
};
/** now(): the last answer, null when older than 2 minutes. ask(): null without an answer. */
export type Purse = { now(): Left | null; ask(since?: number): Promise<Left | null> };

const HOLDS_MS = 2 * 60_000;
const ANSWER_WITHIN_MS = 5000;
/** How often it is asked: while a wake or sleep runs, and otherwise. */
export const OFTEN_MS = 5000;
export const SELDOM_MS = 60_000;

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** An answer as it was sent or saved; null when it is not a whole one. */
export function readLeft(v: unknown): Left | null {
  const l = v as Left | null;
  if (!l || typeof l !== "object" || !isNum(l.share) || typeof l.opens !== "boolean" || typeof l.ending !== "boolean") return null;
  if ((l.more !== null && !isNum(l.more)) || (l.say !== null && typeof l.say !== "string") || !isNum(l.spent) || l.spent < 0) return null;
  return { share: Math.min(1, Math.max(0, l.share)), opens: l.opens, ending: l.ending, more: l.more, say: l.say, spent: l.spent };
}

/** What it may be at `t`, as far as is known now: more has come by then, or can come at any moment. */
export const leftAt = (l: Left | null, t: number): Left | null => (l && !l.opens && (l.more === null || t >= l.more) ? { ...l, opens: true } : l);

/** `url` ends in /v1. */
export function purse(url: string, token: string, clock: Clock): Purse {
  let last: { left: Left; at: number } | null = null;
  return {
    // in both directions: the clock can be set back
    now: () => (last && Math.abs(clock.now() - last.at) <= HOLDS_MS ? last.left : null),
    async ask(since) {
      try {
        const r = await fetch(`${url}/left${since === undefined ? "" : `?since=${since}`}`, {
          redirect: "error", signal: AbortSignal.timeout(ANSWER_WITHIN_MS), headers: { authorization: `Bearer ${token}` },
        });
        const left = readLeft(await r.json());
        if (!r.ok || !left) return null;
        last = { left, at: clock.now() };
        return left;
      } catch {
        return null;
      }
    },
  };
}

/** When the purse is asked. `keep` gets each answer. */
export class Asking {
  private purse: Purse;
  private clock: Clock;
  private keep: (left: Left) => void;
  private last: Left | null = null; // what the last question brought
  private at = -Infinity;
  private about: number | undefined; // since when the last one that got an answer asked
  private out: Promise<unknown> | null = null; // the question that has no answer yet

  constructor(purse: Purse | null, clock: Clock, keep: (left: Left) => void) {
    this.purse = purse ?? { now: () => null, ask: async () => null };
    this.clock = clock;
    this.keep = keep;
  }

  now(): Left | null {
    return this.purse.now();
  }

  /** The money is about to end, by an answer about the wake that began at `since`. One from before it is about the wake before. */
  ending(since: number | undefined): boolean {
    return this.about === since && this.now()?.ending === true;
  }

  // never throws: a wake must end whatever comes of it
  async ask(since?: number): Promise<Left | null> {
    this.at = this.clock.now();
    const asked = this.purse.ask(since).then((left) => {
      this.last = left;
      if (left) {
        this.about = since;
        this.keep(left);
      }
      return left;
    }).catch(() => (this.last = null));
    this.out = asked;
    return asked;
  }

  private since(): number {
    return Math.abs(this.clock.now() - this.at);
  }

  /** `since`: when the wake or sleep that runs began. */
  poll(every: number, since?: number): void {
    if (this.since() >= every) void this.ask(since);
  }

  /** Before anything starts. A no, or no answer, holds until the next poll. */
  async ready(): Promise<Left | null> {
    await this.out;
    return this.last?.opens && this.since() >= OFTEN_MS ? this.ask() : this.last;
  }

  /** The next question is about another model. */
  forget(): void {
    this.at = -Infinity;
    this.last = null;
  }
}
