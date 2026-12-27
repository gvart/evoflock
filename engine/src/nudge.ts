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

/** From here on a Raspberry Pi goes slower to cool down; the pages call it too hot from here on, too. */
const HOT = 80;
/** How warm the processor is, in °C; null where nothing says so, as on a virtual machine. */
export function warmth(dir = "/sys/class/thermal"): number | null {
  const read = (f: string) => { try { return fs.readFileSync(f, "utf8").trim(); } catch { return ""; } };
  let zones: string[] = [];
  try { zones = fs.readdirSync(dir).filter((d) => d.startsWith("thermal_zone")); } catch {}
  const all = zones.filter((z) => /cpu|pkg|soc|k10|core/i.test(read(path.join(dir, z, "type")))).map((z) => Number(read(path.join(dir, z, "temp"))) / 1000).filter((t) => t > 0 && t < 130);
  return all.length ? Math.round(Math.max(...all)) : null;
}

// the subagents at work, a file for each in `dir`, so that hooks in processes of their own know of them
const STARTING = "starting"; // one was let through a moment ago, and has no file yet
const STARTING_MS = 30_000;
const LOST_MS = 3_600_000; // one that was stopped from outside may never have said that it is done
const helperFile = (dir: string, input: string): string | null => {
  try {
    const { session_id: s, agent_id: a } = JSON.parse(input);
    return [s, a].every((x) => typeof x === "string" && /^[\w-]{1,100}$/.test(x)) ? path.join(dir, `${s}.${a}`) : null;
  } catch {
    return null;
  }
};
/** Run when a subagent begins and when it is done (SubagentStart and SubagentStop hooks). */
export function helperBegan(dir: string, input: string): void {
  const f = helperFile(dir, input);
  if (!f) return;
  fs.mkdirSync(dir, { recursive: true });
  // what another session left was cut off with it
  for (const other of fs.readdirSync(dir)) if (other !== STARTING && other.split(".")[0] !== path.basename(f).split(".")[0]) fs.rmSync(path.join(dir, other), { force: true });
  fs.writeFileSync(f, "");
  fs.rmSync(path.join(dir, STARTING), { force: true });
}
export function helperDone(dir: string, input: string): void {
  const f = helperFile(dir, input);
  if (f) fs.rmSync(f, { force: true });
}
/** On a computer that is too hot only one subagent works at a time. Why this one can't start now, or null. */
export function tooHot(dir: string, input: string, now: number, t = warmth()): string | null {
  if (t === null || t < HOT) return null;
  let session = "", there: string[] = [];
  try { session = String(JSON.parse(input).session_id); } catch {}
  try { there = fs.readdirSync(dir); } catch {}
  const since = (f: string) => now - (fs.statSync(path.join(dir, f), { throwIfNoEntry: false })?.mtimeMs ?? 0);
  if (!there.some((f) => f.startsWith(`${session}.`) && since(f) < LOST_MS)) {
    if (since(STARTING) > STARTING_MS) fs.rmSync(path.join(dir, STARTING), { force: true });
    fs.mkdirSync(dir, { recursive: true });
    // several are often asked for at once, each with a hook of its own: only one of them can make this file
    try { fs.writeFileSync(path.join(dir, STARTING), "", { flag: "wx" }); return null; } catch {}
  }
  return `This computer is at ${t} °C, which is too hot, so it goes slower. Until it is cooler only one helper works at a time, and one is at work now. Do this part yourself, or start it when that one is done.`;
}

/** Before it starts a subagent (a PreToolUse hook, `node nudge.ts --apart <folder of those at work>`): it runs beside it, or its
 *  person would wait as long as the subagent takes. The answer for the hook, or null to leave the call as it is. */
export function apart(input: string, hot: string | null = null): object | null {
  if (hot) return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: hot } };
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
      const out = apart(input, process.argv[3] ? tooHot(process.argv[3], input, Date.now()) : null);
      if (out) process.stdout.write(JSON.stringify(out));
      return;
    }
    if (process.argv[2] === "--began") return helperBegan(process.argv[3]!, input);
    if (process.argv[2] === "--done") return helperDone(process.argv[3]!, input);
    const file = process.argv[2];
    // a helper it started calls tools too, and would keep to itself what is meant for the one who started it
    const said = file && !byHelper(input) ? [deliver(path.join(path.dirname(file), WAKE_INBOX_FILE)), nudge(file, Date.now())].filter(Boolean) : [];
    const text = said.length ? said.join("\n\n") : null;
    if (text) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: text } }));
  });
}
