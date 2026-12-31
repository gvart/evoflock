import type { Config } from "./config.ts";
import type { Left } from "./purse.ts";
import { activeWindow } from "./schedule.ts";

export type Window = { used: number; resetsAt: number }; // used 0..1, resetsAt epoch ms
export type Usage = { fiveHour: Window; week: Window; at: number } | null; // null = unknown
// The quota is its own use: ownWeek and ownFive are the use its own wakes caused (see weekDelta), against
// weeklyShare and fiveHourShare. Use outside its wakes, by anyone, is not counted against it; the reserves
// and the exhausted check still see the whole account.
// ownRunMs: how long its own wakes ran in the last five hours. Under a five-hour quota below 1, that share of
// five hours of wake time stands in for use when usage is unknown, and bounds it when the numbers stop moving.
// window: the part of the day in force now (see activeWindow); a part with no session sleeps through.
export type EnergyWindow = { endsAt: number; startsAt?: number; maxWakeMs?: number | null };
// day: today's minutes, for a mind with a time limit. They then stand in for all the use above.
export type DayLimit = { usedMs: number; allowedMs: number; resetsAt: number };
// money: what is left of it, for a mind with a limit in money; null: not known. It too stands in for all the use above.
export type EnergyState = { usage: Usage; ownWeek: number; ownFive: number; window: EnergyWindow; ownRunMs: number; now: number; day?: DayLimit; money?: Left | null };
export type Decision = { ok: true } | { ok: false; why: "reserve" | "share" | "pace" | "exhausted" | "window" | "quota" | "money"; retryAt: number };
export const FIVE_HOURS = 5 * 3_600_000;

const HOUR = 3_600_000;
const WEEK = 7 * 24 * HOUR;
const DAY_FRACTION = 1 / 7;
const DAY = 24 * HOUR;

// a part with no session allows no wakes
const closed = (w: EnergyWindow) => w.maxWakeMs === 0;
// how long its wakes may run in five hours: its five-hour quota of them
const runCap = (c: Config) => c.fiveHourShare * FIVE_HOURS;
// a run-time quota spent: look again in a while, as older wake time leaves the five hours
const RUN_RETRY = 15 * 60_000;
// nobody knows when there is money: ask again
const MONEY_RETRY = 60_000;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function parseWindow(w: unknown, scale: 1 | 100): { used: number; resetsAt: number } | null {
  if (!isObj(w)) return null;
  const { utilization, resetsAt } = w;
  if (typeof utilization !== "number" || !Number.isFinite(utilization)) return null;
  if (typeof resetsAt !== "number" || !Number.isFinite(resetsAt)) return null;
  return { used: Math.min(1, Math.max(0, utilization / scale)), resetsAt: resetsAt * 1000 };
}

export function parseUsage(rateLimitInfo: unknown, scale: 1 | 100 | null, now: number): Usage {
  if (!isObj(rateLimitInfo) || !isObj(rateLimitInfo.unifiedWindows)) return null;
  // Nobody set the scale (a home in a container never had it, so its limits counted nothing): tell it from the readings.
  // Anything above 1 can only be a percent; up to 1 it is read as a part of the whole, which is what the plan reports today.
  const five = rateLimitInfo.unifiedWindows.five_hour, seven = rateLimitInfo.unifiedWindows.seven_day;
  const over = (w: unknown) => isObj(w) && typeof w.utilization === "number" && w.utilization > 1;
  const by = scale ?? (over(five) || over(seven) ? 100 : 1);
  const fiveHour = parseWindow(five, by);
  const week = parseWindow(seven, by);
  return fiveHour && week ? { fiveHour, week, at: now } : null;
}

// Weekly use the wake caused. Use outside its own wakes must not be counted as the wake's
// (the 70%/85% reserves keep room for that use), so only trustworthy baselines count:
// two or more readings in the wake's current week (last minus first), or a single reading with a
// lastKnown from the same week taken at most 30 minutes earlier. Anything else is 0. Never negative.
const LAST_KNOWN_MAX_AGE = 30 * 60_000;
function delta(readings: Usage[], lastKnown: Usage, k: "week" | "fiveHour"): number {
  const rs = readings.filter((r): r is NonNullable<Usage> => r !== null);
  const last = rs[rs.length - 1];
  if (!last) return 0;
  if (rs.length >= 2) {
    const same = rs.filter((r) => r[k].resetsAt === last[k].resetsAt);
    return same.length >= 2 ? Math.max(0, last[k].used - same[0]![k].used) : 0;
  }
  if (!lastKnown || lastKnown[k].resetsAt !== last[k].resetsAt) return 0;
  if (last.at - lastKnown.at > LAST_KNOWN_MAX_AGE) return 0;
  return Math.max(0, last[k].used - lastKnown[k].used);
}
export const weekDelta = (readings: Usage[], lastKnown: Usage): number => delta(readings, lastKnown, "week");
// five-hour use the wake caused, by the same rules
export const fiveDelta = (readings: Usage[], lastKnown: Usage): number => delta(readings, lastKnown, "fiveHour");

// a window whose reset has passed counts as unused
const usedNow = (w: Window, now: number) => (w.resetsAt <= now ? 0 : w.used);
// own five-hour use, counted as 0 once the five-hour reset has passed
export const ownFiveNow = (s: EnergyState) => (s.usage === null || s.usage.fiveHour.resetsAt <= s.now ? 0 : s.ownFive);

export function energyLevel(s: EnergyState, c: Config): number {
  const ownTerm = (own: number, cap: number) => (cap > 0 ? 1 - own / cap : 0);
  let m: number;
  if (s.money !== undefined) {
    m = s.money ? s.money.share : 0;
  } else if (s.day) {
    m = ownTerm(s.day.usedMs, s.day.allowedMs);
  } else if (s.usage === null) {
    m = c.fiveHourShare < 1 ? ownTerm(s.ownRunMs, runCap(c)) : 1;
  } else {
    m = Math.min(
      ownTerm(s.ownWeek, c.weeklyShare),
      1 - usedNow(s.usage.week, s.now) / c.weeklyReserve,
      1 - usedNow(s.usage.fiveHour, s.now) / c.fiveHourReserve,
    );
    // usage numbers may stop moving, so own wake time counts too
    if (c.fiveHourShare < 1) m = Math.min(m, ownTerm(ownFiveNow(s), c.fiveHourShare), ownTerm(s.ownRunMs, runCap(c)));
  }
  return Math.min(100, Math.max(0, Math.round(100 * m)));
}

export function mayWake(s: EnergyState, c: Config, opts?: { force?: boolean }): Decision {
  const force = opts?.force === true;
  const u = s.usage;
  const win = s.window;
  if (s.money !== undefined) {
    // also when forced: without money no call is answered
    if (!s.money?.opens) return { ok: false, why: "money", retryAt: s.money?.more && s.money.more > s.now ? s.money.more : s.now + MONEY_RETRY };
    return !force && closed(win) ? { ok: false, why: "window", retryAt: win.endsAt } : { ok: true };
  }
  if (s.day) {
    if (force) return { ok: true };
    if (closed(win)) return { ok: false, why: "window", retryAt: win.endsAt };
    return s.day.usedMs >= s.day.allowedMs ? { ok: false, why: "quota", retryAt: s.day.resetsAt } : { ok: true };
  }
  if (u === null) {
    if (!force && closed(win)) return { ok: false, why: "window", retryAt: win.endsAt };
    // unknown usage: its own wake time in the last five hours, against its five-hour quota of them, stands in for use
    if (!force && c.fiveHourShare < 1 && s.ownRunMs >= runCap(c)) return { ok: false, why: "quota", retryAt: s.now + RUN_RETRY };
    return { ok: true };
  }
  const five = usedNow(u.fiveHour, s.now);
  const week = usedNow(u.week, s.now);

  const exhausted = [u.fiveHour, u.week].filter((w) => usedNow(w, s.now) >= 1);
  if (exhausted.length > 0) {
    return { ok: false, why: "exhausted", retryAt: Math.min(...exhausted.map((w) => w.resetsAt)) };
  }
  if (force) return { ok: true };
  if (closed(win)) return { ok: false, why: "window", retryAt: win.endsAt };
  // its five-hour quota: its own use in this five-hour allowance
  if (c.fiveHourShare < 1 && ownFiveNow(s) >= c.fiveHourShare) return { ok: false, why: "quota", retryAt: u.fiveHour.resetsAt };
  // its own wake time, whatever the usage numbers say
  if (c.fiveHourShare < 1 && s.ownRunMs >= runCap(c)) return { ok: false, why: "quota", retryAt: s.now + RUN_RETRY };

  const blocking: Window[] = [];
  if (five > c.fiveHourReserve) blocking.push(u.fiveHour);
  if (week > c.weeklyReserve) blocking.push(u.week);
  if (blocking.length > 0) {
    return { ok: false, why: "reserve", retryAt: Math.min(...blocking.map((w) => w.resetsAt)) };
  }

  const weekStart = u.week.resetsAt - WEEK;
  const elapsed = Math.min(1, Math.max(0, (s.now - weekStart) / WEEK));
  const paceRetry = () =>
    Math.min(u.week.resetsAt, Math.max(s.now, weekStart + (s.ownWeek / c.weeklyShare - DAY_FRACTION) * WEEK));
  if (s.ownWeek >= c.weeklyShare) return { ok: false, why: "share", retryAt: paceRetry() };
  if (s.ownWeek > c.weeklyShare * Math.min(1, elapsed + DAY_FRACTION)) {
    return { ok: false, why: "pace", retryAt: paceRetry() };
  }
  return { ok: true };
}

/** The first time from `t` on at which the parts of the day, and a day's minutes or the money under such a limit, let it
 *  wake. `day` and `money`: those as they are for a given time. */
export function opensAt(t: number, c: Config, day: (t: number) => DayLimit | undefined, money?: (t: number) => Left | undefined): number {
  // it may take several: midnight can be in a part it sleeps through, and another such part can follow
  for (let i = 0; i < 20; i++) {
    const may = mayWake({ usage: null, ownWeek: 0, ownFive: 0, window: activeWindow(c.schedule, t, c.timeZone), ownRunMs: 0, now: t, day: day(t), money: money?.(t) }, c);
    if (may.ok) return t;
    t = may.retryAt;
  }
  return t;
}

/** How long it rests when it did not say: the default, ±30% by arousal. High arousal wakes sooner. */
export function restInterval(c: Config, arousal: number): number {
  const a = Math.min(1, Math.max(0, arousal));
  return Math.min(c.maxIntervalMs, Math.max(c.minIntervalMs, Math.round(c.defaultIntervalMs * (1.3 - 0.6 * a))));
}
