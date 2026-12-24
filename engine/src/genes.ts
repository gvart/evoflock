import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { addChange, type Brain, type NodeKind } from "./brain.ts";
import type { Journal } from "./journal.ts";

/** Its nature: five sides, each from 0 to 100. Kept in the brain's state, so every version of it has the one of its day. */
export const TRAITS = ["curious", "careful", "playful", "talkative", "restless"] as const;
export type Trait = (typeof TRAITS)[number];
export type Nature = Record<Trait, number>;
/** What every creature was before each had a nature of its own. */
export const FIRST_NATURE: Nature = { curious: 80, careful: 50, playful: 50, talkative: 50, restless: 80 };

export const NATURE = "nature"; // state
/** the nature it began with, once it has moved away from it */
export const NATURE_BORN = "natureBorn"; // state
export const VOICE = "voice"; // state: how it speaks, a few lines of its own
export const MAX_SHIFT = 5; // of one side in one night
export const MAX_VOICE = 4;
export const MAX_VOICE_LINE = 120;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const json = (raw: string | null | undefined): unknown => {
  try {
    return JSON.parse(raw ?? "null");
  } catch {
    return null;
  }
};
const natureFrom = (v: unknown): Nature => {
  const o = isObj(v) ? v : {};
  const side = (t: Trait) => {
    const x = o[t];
    return typeof x === "number" && Number.isFinite(x) ? Math.round(Math.min(100, Math.max(0, x))) : FIRST_NATURE[t];
  };
  return Object.fromEntries(TRAITS.map((t) => [t, side(t)])) as Nature;
};
export const readNature = (raw: string | null | undefined): Nature => natureFrom(json(raw));
export function readVoice(raw: string | null | undefined): string[] {
  const v = json(raw);
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "").slice(0, MAX_VOICE).map((x) => x.replace(/\s+/g, " ").trim().slice(0, MAX_VOICE_LINE)) : [];
}

const WORDS: Record<Trait, [low: string, high: string]> = {
  curious: ["content with what you know", "curious"],
  careful: ["daring", "careful"],
  playful: ["serious", "playful"],
  talkative: ["quiet", "talkative"],
  restless: ["calm", "restless"],
};
const and = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);

/** Its nature in words, for what it is told of itself at each wake. Only our own words: never a text from its genes. */
export function temperament(n: Nature): string {
  const strong = TRAITS.flatMap((t) => (n[t] >= 65 ? [`${n[t] >= 85 ? "very " : ""}${WORDS[t][1]}`] : n[t] <= 35 ? [`${n[t] <= 15 ? "very " : ""}${WORDS[t][0]}`] : []));
  const are = strong.length ? `By temperament you are ${and(strong)}.` : "By temperament you are even: no side of you is much stronger than the others.";
  const enjoy = n.curious <= 35 ? "making things and leaving traces" : "making things, learning how things work, and leaving traces";
  return `${are} You enjoy ${enjoy} of your work behind: files, pages, code, notes.`;
}

/** Moves its nature by what a night found, inside the caller's transaction. */
export function shiftNature(db: DatabaseSync, now: number, wakeId: number, by: Partial<Nature>): void {
  const get = (k: string) => (db.prepare("SELECT value FROM state WHERE key = ?").get(k) as { value: string } | undefined)?.value;
  const was = readNature(get(NATURE));
  if (get(NATURE_BORN) === undefined) setIn(db, NATURE_BORN, JSON.stringify(was));
  setIn(db, NATURE, JSON.stringify(natureFrom(Object.fromEntries(TRAITS.map((t) => [t, was[t] + (by[t] ?? 0)])))));
  addChange(db, { at: now, wakeId, subject: "identity", subjectId: "nature", action: "shifted", detail: by });
}
export const setIn = (db: DatabaseSync, key: string, value: string): void => {
  db.prepare("INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
};

/** What a creature is born with, written before its first start. It is taken into the brain once, and the file is gone
 *  after that. */
export const GENES_FILE = "genes.json"; // in the data folder
const MAX_BORN_NODES = 5_000;
const TAKEN = "genesTaken"; // state
const KINDS: readonly string[] = ["episode", "belief", "preference", "project", "skill", "question", "self"] satisfies NodeKind[];
const textOf = (v: unknown, max: number) => (typeof v === "string" && v.trim() !== "" && v.length <= max ? v : null);
const share = (v: unknown, lo: number, otherwise: number) => (typeof v === "number" && v >= lo && v <= 1 ? v : otherwise);

/** Whoever wrote the file counts on this: memory number 1 is the first of the list, and each was made at `made`. So one that
 *  cannot be read refuses them all. */
export function takeGenes(db: DatabaseSync, dataDir: string, journal: Journal): void {
  const file = path.join(dataDir, GENES_FILE);
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") journal.write("genes-refused", null, { error: "cannot be read" });
    return;
  }
  const one = (sql: string) => db.prepare(sql).get() !== undefined;
  if (!one(`SELECT 1 FROM state WHERE key = '${TAKEN}'`)) {
    let count = { memories: 0, goals: 0 };
    db.exec("BEGIN");
    try {
      const g = json(raw);
      if (!isObj(g) || g.v !== 1 || !Number.isSafeInteger(g.made)) throw new Error("not genes this engine knows");
      if (one("SELECT 1 FROM wakes") || one("SELECT 1 FROM nodes")) throw new Error("it has lived already");
      const made = g.made as number;
      const nodes = Array.isArray(g.nodes) ? g.nodes : [];
      const goals = Array.isArray(g.goals) ? g.goals : [];
      if (nodes.length > MAX_BORN_NODES) throw new Error("too many memories");
      const node = db.prepare("INSERT INTO nodes (id, kind, text, created_at, strength, valence) VALUES (?, ?, ?, ?, ?, ?)");
      for (const [i, n] of nodes.entries()) {
        const text = isObj(n) ? textOf(n.text, 10_000) : null;
        if (!isObj(n) || text === null || !KINDS.includes(n.kind as string)) throw new Error(`memory ${i + 1} is not one`);
        node.run(i + 1, n.kind as string, text, made, share(n.strength, 0, 0.5), share(n.valence, -1, 0));
      }
      const goal = db.prepare("INSERT INTO goals (text, reason, status, created_at) VALUES (?, ?, 'active', ?)");
      for (const x of goals) {
        const text = isObj(x) ? textOf(x.text, 10_000) : null;
        if (text === null) throw new Error("a goal is not one");
        goal.run(text, textOf((x as Record<string, unknown>).reason, 10_000) ?? "", made);
      }
      const self = textOf(g.self, 10_000);
      if (self !== null) db.prepare("INSERT INTO identity (version, text, created_at) VALUES (1, ?, ?)").run(self, made);
      if (isObj(g.nature)) {
        const n = JSON.stringify(natureFrom(g.nature));
        setIn(db, NATURE, n);
        setIn(db, NATURE_BORN, n);
      }
      const voice = readVoice(JSON.stringify(g.voice ?? null));
      if (voice.length) setIn(db, VOICE, JSON.stringify(voice));
      const name = textOf(g.name, 40);
      if (name !== null && !/[\p{Cc}\u2028\u2029]/u.test(name)) setIn(db, "name", name.trim());
      setIn(db, TAKEN, "1");
      db.exec("COMMIT");
      count = { memories: nodes.length, goals: goals.length };
    } catch (e) {
      db.exec("ROLLBACK");
      // it lives all the same: a start that fails again and again would help nobody
      journal.write("genes-refused", null, { error: e instanceof Error ? e.message : String(e) });
      return;
    }
    // how many, never what they say: the journal keeps what is deleted from a brain
    journal.write("genes-taken", null, count);
  }
  fs.rmSync(file, { force: true });
}

const MAX_TOLD = 8; // of each sort
const MAX_BORN_TEXT = 6_000;
/** Told at its birth: what it has from the start. Null for one that begins with nothing. */
export function bornWith(brain: Brain): string | null {
  const of = (kind: string) => brain.db.prepare("SELECT id, text FROM nodes WHERE kind = ? AND archived = 0 ORDER BY strength DESC, id").all(kind) as { id: number; text: string }[];
  const parts: string[] = [];
  const self = brain.self();
  if (self) parts.push(`Who you are:\n${self}`);
  const voice = readVoice(brain.state(VOICE));
  if (voice.length) parts.push(voiceText(voice));
  let more = 0;
  for (const [kind, head] of [["belief", "What you believe"], ["preference", "What you like"], ["skill", "What you can do"]] as const) {
    const l = of(kind);
    more += Math.max(0, l.length - MAX_TOLD);
    if (l.length) parts.push(`${head}:\n${l.slice(0, MAX_TOLD).map((n) => `- [${n.id}] ${n.text}`).join("\n")}`);
  }
  for (const kind of ["episode", "project", "question", "self"]) more += of(kind).length;
  const goals = brain.goals("active");
  if (goals.length) parts.push(`What you dream of doing, kept as your goals:\n${goals.slice(0, MAX_TOLD).map((g) => `- [${g.id}] ${g.text}`).join("\n")}`);
  if (more) parts.push(`There is more in your memory: ${more} thing${more === 1 ? "" : "s"} that recall can bring back.`);
  if (!parts.length) return null;
  const text = parts.join("\n\n");
  return `You don't begin empty. This is in you from the start, and all of it may change as you live.\n\n${text.length > MAX_BORN_TEXT ? `${text.slice(0, MAX_BORN_TEXT - 1)}…` : text}`;
}
export const voiceText = (voice: string[]): string => `How you speak, in your words:\n${voice.map((v) => `- ${v}`).join("\n")}`;
