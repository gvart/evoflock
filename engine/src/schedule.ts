// The day split into windows. Each window's share caps how much of the five-hour allowance
// its own wakes may use while that window lasts. A share of 0 means no wakes in that window.
// maxWakeMinutes: how long one wake may run in that window (0: no wakes; missing: the config's wakeLimitMs).
// maxRestMinutes: the longest rest between wakes in that window (missing: 5; 0: about a minute).
export type WindowSpec = { start: string; end: string; share: number; maxWakeMinutes?: number; maxRestMinutes?: number }; // "HH:MM" local time
export const DEFAULT_MAX_REST_MIN = 5;
export const DEFAULT_SCHEDULE: WindowSpec[] = [{ start: "00:00", end: "00:00", share: 1, maxWakeMinutes: 60 }];

const DAY_MIN = 24 * 60;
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
  if (!Array.isArray(v) || v.length < 1 || v.length > 8) return "schedule must be a list of 1 to 8 windows";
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

// a copy holding only the known fields
export const copySchedule = (s: WindowSpec[]): WindowSpec[] =>
  s.map((w) => ({
    start: w.start, end: w.end, share: w.share,
    ...(w.maxWakeMinutes === undefined ? {} : { maxWakeMinutes: w.maxWakeMinutes }),
    ...(w.maxRestMinutes === undefined ? {} : { maxRestMinutes: w.maxRestMinutes }),
  }));

// maxWakeMs: null when the window does not set it
export type ActiveWindow = { share: number; startsAt: number; endsAt: number; maxWakeMs: number | null };
const maxMs = (w: WindowSpec) => (w.maxWakeMinutes === undefined ? null : w.maxWakeMinutes * 60_000);

// the window in force at `now`, when it started and when it ends (epoch ms); `s` must be valid
export function activeWindow(s: WindowSpec[], now: number, timeZone: string | null): ActiveWindow {
  // one window all day at full share: nothing to find; it counts as the last 24 hours
  if (s.length === 1 && s[0]!.share === 1) return { share: 1, startsAt: now - DAY_MIN * 60_000, endsAt: now + DAY_MIN * 60_000, maxWakeMs: maxMs(s[0]!) };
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
  const len = (minutes(w.end)! - minutes(w.start)! + DAY_MIN) % DAY_MIN || DAY_MIN;
  return { share: w.share, startsAt: t - len * 60_000, endsAt: t, maxWakeMs: maxMs(w) };
}

function indexAt(s: WindowSpec[], m: number): number {
  const i = s.findIndex((x) => {
    const start = minutes(x.start)!;
    const len = (minutes(x.end)! - start + DAY_MIN) % DAY_MIN || DAY_MIN;
    return (m - start + DAY_MIN) % DAY_MIN < len;
  });
  return i < 0 ? 0 : i;
}

// the longest rest a window allows; 0 still waits a minute, so nothing loops hot
export const restMs = (w: WindowSpec) => Math.max(1, w.maxRestMinutes ?? DEFAULT_MAX_REST_MIN) * 60_000;

// the latest a wake resting now may sleep until: this window's rest, or the next window's start plus its rest
export function restCap(s: WindowSpec[], now: number, timeZone: string | null): number {
  const cur = s[indexAt(s, localMinute(now, timeZone))]!;
  const a = activeWindow(s, now, timeZone);
  const next = s.length === 1 ? cur : s[(s.indexOf(cur) + 1) % s.length]!;
  return Math.min(now + restMs(cur), a.endsAt + restMs(next));
}

// the current window's rest, in whole minutes, as told to the wake
export const restMinutes = (s: WindowSpec[], now: number, timeZone: string | null): number =>
  restMs(s[indexAt(s, localMinute(now, timeZone))]!) / 60_000;
