import { isKind, type Kind } from "./day.ts";

// The day split into parts. Each part names an activity profile: how long one wake may run (its session)
// and how long it may rest between wakes. How much of the allowance it may use is the quota, not the schedule.
//
// A part as the engine uses it (Part): maxWakeMinutes 0 sleeps through the part, null lets a wake run the whole
// part; maxRestMinutes null sets no limit on rest (it alone decides), 0 still waits about a minute.
//
// A part can also say what it is for (kind); one that does not is told nothing of that.
//
// limits.json holds { schedule: [{start, end, profile, kind?}], profiles: {id: {maxWakeMinutes, maxRestMinutes}} }.
// The older form, windows with a share ({start, end, share, maxWakeMinutes?, maxRestMinutes?}), is still read.
export type Profile = { maxWakeMinutes: number | null; maxRestMinutes: number | null };
export type Part = { start: string; end: string; kind?: Kind } & Profile; // "HH:MM" local time
/** the older window form */
export type WindowSpec = { start: string; end: string; share: number; maxWakeMinutes?: number; maxRestMinutes?: number };
export type PartSpec = { start: string; end: string; profile: string; kind?: unknown };
const OLD_MAX_REST_MIN = 5; // what an older window without a rest means
export const BUILTIN_PROFILES: Readonly<Record<string, Profile>> = {
  // a rest before a part it sleeps through ends at that part's start; it then waits for the part to end
  asleep: { maxWakeMinutes: 0, maxRestMinutes: 0 },
  dozing: { maxWakeMinutes: 20, maxRestMinutes: 180 },
  steady: { maxWakeMinutes: 60, maxRestMinutes: 45 },
  restless: { maxWakeMinutes: null, maxRestMinutes: 5 },
};
export const DEFAULT_SCHEDULE: Part[] = [{ start: "00:00", end: "00:00", maxWakeMinutes: 60, maxRestMinutes: null }];

const DAY_MIN = 24 * 60;
const MAX_PARTS = 96; // one for every quarter of an hour
const STEP_MS = 15 * 60_000;
const MAX_STEPS = (25 * 60) / 15; // 24 h + 1 h, so a DST day still finds the end

function minutes(t: unknown): number | null {
  if (typeof t !== "string") return null;
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(t);
  if (!m) return null;
  const v = Number(m[1]) * 60 + Number(m[2]);
  return v % 15 === 0 ? v : null;
}

const validShare = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1 && Math.abs(v * 20 - Math.round(v * 20)) < 1e-9;

// null when valid, else the reason
export function validSchedule(v: unknown): string | null {
  if (!Array.isArray(v) || v.length < 1 || v.length > MAX_PARTS) return `schedule must be a list of 1 to ${MAX_PARTS} windows`;
  const ws = v as Partial<Record<keyof WindowSpec, unknown>>[];
  if (!ws.every((w) => w && typeof w === "object" && minutes(w.start) !== null && minutes(w.end) !== null)) {
    return "times must be HH:MM in steps of 15 minutes";
  }
  if (!ws.every((w) => validShare(w.share))) return "share must be 0 to 1 in steps of 5%";
  const len = (w: (typeof ws)[number]) => (minutes(w.end)! - minutes(w.start)! + DAY_MIN) % DAY_MIN || DAY_MIN;
  const validMax = (w: (typeof ws)[number]) =>
    w.maxWakeMinutes === undefined || (typeof w.maxWakeMinutes === "number" && Number.isInteger(w.maxWakeMinutes) && w.maxWakeMinutes >= 0 && w.maxWakeMinutes <= len(w));
  if (!ws.every(validMax)) return "run time per wake must be whole minutes from 0 to the window's length";
  const validRest = (w: (typeof ws)[number]) =>
    w.maxRestMinutes === undefined || (typeof w.maxRestMinutes === "number" && Number.isInteger(w.maxRestMinutes) && w.maxRestMinutes >= 0 && w.maxRestMinutes <= DAY_MIN);
  if (!ws.every(validRest)) return "rest between wakes must be whole minutes from 0 to 1440";
  let total = 0;
  for (let i = 0; i < ws.length; i++) {
    const s = minutes(ws[i]!.start)!;
    const e = minutes(ws[i]!.end)!;
    total += (e - s + DAY_MIN) % DAY_MIN || DAY_MIN;
    if (i + 1 < ws.length && e !== minutes(ws[i + 1]!.start)) return "windows must follow each other with no gap or overlap";
  }
  if (total > DAY_MIN) return "windows must follow each other with no gap or overlap";
  if (total < DAY_MIN || minutes(ws.at(-1)!.end) !== minutes(ws[0]!.start)) return "windows must cover all 24 hours";
  return null;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function localMinute(now: number, timeZone: string | null): number {
  const key = timeZone ?? "";
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat("en-GB", { hour: "numeric", minute: "numeric", hourCycle: "h23", timeZone: timeZone ?? undefined });
    formatters.set(key, f);
  }
  const parts = f.formatToParts(new Date(now));
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return (get("hour") % 24) * 60 + get("minute");
}

const PROFILE_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const isMin = (v: unknown, lo: number, hi: number) => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
/** a custom profile: a session of 1 to 1440 minutes or the whole part (null); a rest of 0 to 1440 minutes or no limit (null) */
export const validProfile = (p: unknown): p is Profile =>
  !!p && typeof p === "object" && !Array.isArray(p) &&
  ((p as Profile).maxWakeMinutes === null || isMin((p as Profile).maxWakeMinutes, 1, DAY_MIN)) &&
  ((p as Profile).maxRestMinutes === null || isMin((p as Profile).maxRestMinutes, 0, DAY_MIN));

// null when valid, else the reason
export function validParts(v: unknown, profiles: unknown): string | null {
  if (profiles !== undefined) {
    if (!profiles || typeof profiles !== "object" || Array.isArray(profiles)) return "profiles must be an object";
    for (const [id, p] of Object.entries(profiles)) {
      if (!PROFILE_ID.test(id) || id in BUILTIN_PROFILES) return `profile id ${id} is not allowed`;
      if (!validProfile(p)) return `profile ${id} must have a session of 1 to 1440 minutes or none, and a rest of 0 to 1440 minutes or none`;
    }
  }
  const known = (id: unknown) => typeof id === "string" && (id in BUILTIN_PROFILES || (!!profiles && Object.hasOwn(profiles as object, id)));
  const asWindows = Array.isArray(v) ? v.map((w) => ({ start: w?.start, end: w?.end, share: 1 })) : v;
  const shape = validSchedule(asWindows);
  if (shape) return shape;
  if (!(v as { profile?: unknown }[]).every((w) => known(w.profile))) return "every part must name a known profile";
  return null;
}

const len = (w: { start: string; end: string }) => (minutes(w.end)! - minutes(w.start)! + DAY_MIN) % DAY_MIN || DAY_MIN;

/** The schedule and five-hour quota a limits layer sets, from either form; null when it sets no valid schedule.
 *  An old window: share 0 or no run time is the built-in asleep; a missing run time is the engine's wake limit,
 *  a missing rest is 5 minutes, a rest as long as the window or longer is no limit. Its largest share becomes the quota. */
export function partsFrom(l: Record<string, unknown>, wakeLimitMin: number): { schedule: Part[]; fiveHourShare: number | null } | null {
  const v = l.schedule;
  if (Array.isArray(v) && v.length > 0 && v.every((w) => w && typeof w === "object" && "profile" in w)) {
    if (validParts(v, l.profiles) !== null) return null;
    const profiles = (l.profiles ?? {}) as Record<string, Profile>;
    const schedule = (v as PartSpec[]).map((w) => {
      const p = BUILTIN_PROFILES[w.profile] ?? profiles[w.profile]!;
      // whether it sleeps is the profile's to say; a kind that is not known, or says otherwise, is left out
      const kind = isKind(w.kind) && (w.kind === "sleep") === (p.maxWakeMinutes === 0) ? { kind: w.kind } : {};
      return { start: w.start, end: w.end, maxWakeMinutes: p.maxWakeMinutes, maxRestMinutes: p.maxRestMinutes, ...kind };
    });
    return { schedule, fiveHourShare: null };
  }
  if (validSchedule(v) !== null) return null;
  const ws = v as WindowSpec[];
  const schedule = ws.map((w) => w.share === 0 || w.maxWakeMinutes === 0 ? { start: w.start, end: w.end, ...BUILTIN_PROFILES.asleep! } : {
    start: w.start, end: w.end,
    maxWakeMinutes: w.maxWakeMinutes === undefined ? wakeLimitMin : w.maxWakeMinutes >= len(w) ? null : w.maxWakeMinutes,
    maxRestMinutes: w.maxRestMinutes === undefined ? OLD_MAX_REST_MIN : w.maxRestMinutes >= len(w) ? null : w.maxRestMinutes,
  });
  const most = Math.max(0, ...ws.map((w) => w.share));
  return { schedule, fiveHourShare: most > 0 ? most : 1 };
}

// maxWakeMs: 0 sleeps through the part, null runs the whole part
export type ActiveWindow = { startsAt: number; endsAt: number; maxWakeMs: number | null };
const maxMs = (w: Part) => (w.maxWakeMinutes === null ? null : w.maxWakeMinutes * 60_000);

// the part in force at `now`, when it started and when it ends (epoch ms); `s` must be valid
export function activeWindow(s: Part[], now: number, timeZone: string | null): ActiveWindow {
  // one part all day: nothing to find; it counts as the last 24 hours
  if (s.length === 1) return { startsAt: now - DAY_MIN * 60_000, endsAt: now + DAY_MIN * 60_000, maxWakeMs: maxMs(s[0]!) };
  const m = localMinute(now, timeZone);
  const w = s[indexAt(s, m)]!;
  // minutes of local time from now to the end; a step at or past it is the end, so an end
  // inside an hour skipped by DST still ends the window
  const dist = (minutes(w.end)! - m + DAY_MIN) % DAY_MIN || DAY_MIN;
  const progress = (t: number) => (localMinute(t, timeZone) - m + DAY_MIN) % DAY_MIN || DAY_MIN;
  // start two hours short of the plain-clock end, so any DST shift is still stepped over
  const skip = Math.max(1, Math.floor((dist - 120) / 15));
  let t = now - (now % STEP_MS) + skip * STEP_MS;
  for (let i = skip; i < MAX_STEPS; i++, t += STEP_MS) {
    if (progress(t) >= dist) break;
  }
  return { startsAt: t - len(w) * 60_000, endsAt: t, maxWakeMs: maxMs(w) };
}

function indexAt(s: { start: string; end: string }[], m: number): number {
  const i = s.findIndex((x) => {
    const start = minutes(x.start)!;
    const len = (minutes(x.end)! - start + DAY_MIN) % DAY_MIN || DAY_MIN;
    return (m - start + DAY_MIN) % DAY_MIN < len;
  });
  return i < 0 ? 0 : i;
}

/** What the part in force now is for; undefined when nobody said. */
export const kindAt = (s: Part[], now: number, timeZone: string | null): Kind | undefined => s[indexAt(s, localMinute(now, timeZone))]!.kind;

/** The day of one that is on call: no part of it sleeps, and a wake may last as long as the longest its own day allows. */
export function onCallDay(s: Part[], wakeLimitMin: number): Part[] {
  const most = Math.max(0, ...s.map((w) => w.maxWakeMinutes ?? wakeLimitMin));
  return [{ start: "00:00", end: "00:00", maxWakeMinutes: most || wakeLimitMin, maxRestMinutes: null }];
}

// the longest rest a part allows, or null for no limit; 0 still waits a minute, so nothing loops hot
export const restMs = (w: Part) => (w.maxRestMinutes === null ? null : Math.max(1, w.maxRestMinutes) * 60_000);

// the latest a wake resting now may sleep until: this part's rest, or the next part's start plus its rest
// (Infinity when neither sets a limit)
export function restCap(s: Part[], now: number, timeZone: string | null): number {
  const cur = s[indexAt(s, localMinute(now, timeZone))]!;
  const a = activeWindow(s, now, timeZone);
  const next = s.length === 1 ? cur : s[(s.indexOf(cur) + 1) % s.length]!;
  const here = restMs(cur), there = restMs(next);
  return Math.min(here === null ? Infinity : now + here, there === null ? Infinity : a.endsAt + there);
}

// the current part's rest in whole minutes, as told to the wake; null when it sets no limit
export const restMinutes = (s: Part[], now: number, timeZone: string | null): number | null => {
  const ms = restMs(s[indexAt(s, localMinute(now, timeZone))]!);
  return ms === null ? null : ms / 60_000;
};
