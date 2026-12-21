// The day split into windows. Each window's share caps how much of the five-hour allowance
// its own wakes may use while that window lasts. A share of 0 means no wakes in that window.
export type WindowSpec = { start: string; end: string; share: number }; // "HH:MM" local time
export const DEFAULT_SCHEDULE: WindowSpec[] = [{ start: "00:00", end: "00:00", share: 1 }];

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

// the window in force at `now` and when it ends (epoch ms); `s` must be valid
export function activeWindow(s: WindowSpec[], now: number, timeZone: string | null): { share: number; endsAt: number } {
  // one window all day at full share: nothing to find
  if (s.length === 1 && s[0]!.share === 1) return { share: 1, endsAt: now + DAY_MIN * 60_000 };
  const m = localMinute(now, timeZone);
  const w =
    s.find((x) => {
      const start = minutes(x.start)!;
      const len = (minutes(x.end)! - start + DAY_MIN) % DAY_MIN || DAY_MIN;
      return (m - start + DAY_MIN) % DAY_MIN < len;
    }) ?? s[0]!;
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
  return { share: w.share, endsAt: t };
}
