import type { Config } from "./config.ts";

export type Window = { used: number; resetsAt: number }; // used 0..1, resetsAt epoch ms
export type Usage = { fiveHour: Window; week: Window; at: number } | null; // null = unknown
export type EnergyState = { usage: Usage; ownWeek: number; ownCostUsd: number; now: number };
export type Decision = { ok: true } | { ok: false; why: "reserve" | "share" | "pace" | "exhausted"; retryAt: number };

const HOUR = 3_600_000;
const WEEK = 7 * 24 * HOUR;
const DAY_FRACTION = 1 / 7;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function parseWindow(w: unknown, scale: 1 | 100): { used: number; resetsAt: number } | null {
  if (!isObj(w)) return null;
  const { utilization, resetsAt } = w;
  if (typeof utilization !== "number" || !Number.isFinite(utilization)) return null;
  if (typeof resetsAt !== "number" || !Number.isFinite(resetsAt)) return null;
  return { used: Math.min(1, Math.max(0, utilization / scale)), resetsAt: resetsAt * 1000 };
}

export function parseUsage(rateLimitInfo: unknown, scale: 1 | 100 | null, now: number): Usage {
  if (scale === null || !isObj(rateLimitInfo) || !isObj(rateLimitInfo.unifiedWindows)) return null;
  const fiveHour = parseWindow(rateLimitInfo.unifiedWindows.five_hour, scale);
  const week = parseWindow(rateLimitInfo.unifiedWindows.seven_day, scale);
  return fiveHour && week ? { fiveHour, week, at: now } : null;
}

// Weekly use the wake caused: last reading minus first. With fewer than two readings, subtract
// from lastKnown (may overcount, never undercounts). A weekly reset in between counts the new
// week's use so far. Never negative.
export function weekDelta(readings: Usage[], lastKnown: Usage): number {
  const rs = readings.filter((r): r is NonNullable<Usage> => r !== null);
  const last = rs[rs.length - 1];
  if (!last) return 0;
  const first = rs.length >= 2 ? rs[0]! : lastKnown;
  if (!first || first.week.resetsAt !== last.week.resetsAt) return last.week.used;
  return Math.max(0, last.week.used - first.week.used);
}

// a window whose reset has passed counts as unused
const usedNow = (w: Window, now: number) => (w.resetsAt <= now ? 0 : w.used);

export function energyLevel(s: EnergyState, c: Config): number {
  const ownTerm = (own: number, cap: number) => (cap > 0 ? 1 - own / cap : 0);
  let m: number;
  if (s.usage === null) {
    m = ownTerm(s.ownCostUsd, c.weeklyBudgetUsd);
  } else {
    m = Math.min(
      ownTerm(s.ownWeek, c.weeklyShare),
      1 - usedNow(s.usage.week, s.now) / c.weeklyReserve,
      1 - usedNow(s.usage.fiveHour, s.now) / c.fiveHourReserve,
    );
  }
  return Math.min(100, Math.max(0, Math.round(100 * m)));
}

export function mayWake(s: EnergyState, c: Config, opts?: { force?: boolean }): Decision {
  const force = opts?.force === true;
  const u = s.usage;
  if (u === null) {
    // unknown usage: own rolling 7-day cost against the budget stands in for the share
    if (!force && energyLevel(s, c) <= 0) return { ok: false, why: "share", retryAt: s.now + HOUR };
    return { ok: true };
  }
  const five = usedNow(u.fiveHour, s.now);
  const week = usedNow(u.week, s.now);

  const exhausted = [u.fiveHour, u.week].filter((w) => usedNow(w, s.now) >= 1);
  if (exhausted.length > 0) {
    return { ok: false, why: "exhausted", retryAt: Math.min(...exhausted.map((w) => w.resetsAt)) };
  }
  if (force) return { ok: true };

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
