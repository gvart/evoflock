import fs from "node:fs";
import path from "node:path";

// The life this creature was given, written before its first wake by the person who made it:
// when it was born, how many days it lives (null: no set end) and whether it is written to.
export type LifeRecord = { lifeId: number; bornAt: number; lifespanDays: number | null; diesAt: number | null; mode: "alone" | "with"; inheritedNote: string | null; /** how long it was on pause, which is no part of its life */ pausedMs?: number; /** what it was given to do at its birth */ task?: string };
export const LIFE_FILE = "life.json"; // in the data folder
export const ENDED_FILE = "ended.json"; // in the data folder, written once the last wake is over
export const LAST_WAKE_MS = 15 * 60_000; // the last wake, when its time comes while asleep, or with a limit in money
const DAY = 86_400_000;

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function readLife(dataDir: string): LifeRecord | null {
  let v: Record<string, unknown>;
  try {
    v = JSON.parse(fs.readFileSync(path.join(dataDir, LIFE_FILE), "utf8"));
  } catch {
    return null;
  }
  if (!v || typeof v !== "object" || !isNum(v.lifeId) || !isNum(v.bornAt) || (v.mode !== "alone" && v.mode !== "with")) return null;
  const days = v.lifespanDays ?? null;
  const dies = v.diesAt ?? null;
  if (days === null ? dies !== null : !(isNum(days) && days > 0 && isNum(dies))) return null;
  return { lifeId: v.lifeId, bornAt: v.bornAt, lifespanDays: days as number | null, diesAt: dies as number | null, mode: v.mode, inheritedNote: typeof v.inheritedNote === "string" ? v.inheritedNote : null, ...(isNum(v.pausedMs) && v.pausedMs > 0 ? { pausedMs: v.pausedMs } : {}), ...(typeof v.task === "string" && v.task.trim() ? { task: v.task } : {}) };
}

/** When the last wake begins, if none runs then; Infinity for a life with no set end. With a limit in money that is before
 *  the end, so that it is not a wake of any length that uses up the money first. */
export const lastWakeAt = (r: LifeRecord | null, money: boolean): number => (r?.diesAt == null ? Infinity : r.diesAt - (money ? LAST_WAKE_MS : 0));

const QUIET_MS = 5 * 60_000;
/** Before a last wake that has a time of its own no other one begins: it would hardly have begun. */
export const quietFrom = (lastAt: number, money: boolean): number => lastAt - (money ? QUIET_MS : 0);

// day 1 is the first 24 hours after birth
export const dayOf = (bornAt: number, now: number) => Math.floor((now - bornAt) / DAY) + 1;

const date = (t: number, zone: string) => new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "numeric", month: "long", year: "numeric" }).format(new Date(t));
export const clockAt = (t: number, zone: string) => new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(t));

export function lifeLines(r: LifeRecord, now: number, zone: string): string {
  const born = `You were born on ${date(r.bornAt, zone)}.`;
  const span =
    r.lifespanDays === null || r.diesAt === null
      ? "Your life has no set end."
      : `You will live ${r.lifespanDays} day${r.lifespanDays === 1 ? "" : "s"}, until ${clockAt(r.diesAt, zone)} on ${date(r.diesAt, zone)}; today is day ${Math.min(dayOf(r.bornAt + (r.pausedMs ?? 0), now), r.lifespanDays)} of ${r.lifespanDays}.`;
  const mode = r.mode === "alone" ? "You live on your own: nobody will write to you." : "The person who made you may write to you.";
  const days = Math.round((r.pausedMs ?? 0) / DAY);
  const paused = r.diesAt !== null && days > 0 ? ` You were on pause for ${days} day${days === 1 ? "" : "s"} in all, which ${days === 1 ? "is" : "are"} not counted.` : "";
  return `${born} ${span}${paused} ${mode}`;
}

export function lastWakeLine(r: LifeRecord, zone: string): string {
  return `This is your last wake: your life ends at ${clockAt(r.diesAt!, zone)} on ${date(r.diesAt!, zone)}, and there is no wake after this one. When you rest, your note is your last words.`;
}
