// What its memories are about: at most seven topics, each with a place of its own that never changes. Its sleep sorts them.
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { Memory } from "./brain.ts";

export const MAX_TOPICS = 7;
const MAX_NAME = 24;
const MAX_OLDER = 40; // memories from before that are sorted in one sleep
const MAX_LINE = 200;

type Row = Record<string, any>;
export type Topic = { id: number; name: string };
/** `was`: the name of a topic that is called `name` from now on. */
export type Sorting = { name: string; was: string | null; ids: number[] }[];
/** What there is to sort: its topics, which of the memories it is shown have none, and older ones without one. */
export type ToSort = { topics: Topic[]; without: number[]; older: Memory[] };

const key = (name: string) => name.normalize("NFKC").toLowerCase();

export function topicsOf(db: DatabaseSync): Topic[] {
  return db.prepare("SELECT id, name FROM topics ORDER BY place").all() as Topic[];
}

export function toSort(db: DatabaseSync, shown: number[], memory: (r: Row) => Memory): ToSort {
  const list = JSON.stringify(shown);
  const without = db.prepare("SELECT id FROM nodes WHERE topic IS NULL AND id IN (SELECT value FROM json_each(?)) ORDER BY id").all(list) as Row[];
  const older = db
    .prepare("SELECT * FROM nodes WHERE topic IS NULL AND archived = 0 AND id NOT IN (SELECT value FROM json_each(?)) ORDER BY strength DESC, id LIMIT ?")
    .all(list, MAX_OLDER) as Row[];
  return { topics: topicsOf(db), without: without.map((r) => r.id), older: older.map(memory) };
}

const cut = (t: string) => {
  const s = t.replace(/\s+/g, " ").trim();
  return s.length > MAX_LINE ? `${s.slice(0, MAX_LINE - 1)}…` : s;
};

/** The part of a sleep's prompt about them; null when every memory has its topic. */
export function sortingText(s: ToSort): string | null {
  if (s.without.length + s.older.length === 0) return null;
  return [
    `What your memories are about, in at most ${MAX_TOPICS} topics: ${s.topics.length ? s.topics.map((t) => JSON.stringify(t.name)).join(", ") : "you have none yet"}.`,
    s.without.length ? `Of the memories above, these have no topic yet: ${s.without.join(", ")}.` : "",
    s.older.length ? `${s.without.length ? "Neither have these" : "These have no topic yet"}:\n${s.older.map((m) => `- [${m.id}, ${m.kind}] ${cut(m.text)}`).join("\n")}` : "",
    `Give each of them the topic it fits best, as in "topics":[{"name":"Birds","ids":[ids]}]. Use the topics you have; start a new one only when none fits${s.topics.length >= MAX_TOPICS ? ", and since you have all seven, widen the name of one you have before that" : ""}. A name is one or two plain words, at most ${MAX_NAME} characters, wide enough to still fit in a month. When a topic has outgrown its name, give the new name and say what it was called: {"name":"Nature","was":"Birds","ids":[]}.`,
  ].filter(Boolean).join("\n");
}

const plain = (v: unknown) => (typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v) : v);
const name = z.string().trim().min(1).max(MAX_NAME).refine((s) => /[\p{L}\p{N}]/u.test(s) && !/[\p{C}\u2028\u2029]/u.test(s), "is not a name");
const Item = z.object({ name, was: z.string().trim().nullish().transform((v) => v || null), ids: z.array(z.preprocess(plain, z.number().int().positive())).max(200).default([]) });

/** What a sleep's reply says of topics. A wrong item is left out with a reason, which never quotes the reply. */
export function readSorting(raw: unknown, s: ToSort): { sorting: Sorting; dropped: string[] } {
  if (raw === undefined || raw === null) return { sorting: [], dropped: [] };
  if (!Array.isArray(raw)) return { sorting: [], dropped: ["topics: not a list"] };
  const sorting: Sorting = [];
  const dropped: string[] = [];
  const open = new Set([...s.without, ...s.older.map((m) => m.id)]);
  for (const [i, item] of raw.slice(0, MAX_TOPICS * 2).entries()) {
    const r = Item.safeParse(item);
    if (!r.success) {
      dropped.push(`topic ${i}: ${[r.error.issues[0]!.path.join("."), r.error.issues[0]!.message].filter(Boolean).join(" ")}`);
      continue;
    }
    // each memory goes into one topic, the first that names it
    const ids = r.data.ids.filter((id) => open.delete(id));
    if (ids.length || r.data.was) sorting.push({ name: r.data.name, was: r.data.was, ids });
  }
  return { sorting, dropped };
}

/** Inside the transaction of a sleep, after its other changes. Returns how many memories have a topic that had none. */
export function applySorting(db: DatabaseSync, now: number, sorting: Sorting): number {
  const topics = db.prepare("SELECT id, name, place FROM topics").all() as (Topic & { place: number })[];
  const find = (n: string) => topics.find((t) => key(t.name) === key(n));
  const put = db.prepare("UPDATE nodes SET topic = ? WHERE id = ? AND topic IS NULL");
  let n = 0;
  for (const s of sorting) {
    let t = find(s.name);
    const old = s.was === null ? undefined : find(s.was);
    if (old && (!t || t === old)) {
      db.prepare("UPDATE topics SET name = ? WHERE id = ?").run(s.name, old.id);
      old.name = s.name;
      t = old;
    }
    if (!t) {
      if (s.ids.length === 0) continue;
      const place = freePlace(db, topics);
      if (place === null) continue; // they are shown again in its next sleep
      const id = (db.prepare("INSERT INTO topics (name, place, created_at) VALUES (?, ?, ?) RETURNING id").get(s.name, place, now) as Row).id as number;
      topics.push((t = { id, name: s.name, place }));
    }
    for (const id of s.ids) n += Number(put.run(t.id, id).changes);
  }
  // what came of other memories tonight is about what most of them are about
  const born = db.prepare("SELECT DISTINCT d.node_id AS id FROM derived_from d JOIN nodes n ON n.id = d.node_id WHERE n.topic IS NULL").all() as Row[];
  const most = db.prepare("SELECT f.topic FROM derived_from d JOIN nodes f ON f.id = d.from_node WHERE d.node_id = ? AND f.topic IS NOT NULL GROUP BY f.topic ORDER BY count(*) DESC, f.topic LIMIT 1");
  for (const b of born) {
    const topic = (most.get(b.id) as Row | undefined)?.topic;
    if (topic !== undefined) n += Number(put.run(topic, b.id).changes);
  }
  return n;
}

/** The first place nobody has. When all are taken, a topic gives way whose memories have all faded. */
function freePlace(db: DatabaseSync, topics: (Topic & { place: number })[]): number | null {
  for (let p = 0; p < MAX_TOPICS; p++) if (!topics.some((t) => t.place === p)) return p;
  const i = topics.findIndex((t) => !db.prepare("SELECT 1 FROM nodes WHERE topic = ? AND archived = 0 LIMIT 1").get(t.id));
  if (i < 0) return null;
  const [gone] = topics.splice(i, 1);
  db.prepare("UPDATE nodes SET topic = NULL WHERE topic = ?").run(gone!.id);
  db.prepare("DELETE FROM topics WHERE id = ?").run(gone!.id);
  return gone!.place;
}
