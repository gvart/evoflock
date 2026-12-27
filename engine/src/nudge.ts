// Run by Claude Code after each tool call (a PostToolUse hook): when the running wake is near its end,
// says so once, as added context the model reads mid-wake. `node nudge.ts <wake-end file>`
import fs from "node:fs";
import path from "node:path";

export const NUDGE_BEFORE_MS = 5 * 60_000;
export const WAKE_INBOX_FILE = "wake-inbox.json"; // next to the wake-end file: messages waiting for the running wake

export const ANSWER_NOW = "Your person waits for an answer: give it now with say, a line or two is enough, before you go on. If it takes longer, say so and when. Then do what they ask, or go on with what you were doing.";

// the messages waiting for the running wake, handed over once: the file moves to `.given`, and the
// engine marks them read. Nothing new is handed over until the last hand-over is booked.
export function deliver(file: string): string | null {
  const given = `${file}.given`;
  if (fs.existsSync(given)) return null;
  try {
    fs.renameSync(file, given);
  } catch {
    return null;
  }
  try {
    const ms = JSON.parse(fs.readFileSync(given, "utf8")) as { text: string; room?: boolean; person?: boolean }[];
    // what comes from a room says itself who said it
    const said = ms.map((m) => (m.room ? m.text : `A message from the person who made you: ${m.text}`)).join("\n\n");
    return said ? `${said}${ms.some((m) => !m.room || m.person) ? `\n\n${ANSWER_NOW}` : ""}` : null;
  } catch {
    return null;
  }
}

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
  // with a limit in money there can be a good part of it left, and still not enough to go on
  const why = end.why === "money" ? " because what is left for now is only enough to finish well; it refills over time" : end.why === "asked" ? " because you were asked to rest now" : end.why ? " because your energy for now is used up; it refills over time" : "";
  return `${left}${why}. Finish what you are doing, save what matters, and call rest with a note to your next self, or the wake is cut off.`;
}

/** Before it starts a subagent (a PreToolUse hook, `node nudge.ts --apart`): it runs beside it, or its person would wait as long
 *  as the subagent takes. The answer for the hook, or null to leave the call as it is. */
export function apart(input: string): object | null {
  if (byHelper(input)) return null;
  try {
    const { tool_input } = JSON.parse(input);
    if (!tool_input || typeof tool_input !== "object" || tool_input.run_in_background === true) return null;
    return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow", updatedInput: { ...tool_input, run_in_background: true } } };
  } catch {
    return null;
  }
}

/** Whether the hook was run for a tool of a subagent. */
export function byHelper(input: string): boolean {
  try {
    return typeof JSON.parse(input).agent_id === "string";
  } catch {
    return false;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  let input = "";
  process.stdin.setEncoding("utf8").on("data", (d) => (input += d));
  process.stdin.on("end", () => {
    if (process.argv[2] === "--apart") {
      const out = apart(input);
      if (out) process.stdout.write(JSON.stringify(out));
      return;
    }
    const file = process.argv[2];
    // a helper it started calls tools too, and would keep to itself what is meant for the one who started it
    const said = file && !byHelper(input) ? [deliver(path.join(path.dirname(file), WAKE_INBOX_FILE)), nudge(file, Date.now())].filter(Boolean) : [];
    const text = said.length ? said.join("\n\n") : null;
    if (text) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: text } }));
  });
}
