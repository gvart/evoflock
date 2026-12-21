// Run by Claude Code after each tool call (a PostToolUse hook): when the running wake is near its end,
// says so once, as added context the model reads mid-wake. `node nudge.ts <wake-end file>`
import fs from "node:fs";
import path from "node:path";

export const NUDGE_BEFORE_MS = 5 * 60_000;

// wall-clock time in the zone the engine wrote, as the wake's prompt told it
const clockTime = (t: number, zone: unknown) => {
  if (typeof zone !== "string") return new Date(t).toISOString().slice(11, 16) + " UTC";
  try {
    return new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(t));
  } catch {
    return new Date(t).toISOString().slice(11, 16) + " UTC";
  }
};

// the reminder due at `now`, or null; each end is told once
export function nudge(file: string, now: number): string | null {
  let end: { wakeId?: unknown; endsAt?: unknown; why?: unknown; zone?: unknown };
  try {
    end = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
  if (typeof end.endsAt !== "number" || now < end.endsAt - NUDGE_BEFORE_MS) return null;
  const key = `${end.wakeId}:${end.endsAt}`;
  const told = `${file}.told`;
  try {
    if (fs.readFileSync(told, "utf8") === key) return null;
  } catch {}
  fs.writeFileSync(told, key);
  const min = Math.max(0, Math.round((end.endsAt - now) / 60_000));
  const left = min > 0 ? `About ${min} minute${min === 1 ? "" : "s"} of this wake ${min === 1 ? "is" : "are"} left (it ends at ${clockTime(end.endsAt, end.zone)})` : "This wake's time is up";
  const why = end.why ? " because your energy for now is used up; it refills over time" : "";
  return `${left}${why}. Finish what you are doing, save what matters, and call rest with a note to your next self, or the wake is cut off.`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  // the hook's input is not needed, but is read so the writer never blocks
  process.stdin.resume();
  process.stdin.on("data", () => {});
  process.stdin.on("end", () => {
    const text = process.argv[2] ? nudge(process.argv[2], Date.now()) : null;
    if (text) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: text } }));
  });
}
