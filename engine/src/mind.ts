import fs from "node:fs";
import path from "node:path";
import type { ModelAdapter } from "./adapter/types.ts";
import { modelEnv } from "./board.ts";
import { localZone } from "./context.ts";
import type { DayLimit } from "./energy.ts";

// What it thinks with, from control/mind.json, read when a wake or sleep starts. Without the file it is
// Claude, with the models and limits of the config.
export type Mind = {
  via: "claude" | "relay"; // relay: a server at MIND_URL, reached with MIND_TOKEN
  name: string; // what it is told, such as "Claude Opus" or "qwen3:8b"
  model: string;
  deep: string | null; // for a wake that asked for a stronger mind; null is the same model
  contextWindow: number | null;
  // usage: the shares of Claude's own numbers, as in the config
  // money: how much is not said here, and nothing written here changes it (see purse.ts)
  limit: { kind: "usage" } | { kind: "time"; minutesPerDay: number } | { kind: "money" };
  format?: (typeof FORMATS)[number]; // how its model is spoken to; absent is chat
  thinks?: true; // it thinks before it answers
};

const FORMATS = ["chat", "responses", "gemini", "messages"] as const;
const DEFAULT_WINDOW = 32_000;
const DAY_MIN = 24 * 60;
const MAX_NAME = 80;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isWhole = (v: unknown, hi: number): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 1 && v <= hi;
// it becomes an argument of a program
const isModel = (v: unknown): v is string => typeof v === "string" && /^[^\s\p{C}-][^\p{C}\u2028\u2029]*$/u.test(v);
const oneLine = (name: string) => [...name.replace(/["“”„]/g, "").replace(/[\p{C}\p{Z}]+/gu, " ").trim()].slice(0, MAX_NAME).join("").trim();

function parseLimit(v: unknown, via: Mind["via"]): Mind["limit"] | null {
  if (!isObj(v)) return null;
  // Claude has its own numbers, which say nothing about the use of another model
  if (v.kind === "usage" && via === "claude") return { kind: "usage" };
  if (v.kind === "money" && via === "relay") return { kind: "money" };
  if (v.kind === "time" && via === "relay" && isWhole(v.minutesPerDay, DAY_MIN)) return { kind: "time", minutesPerDay: v.minutesPerDay };
  return null;
}

// the mind in `text`, or what is wrong with it: it is taken as a whole or not at all
function parseMind(text: string): Mind | string {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return "not JSON";
  }
  if (!isObj(v)) return "not an object";
  const { via, name, model, deep, contextWindow } = v;
  const format = FORMATS.find((f) => f === v.format);
  if (via !== "claude" && via !== "relay") return "via";
  if (typeof name !== "string" || !oneLine(name)) return "name";
  if (!isModel(model)) return "model";
  if (deep !== null && !isModel(deep)) return "deep";
  if (contextWindow !== null && !isWhole(contextWindow, Number.MAX_SAFE_INTEGER)) return "contextWindow";
  const limit = parseLimit(v.limit, via);
  if (!limit) return "limit";
  if ("format" in v && !format) return "format";
  return { via, name, model, deep, contextWindow, limit, ...(format ? { format } : {}), ...(v.thinks === true ? { thinks: true as const } : {}) };
}

export function checkMind(dataDir: string): { mind: Mind | null; problem: string | null } {
  let text: string;
  try {
    text = fs.readFileSync(path.join(dataDir, "control", "mind.json"), "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code ?? "unknown";
    return { mind: null, problem: code === "ENOENT" ? null : `cannot be read: ${code}` };
  }
  const m = parseMind(text);
  return typeof m === "string" ? { mind: null, problem: m } : { mind: m, problem: null };
}

/** null when missing or not valid: only `problem` tells which, and only a missing one means Claude */
export const readMind = (dataDir: string): Mind | null => checkMind(dataDir).mind;

/** the mind kept in the brain's state: the one the running or last wake has */
export function keptMind(raw: string | null): Mind | null {
  const m = raw ? parseMind(raw) : null;
  return typeof m === "string" ? null : m;
}

/** the same for two minds that differ only in their limit or window: what one ran into holds for the other */
export const mindId = (m: Mind | null): string => (m ? JSON.stringify([m.via, m.name, m.model, m.deep]) : "");

// The name was written by someone else: it is told as data, on one line. One that could be read as more
// than a name, or has more than three words, is quoted.
function told(name: string): string {
  const n = oneLine(name);
  return /^([\p{L}\p{N}\p{M}._:/@+()-]*[\p{L}\p{N}\p{M}+)]( |$)){1,3}$/u.test(n) ? n : `"${n}"`;
}

/** `before`: the name it was last told; null for a creature that never had another mind, "" when what it had is not known */
export function mindLine(mind: Mind, before: string | null): string {
  if (before === null) return `You think with ${told(mind.name)}.`;
  return `You now think with ${told(mind.name)}.${before ? ` Before, it was ${told(before)}.` : ""}`;
}

const formatters = new Map<string, Intl.DateTimeFormat>();
let lastDay: { zone: string; start: number; end: number } | null = null;
/** The local day `now` is in, by the wall clock of `zone`: 23 or 25 hours long when the clocks change. */
export function localDay(now: number, zone: string): { start: number; end: number } {
  if (lastDay?.zone !== zone || now < lastDay.start || now >= lastDay.end) {
    let f = formatters.get(zone);
    if (!f) formatters.set(zone, (f = new Intl.DateTimeFormat("en-GB", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" })));
    const minute = Math.floor(now / 60_000);
    const date = (m: number) => f.format(m * 60_000);
    // the first minute in (from, to] that has the date `to` has; `from` has an earlier one
    const first = (from: number, to: number, is: (m: number) => boolean) => {
      while (to - from > 1) {
        const mid = Math.floor((from + to) / 2);
        if (is(mid)) to = mid;
        else from = mid;
      }
      return to * 60_000;
    };
    const today = date(minute);
    const most = 26 * 60;
    lastDay = { zone, start: first(minute - most, minute, (m) => date(m) === today), end: first(minute, minute + most, (m) => date(m) !== today) };
  }
  return { start: lastDay.start, end: lastDay.end };
}

/** Today's minutes under a time limit: all wakes and sleeps since local midnight, whatever they thought with. */
export function dayLimit(mind: Mind | null, brain: { runMsSince(t: number, all: boolean): number }, now: number, timeZone: string | null): DayLimit | undefined {
  if (mind?.limit.kind !== "time") return undefined;
  const { start, end } = localDay(now, localZone(timeZone));
  return { usedMs: brain.runMsSince(start, true), allowedMs: mind.limit.minutesPerDay * 60_000, resetsAt: end };
}

/** When a wake starting now has used up its minutes. Past midnight it also has the next day's. */
export function dayEnd(d: DayLimit, now: number): number {
  const end = now + Math.max(0, d.allowedMs - d.usedMs);
  return end < d.resetsAt ? end : d.resetsAt + d.allowedMs;
}

export const contextWindow = (m: Mind): number => m.contextWindow ?? DEFAULT_WINDOW;

/** The environment for a model that is not Claude: nothing of Claude's login. */
export const relayEnv = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(modelEnv(env)).filter(([k]) => !/^(ANTHROPIC|CLAUDE)_/.test(k)));

type Reach = (mind: Mind, url: string, token: string) => ModelAdapter;
/** Runs each request with the mind it was given. `gateway`: for a model that is spoken to as Claude is. */
export function mindAdapter(claude: ModelAdapter, relay: Reach, gateway: Reach, env: NodeJS.ProcessEnv): ModelAdapter {
  return {
    async *run(req, signal) {
      if (req.mind?.via !== "relay") return yield* claude.run(req, signal);
      if (!env.MIND_URL || !env.MIND_TOKEN) {
        yield { type: "end", reason: "error", costUsd: 0, detail: "the address of its model, or the token for it, is not set" };
        return;
      }
      yield* (req.mind.format === "messages" ? gateway : relay)(req.mind, env.MIND_URL, env.MIND_TOKEN).run(req, signal);
    },
  };
}
