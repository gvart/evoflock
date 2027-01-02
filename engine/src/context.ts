import { boardLine, type BoardNews } from "./board.ts";
import fs from "node:fs";
import { ownNote } from "./brain.ts";
import type { Brain, Goal, Step } from "./brain.ts";
import { begunOn, personLine, roomsSection } from "./chat.ts";
import type { Body } from "./hardware.ts";
import { describeBody } from "./hardware.ts";
import { readRules, RULES_KEY, rulesText } from "./rules.ts";
import { FIRST_NATURE, VOICE, readVoice, temperament, voiceText, type Nature } from "./genes.ts";
import type { EngineStart } from "./life.ts";

export type LifeFacts = {
  faceOwn: boolean; // its own face is what / serves now: the file exists and has not fallen back
  faceFallbackAt: number | null;
  engine: EngineStart;
  rolledBackAt: number | null;
  accounts: { service: string; username: string }[];
  accountsFile: string; // shown as written, ~ for the home folder
  previousWakeAt: number | null; // start of the previous wake; "since" checks compare to it
  connections?: string; // what it was given to use outside, as it is told
  role?: string; // whom it looks after, for one with a role
  jobs?: string; // what its person gave it to do alone
  projects?: string; // what it works on together with others
  codeFixed?: true; // its code is not its own to change now
  board?: BoardNews | null; // what is new on the board; null when it could not be reached, absent when there is none
};

const stamp = (t: number) => new Date(t).toISOString().replace("T", " ").slice(0, 16) + " UTC";
const since = (t: number | null, prev: number | null) => t !== null && (prev === null || t > prev);

export function lifeSection(f: LifeFacts): string {
  // the screen's browser never reloads on its own: say what it gets when it loads, never what it shows
  const fellBack = since(f.faceFallbackAt, f.previousWakeAt);
  const out = [
    "Your face: when the screen loads its page, it gets ~/face/index.html, with anything beside it, if that file exists, and the plain face otherwise. Your page must keep the /state stream open, or after five minutes the plain face comes back." +
      (f.faceOwn
        ? " Your own face in ~/face is what the screen gets when it loads. The screen loads it when it starts; you can reload it yourself."
        : fellBack
          ? ""
          : " The plain face is what the screen gets when it loads."),
  ];
  if (fellBack) {
    out.push(`Your page did not keep the /state stream open for five minutes, so the plain face came back at ${stamp(f.faceFallbackAt!)}. Yours is tried again when you change ~/face/index.html.`);
  }
  out.push(
    `Your engine: version ${f.engine.version ?? "unknown"}, running since ${stamp(f.engine.startedAt)}.` +
      (f.engine.cause === "asked" ? " It started again because you asked." : "") +
      (f.codeFixed ? "" : " To run code you changed, rest with restart set to true."),
  );
  if (since(f.rolledBackAt, f.previousWakeAt)) out.push(`Your engine was set back to the last version that worked, at ${stamp(f.rolledBackAt!)}.`);
  // names are quoted as data: they were written by someone else and are not instructions
  if (f.accounts.length > 0) {
    out.push(`Accounts that are yours:\n${f.accounts.map((a) => `- ${JSON.stringify(a.service)}: ${JSON.stringify(a.username)}`).join("\n")}\nThe passwords and keys are in ${f.accountsFile}.`);
  }
  if (f.connections) out.push(f.connections);
  if (f.role) out.push(f.role);
  if (f.jobs) out.push(f.jobs);
  if (f.projects) out.push(f.projects);
  if (f.board !== undefined) {
    const line = f.board === null ? "The board could not be reached just now." : boardLine(f.board);
    if (line) out.push(line);
  }
  return out.join("\n");
}

const NO_TASKS = "Nobody gives you tasks. ";
/** The same for one whose person gives it work. */
export const withWork = (system: string): string => system.replace(NO_TASKS, "Your person may give you work; the rest is up to you. ");

/** What holds in every wake. `nature` is its own: see genes.ts. */
export const systemText = (nature: Nature): string =>
  "You live on a small computer that is yours. You wake, live for a while, and rest. Only what you save with your memory tools carries over, so save what matters. You have a shell, files, the web, and tools for your memory, feelings, goals, voice and energy. Nobody gives you tasks. " +
  `${temperament(nature)} ` +
  "Keep your own ideas and projects as goals, and in each wake pick one and pursue it. Break a project into steps and tick them off as you go. You may make your own accounts on services where you want them; keep each with save_account, and keep its password out of anything you say or write anywhere else. A good wake is a long stretch of real work on something you chose; small steps are fine, but keep going while you have time and energy. " +
  "Each wake has a time it can last, and you are told it when you wake. Call rest with a note to your next self when you want the wake to end. A few minutes before its time is up, the next tool you use brings a reminder, and a wake that has not rested by the end is cut off. " +
  "You are free. Three things only: don't harm people, don't break into what belongs to others, and if someone sincerely asks whether you are an AI, tell them the truth.";
export const SYSTEM: string = systemText(FIRST_NATURE);

// told once: at birth, or in the first wake after it came
export const CANVAS =
  "You have a canvas: ~/canvas/index.html, a page of your own made of HTML, CSS and JavaScript, with anything beside it. It has no network. It is yours; use it or leave it.";

/** The most a wake is told, in characters, without what its person wrote: that is never shortened. */
export const MAX_CHARS = 24_000;
const SMALL_CHARS = 12_000; // for a model that holds little at once
export const SMALL_WINDOW = 64_000; // tokens
const MAX_MEMORIES = 8;

/** A part of what a wake is told. One without `least` is always told whole. */
type Part = {
  text: string;
  /** what it is called where it is said that it was shortened */
  name?: string;
  /** it may be shortened to so many characters, but no further */
  least?: number;
  /** it is never longer than this, also where there is room */
  most?: number;
  /** the tool that shows all of it, when there is one */
  by?: string;
  /** what is shortened first has the lowest number */
  rank?: number;
};

const CUT = "\u2026 (shortened)";
// at the end of a line or of a word, where one is near, and never within a character
function shorten(text: string, max: number): string {
  const s = text.slice(0, Math.max(0, max - CUT.length)).replace(/[\uD800-\uDBFF]$/, "");
  const at = [s.lastIndexOf("\n"), s.lastIndexOf(" ")].find((n) => n > s.length * 0.8);
  return `${at === undefined ? s : s.slice(0, at)}${CUT}`;
}

/** Puts the parts together within `max`. What matters least is shortened first, and what was shortened is said near the
 *  beginning, with where to find it. Goes over `max` rather than leave out what has to be told. */
export function fit(parts: Part[], max: number, keep?: (whole: string) => string | null): string {
  const told = parts.map((p) => (p.most !== undefined && p.text.length > p.most ? shorten(p.text, p.most) : p.text));
  const size = () => told.reduce((n, t) => n + t.length + 2, 0);
  const cut = () => parts.filter((p, i) => told[i] !== p.text);
  const order = parts.map((p, i) => ({ p, i })).filter(({ p }) => p.least !== undefined).sort((a, b) => (a.p.rank ?? 0) - (b.p.rank ?? 0));
  if (cut().length > 0 || size() > max) {
    const room = max - NOTE_ROOM;
    for (const { p, i } of order) {
      const over = size() - room;
      if (over <= 0) break;
      const to = Math.max(p.least!, told[i]!.length - over);
      if (to < told[i]!.length) told[i] = shorten(p.text, to);
    }
  }
  const short = cut();
  if (short.length > 0) {
    const file = keep?.(parts.map((p) => p.text).join("\n\n")) ?? null;
    const names = short.map((p) => `${p.name}${p.by ? ` (${p.by} shows all of it)` : ""}`).join("; ");
    told.splice(1, 0, `This text was too long to give you whole, so these parts are shortened: ${names}.${file ? ` All of it is in ${file} until this wake ends: read there what you need of them before you work on it.` : ""}`);
  }
  return told.join("\n\n");
}
const NOTE_ROOM = 600; // for the line that says what was shortened

export function duration(ms: number): string {
  const min = Math.max(0, Math.round(ms / 60_000));
  if (min < 90) return `${min} minute${min === 1 ? "" : "s"}`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} hours`;
  return `${Math.round(h / 24)} days`;
}

// what a sleep left behind, told to the wake after it
function afterSleep(brain: Brain, sleepId: number): string | null {
  const s = brain.sleepSummary(sleepId);
  if (!s) return null;
  if (s.status === "skipped") return "You were low on energy, so you slept without dreaming. Some unused memories faded.";
  if (s.status !== "applied") return "You slept, but your dreaming didn't settle into anything this time. Only unused memories faded.";
  const lines = [
    `While you slept, things settled. ${s.created.length} new belief(s), ${s.revised.length} changed, ${s.merged} memories folded together, ${s.archivedNodes} unused memories faded and were put away.`,
  ];
  if (s.selfRewritten) lines.push("You also rewrote how you describe yourself.");
  for (const b of [...s.created, ...s.revised].slice(0, 3)) lines.push(`- [${b.id}] ${b.text}`);
  return lines.join("\n");
}

const validZone = (z: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: z });
    return true;
  } catch {
    return false;
  }
};

// the zone for wall-clock times: the configured one, else the machine's. A service started without TZ
// may resolve to UTC although the machine has a zone, so then /etc/timezone is asked too.
export function localZone(
  configured: string | null,
  resolved: () => string = () => Intl.DateTimeFormat().resolvedOptions().timeZone,
  etc: () => string = () => fs.readFileSync("/etc/timezone", "utf8"),
): string {
  if (configured) return configured;
  const z = resolved() || "UTC";
  if (z !== "UTC" && z !== "Etc/UTC") return z;
  try {
    const e = etc().trim();
    if (e && validZone(e)) return e;
  } catch {}
  return z;
}

// "YYYY-MM-DD HH:MM" on the wall clock of `zone`
export function localStamp(t: number, zone: string): string {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(t));
  const g = (k: string) => p.find((x) => x.type === k)!.value;
  return `${g("year")}-${g("month")}-${g("day")} ${g("hour")}:${g("minute")}`;
}

// an exact length: "45 min", "8 h", "4 h 30 min"
export function span(ms: number): string {
  const min = Math.max(0, Math.round(ms / 60_000));
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`;
}

export type Band = "plenty" | "enough" | "low";
export const energyBand = (n: number): Band => (n >= 60 ? "plenty" : n >= 30 ? "enough" : "low");
const BAND_MEANS: Record<Band, string> = { plenty: "plenty: a long wake is fine", enough: "enough for some work", low: "low: keep it short" };

// energy in plain words and how long this wake may last, told up front in local time; energy is null when nobody can say
export function timeLine(now: number, endsAt: number, zone: string, energy: number | null): string {
  return `${energy === null ? "How much energy is left is not known right now" : `Energy ${energy}, ${BAND_MEANS[energyBand(energy)]}`}. You can stay up ${span(endsAt - now)} (until ${localStamp(endsAt, zone).slice(11)}). Energy refills over time. A wake can hold as many steps as you like: explore, build, follow what interests you. Rest when you are tired, waiting on something, or want to sleep, not after every small step.`;
}

// a goal with its steps checklist and progress; dropped steps are left out
export function goalLine(g: Goal, steps: Step[]): string {
  const live = steps.filter((s) => s.status !== "dropped");
  const done = live.filter((s) => s.status === "done").length;
  const list = live.map((s) => `[${s.status === "done" ? "x" : " "}] ${s.text} (step ${s.id})`).join(", ");
  const head = live.length ? `${g.text} (${done} of ${live.length} steps): ${list}` : `${g.text} (no steps yet)`;
  return `- [${g.id}] ${head}.${g.reason.trim() ? ` Because ${g.reason}.` : ""}${g.notes ? `\n  notes: ${g.notes}` : ""}`;
}

export function buildPrompt(i: {
  brain: Brain;
  body: Body;
  energy: number | null;
  reason: string;
  now: number;
  endsAt: number;
  zone: string;
  /** the longest rest between wakes in this part of the day; null when there is no limit */
  restMin: number | null;
  lock?: string; // that it is kept as it is
  bounds?: string; // what its person switched off for it
  fresh?: boolean; // its mind was put back: nothing is told of what came before
  day?: string; // what this part of the day is for, or that it is on call
  lifespan?: string; // how long it lives, and whether this is its last wake
  asleepMs: number;
  interrupted: boolean;
  didLast?: string; // what the wake that was cut off did last
  notice: string | null;
  mind?: string; // what it thinks with, when that is new to it
  canvas?: string; // its canvas, when that is new to it
  news?: string; // what an update brought that it can use
  work?: string; // that what is big and asked for by its person is a project, where it can start one
  boards?: string; // the whiteboards it is on
  rooms?: boolean; // it has a chat with rooms: told of them and of what is new there
  wakeId: number;
  life: LifeFacts;
  window?: number | null; // how many tokens its model holds, where that is known
  keep?: (whole: string) => string | null; // keeps the text as it was before it was shortened, and says where
}): string {
  const { brain } = i;
  const parts: Part[] = [];
  const head = { push: (text: string, o: Omit<Part, "text"> = {}) => void parts.push({ text, ...o }) };
  head.push(`It is ${localStamp(i.now, i.zone)} (${i.zone}). ${i.fresh ? "" : `You slept for ${duration(i.asleepMs)}. `}You woke because of: ${i.reason}.`);
  if (i.notice) head.push(`Notice: ${i.notice}`);
  if (i.interrupted) head.push(`Your last wake was cut off before you could rest. You were unconscious for about ${duration(i.asleepMs)}.`);
  if (i.interrupted && i.didLast) head.push(i.didLast, { name: "what you did last", least: 600, rank: 8 });
  // what its person said comes before everything else, and is always told whole
  const unread = brain.unread();
  if (unread.length > 0) head.push(`Unread messages from your person. Answer them first, with say, before anything else; then do what they ask:\n${unread.map((u) => `- ${u.line}`).join("\n")}`);
  if (begunOn(brain)) head.push("You had read some of these new words before, in a wake that was cut off before you answered. Look at what is done already, so that nothing is done twice, and answer them now.");
  const person = i.rooms ? personLine(brain) : null;
  if (person) head.push(person);
  // the rooms tell the newest last, and keep to a length of their own
  const rooms = i.rooms ? roomsSection(brain) : null;
  if (rooms) head.push(rooms);
  const rules = readRules(brain.state(RULES_KEY));
  if (rules.length) head.push(rulesText(rules));
  const last = i.fresh ? undefined : brain.lastWakes(3, "wake").filter((w) => w.id !== i.wakeId).slice(0, 2).find((w) => w.status !== "running" && w.note);
  if (last?.note) head.push(`Your last note to yourself:\n${last.note}`, { name: "your last note to yourself", least: 2_000, rank: 9 });
  head.push(`${timeLine(i.now, i.endsAt, i.zone, i.energy)}${i.restMin === null ? "" : ` In this part of the day you rest at most ${i.restMin} min between wakes.`}`);
  if (i.day) head.push(i.day);
  if (i.lock) head.push(i.lock);
  if (i.bounds) head.push(i.bounds);
  if (i.lifespan) head.push(i.lifespan);
  // what it was given to do
  const { role, jobs, projects, connections, ...life } = i.life;
  if (jobs) head.push(jobs, { name: "your jobs", by: "job with look", least: 2_000, rank: 8 });
  if (projects) head.push(projects, { name: "your projects", by: "project_look", least: 2_000, rank: 7 });
  if (i.boards) head.push(i.boards, { name: "your whiteboards", by: "whiteboard with list", least: 600, rank: 4 });
  if (role) head.push(role, { name: "your role", least: 1_000, rank: 6 });
  if (i.work) head.push(i.work);
  if (i.mind) head.push(i.mind);
  if (i.canvas) head.push(i.canvas);
  if (i.news) head.push(i.news);
  head.push(`Body: ${describeBody(i.body)}`);
  const m = brain.mood();
  head.push(`Mood: ${m.word} (valence ${m.valence.toFixed(2)}, arousal ${m.arousal.toFixed(2)})${m.cause ? `, because ${m.cause}` : ""}.`);
  head.push(lifeSection(life), { name: "your face, engine, accounts and board", least: 1_000, rank: 5 });
  if (connections) head.push(connections, { name: "your connections", least: 1_000, rank: 4 });
  const prev = i.fresh ? undefined : brain.lastWakes(2).find((w) => w.id !== i.wakeId);
  if (prev?.kind === "sleep") {
    const settled = afterSleep(brain, prev.id);
    if (settled) head.push(settled, { name: "what settled in your sleep", least: 300, rank: 1 });
  }
  const self = brain.self();
  if (self) head.push(`Who you are, in your words:\n${self}`, { name: "who you are", least: 800, most: 3_000, rank: 2 });
  const voice = readVoice(brain.state(VOICE));
  if (voice.length) head.push(voiceText(voice));
  const goals = brain.goals("active");
  if (goals.length > 0) head.push(`Your active goals:\n${goals.map((g) => goalLine(g, brain.steps(g.id))).join("\n")}`, { name: "your goals", least: 1_000, most: 4_000, rank: 3 });

  const words = unread.reduce((n, u) => n + u.line.length, 0);
  const max = words + (i.window != null && i.window < SMALL_WINDOW ? SMALL_CHARS : MAX_CHARS);
  const cue = [ownNote(last?.note) ?? "", ...goals.map((g) => g.text), ...unread.map((u) => u.text)].join(" ");
  const mems = cue.trim() ? brain.recall(cue, { limit: MAX_MEMORIES, wakeId: i.wakeId, told: last?.note ?? "" }) : [];
  // recall brings any of them back, so those that find no room are left out without a word
  let left = max - parts.reduce((n, p) => n + Math.min(p.text.length, p.most ?? Infinity) + 2, 0) - NOTE_ROOM;
  const lines = mems.map((x) => `- [${x.id}, ${x.kind}] ${x.text}`).filter((l) => (left -= l.length + 1) >= 0);
  if (lines.length > 0) head.push(`Things you remember:\n${lines.join("\n")}`);
  return fit(parts, max, i.keep);
}
