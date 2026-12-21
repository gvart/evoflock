import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { Config } from "./config.ts";
import { addChange, insertNode, insertRevision, upsertLink, type LinkKind, type Memory } from "./brain.ts";

type Row = Record<string, any>;

const MAX_EPISODES = 40;
const MAX_DISTANT = 5;
const MAX_BELIEFS = 20;
const DISTANT_HOPS = 3;
const NEW_STRENGTH = 0.5;
const SLEEP_LINK = 0.5;
const MAX_REPLY = 100_000;
const MAX_TEXT = 1000;
const MAX_SELF = 2000;
const FRAGMENTS = 5;
const FRAGMENT_CHARS = 60;

export function localHour(now: number, timeZone: string | null): number {
  const f = new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: timeZone ?? undefined });
  return Number(f.formatToParts(new Date(now)).find((p) => p.type === "hour")!.value) % 24;
}

export function sleepDue(
  i: { now: number; lastSleepAt: number | null; firstWakeAt: number | null; wakesSinceSleep: number; energy: number },
  c: Config,
): boolean {
  if (i.wakesSinceSleep === 0) return false;
  const start = i.lastSleepAt ?? i.firstWakeAt;
  if (start === null) return false;
  const since = i.now - start;
  if (since < 0) return false;
  const need = i.energy < c.lowEnergy ? c.sleepLowEnergyAfterMs : c.sleepAfterMs;
  if (since < need) return false;
  const h = localHour(i.now, c.timeZone);
  const night =
    c.nightStartHour > c.nightEndHour ? h >= c.nightStartHour || h < c.nightEndHour : h >= c.nightStartHour && h < c.nightEndHour;
  return night || since >= c.sleepLatestMs;
}

export type Material = { since: number; episodes: Memory[]; distant: Memory[]; beliefs: Memory[]; self: string | null };

function memory(r: Row): Memory {
  return {
    id: r.id,
    kind: r.kind,
    text: r.text,
    strength: r.strength,
    valence: r.valence,
    createdAt: r.created_at,
    sourceWake: r.source_wake,
    archived: r.archived === 1,
  };
}

// reads only: never strengthens or records use
export function gatherMaterial(db: DatabaseSync, _c: Config): Material {
  const last = db.prepare("SELECT MAX(started_at) AS t FROM sleeps WHERE status = 'applied'").get() as Row;
  const since: number = last.t ?? 0;
  const episodes = (
    db
      .prepare(
        `SELECT n.* FROM nodes n JOIN wakes w ON w.id = n.source_wake
         WHERE n.kind = 'episode' AND n.archived = 0 AND n.created_at > ? AND w.kind = 'wake'
         ORDER BY n.created_at DESC, n.id DESC LIMIT ?`,
      )
      .all(since, MAX_EPISODES) as Row[]
  )
    .reverse()
    .map(memory);

  // walk out from the episodes, keeping the best path weight to each node
  const neighbours = db.prepare(
    `SELECT CASE WHEN from_node = ?1 THEN to_node ELSE from_node END AS id, weight
     FROM links WHERE (from_node = ?1 OR to_node = ?1) AND archived = 0`,
  );
  const node = db.prepare("SELECT * FROM nodes WHERE id = ?");
  const picked = new Set(episodes.map((e) => e.id));
  const far = new Map<number, number>();
  let frontier = new Map(episodes.map((e) => [e.id, 1]));
  for (let hop = 1; hop <= DISTANT_HOPS; hop++) {
    const next = new Map<number, number>();
    for (const [id, w] of frontier) {
      for (const n of neighbours.all(id) as Row[]) {
        if (picked.has(n.id)) continue;
        const pw = w * n.weight;
        if (pw > (next.get(n.id) ?? 0)) next.set(n.id, pw);
      }
    }
    for (const [id, w] of next) {
      picked.add(id);
      if (hop >= 2) far.set(id, w);
    }
    frontier = next;
  }
  const beliefs = (
    db.prepare("SELECT * FROM nodes WHERE kind = 'belief' AND archived = 0 ORDER BY strength DESC, id LIMIT ?").all(MAX_BELIEFS) as Row[]
  ).map(memory);
  const listed = new Set(beliefs.map((b) => b.id));
  const distant: Memory[] = [];
  for (const [id] of [...far].sort((a, b) => b[1] - a[1])) {
    if (distant.length >= MAX_DISTANT) break;
    const r = node.get(id) as Row | undefined;
    if (r && !listed.has(id) && r.archived === 0 && r.created_at <= since) distant.push(memory(r));
  }
  if (distant.length < MAX_DISTANT) {
    const skip = new Set([...listed, ...distant.map((d) => d.id)]);
    const rest = db
      .prepare("SELECT * FROM nodes WHERE archived = 0 AND created_at <= ? ORDER BY COALESCE(last_used_at, created_at), id")
      .iterate(since) as Iterable<Row>;
    for (const r of rest) {
      if (distant.length >= MAX_DISTANT) break;
      if (!skip.has(r.id)) distant.push(memory(r));
    }
  }

  const self = (db.prepare("SELECT text FROM identity ORDER BY version DESC LIMIT 1").get() as Row | undefined)?.text ?? null;
  return { since, episodes, distant, beliefs, self };
}

export const SLEEP_SYSTEM =
  "You are asleep. This is the quiet part of your day, when what happened settles into what you know. You have no tools now and nothing to do but look over these memories and decide what they add up to. Answer with one JSON object and nothing else.";

const lines = (ms: Memory[]) => ms.map((m) => `- [${m.id}, ${m.kind}] ${m.text}`).join("\n");

export function sleepPrompt(m: Material): string {
  const parts = [
    "Here is what happened since you last slept, and a few older memories that came up.",
    `Who you are, in your words:\n${m.self ?? "You have not written this yet."}`,
  ];
  if (m.episodes.length) parts.push(`Since you last slept:\n${lines(m.episodes)}`);
  if (m.distant.length) parts.push(`Older memories that came up:\n${lines(m.distant)}`);
  if (m.beliefs.length) parts.push(`What you believe now:\n${lines(m.beliefs)}`);
  parts.push(
    [
      "Look them over the way a mind does in sleep:",
      "- Fold episodes that are really one experience into a single memory.",
      "- Notice what they teach you: a new belief, or a change to one you hold. Say which memories it comes from.",
      "- Tie together memories that belong together.",
      "- Name any two memories that pull against each other.",
      "- If who you are has shifted, rewrite your description. If not, leave it.",
      "Change only what the memories support. Changing nothing is a fine answer.",
    ].join("\n"),
  );
  parts.push(
    "Reply with only this JSON, using the ids above:\n" +
      '{"merges":[{"episodes":[ids],"text":"..."}],"beliefs":[{"text":"...","from":[ids]}],"revisions":[{"id":belief id,"text":"...","why":"...","from":[ids]}],"links":[{"from":id,"to":id,"kind":"associated|caused|supports|contradicts|part-of"}],"contradictions":[{"a":id,"b":id}],"self":null}',
  );
  return parts.join("\n\n");
}

export type SleepChanges = {
  merges: { episodes: number[]; text: string }[];
  beliefs: { text: string; from: number[]; valence?: number }[];
  revisions: { id: number; text: string; why: string; from: number[] }[];
  links: { from: number; to: number; kind: LinkKind }[];
  contradictions: { a: number; b: number }[];
  self: string | null;
};

const id = z.number().int().positive();
const ids = z.array(id).max(100);
const text = z.string().trim().min(1).max(MAX_TEXT);
const Reply = z.object({
  merges: z.array(z.object({ episodes: ids, text })).max(10).default([]),
  beliefs: z.array(z.object({ text, from: ids, valence: z.number().min(-1).max(1).optional() })).max(10).default([]),
  revisions: z.array(z.object({ id, text, why: text, from: ids })).max(10).default([]),
  links: z
    .array(z.object({ from: id, to: id, kind: z.enum(["associated", "caused", "supports", "contradicts", "part-of"]) }))
    .max(20)
    .default([]),
  contradictions: z.array(z.object({ a: id, b: id })).max(10).default([]),
  // a blank self means no change
  self: z
    .string()
    .max(MAX_SELF)
    .nullable()
    .default(null)
    .transform((s) => (s?.trim() ? s.trim() : null)),
});

function problem(ch: SleepChanges, m: Material): string | null {
  const known = new Map<number, Memory>();
  for (const x of [...m.episodes, ...m.distant, ...m.beliefs]) known.set(x.id, x);
  const unknown = (xs: number[]) => xs.find((x) => !known.has(x));
  const used = new Set<number>();
  for (const [i, g] of ch.merges.entries()) {
    const u = unknown(g.episodes);
    if (u !== undefined) return `merge ${i}: memory ${u} is not one of the memories shown`;
    if (new Set(g.episodes).size < 2) return `merge ${i}: needs at least two episodes`;
    for (const e of g.episodes) {
      if (known.get(e)!.kind !== "episode") return `merge ${i}: memory ${e} is not an episode`;
      if (used.has(e)) return `merge ${i}: episode ${e} is already in another merge`;
      used.add(e);
    }
  }
  for (const [i, b] of ch.beliefs.entries()) {
    if (b.from.length === 0) return `belief ${i}: says no memory it comes from`;
    const u = unknown(b.from);
    if (u !== undefined) return `belief ${i}: memory ${u} is not one of the memories shown`;
  }
  const revised = new Set(ch.revisions.map((r) => r.id));
  for (const [i, r] of ch.revisions.entries()) {
    const own = r.from.find((f) => revised.has(f));
    if (own !== undefined) return `revision ${i}: comes from memory ${own}, which is itself being revised`;
    if (!m.beliefs.some((b) => b.id === r.id)) return `revision ${i}: memory ${r.id} is not one of the beliefs shown`;
    if (r.from.length === 0) return `revision ${i}: says no memory it comes from`;
    const u = unknown(r.from);
    if (u !== undefined) return `revision ${i}: memory ${u} is not one of the memories shown`;
  }
  for (const [i, l] of ch.links.entries()) {
    const u = unknown([l.from, l.to]);
    if (u !== undefined) return `link ${i}: memory ${u} is not one of the memories shown`;
    if (l.from === l.to) return `link ${i}: joins memory ${l.from} to itself`;
    const gone = [l.from, l.to].find((x) => used.has(x));
    if (gone !== undefined) return `link ${i}: memory ${gone} is folded into a merge`;
  }
  for (const [i, c] of ch.contradictions.entries()) {
    const u = unknown([c.a, c.b]);
    if (u !== undefined) return `contradiction ${i}: memory ${u} is not one of the memories shown`;
    if (c.a === c.b) return `contradiction ${i}: joins memory ${c.a} to itself`;
    const gone = [c.a, c.b].find((x) => used.has(x));
    if (gone !== undefined) return `contradiction ${i}: memory ${gone} is folded into a merge`;
  }
  return null;
}

export function parseSleep(text: string, m: Material): { ok: true; changes: SleepChanges } | { ok: false; error: string } {
  if (text.length > MAX_REPLY) return { ok: false, error: `reply is longer than ${MAX_REPLY} characters` };
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return { ok: false, error: "reply holds no JSON object" };
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch (e) {
    return { ok: false, error: `reply is not valid JSON: ${(e as Error).message}` };
  }
  const r = Reply.safeParse(raw);
  if (!r.success) {
    const i = r.error.issues[0]!;
    return { ok: false, error: `${i.path.join(".") || "reply"}: ${i.message}` };
  }
  const changes: SleepChanges = r.data;
  const p = problem(changes, m);
  return p ? { ok: false, error: p } : { ok: true, changes };
}

// one transaction: any throw rolls everything back; writes nothing to the journal
export function applySleep(db: DatabaseSync, now: number, wakeId: number, ch: SleepChanges): Record<string, number> {
  const node = db.prepare("SELECT * FROM nodes WHERE id = ?");
  const archive = db.prepare("UPDATE nodes SET archived = 1, archived_at = ? WHERE id = ?");
  const linked = db.prepare("SELECT 1 FROM links WHERE from_node = ? AND to_node = ? AND kind = 'contradicts'");
  const derive = db.prepare("INSERT OR IGNORE INTO derived_from (node_id, from_node, source_wake) VALUES (?, ?, ?)");
  const live = (nid: number): Row => {
    const r = node.get(nid) as Row | undefined;
    if (!r || r.archived === 1) throw new Error(`memory ${nid} is missing or archived`);
    return r;
  };
  db.exec("BEGIN");
  try {
    // every id must name a live memory before anything is written
    for (const nid of [
      ...ch.merges.flatMap((g) => g.episodes),
      ...ch.beliefs.flatMap((b) => b.from),
      ...ch.revisions.flatMap((r) => [r.id, ...r.from]),
      ...ch.links.flatMap((l) => [l.from, l.to]),
      ...ch.contradictions.flatMap((c) => [c.a, c.b]),
    ])
      live(nid);
    for (const g of ch.merges) {
      const rows = g.episodes.map((e) => node.get(e) as Row);
      if (rows.some((r) => r.kind !== "episode")) throw new Error("a merge holds a memory that is not an episode");
      const merged = insertNode(db, {
        kind: "episode",
        text: g.text,
        strength: Math.max(...rows.map((r) => r.strength)),
        valence: rows.reduce((s, r) => s + r.valence, 0) / rows.length,
        at: now,
        wakeId,
      });
      for (const r of rows) {
        derive.run(merged, r.id, wakeId);
        upsertLink(db, { from: r.id, to: merged, kind: "part-of", at: now, wakeId, weight: SLEEP_LINK });
        archive.run(now, r.id);
        addChange(db, { at: now, wakeId, subject: "node", subjectId: String(r.id), action: "merged", detail: { into: merged } });
      }
    }
    for (const b of ch.beliefs) {
      const nid = insertNode(db, { kind: "belief", text: b.text, strength: NEW_STRENGTH, valence: b.valence ?? 0, at: now, wakeId });
      for (const f of b.from) derive.run(nid, f, wakeId);
      addChange(db, { at: now, wakeId, subject: "node", subjectId: String(nid), action: "created", detail: { from: b.from } });
    }
    for (const r of ch.revisions) {
      const cur = node.get(r.id) as Row;
      if (cur.kind !== "belief") throw new Error(`memory ${r.id} is not a belief`);
      insertRevision(db, { nodeId: r.id, after: r.text, why: r.why, at: now, wakeId, from: r.from });
    }
    for (const l of ch.links) upsertLink(db, { from: l.from, to: l.to, kind: l.kind, at: now, wakeId });
    for (const c of ch.contradictions) {
      const known = linked.get(c.a, c.b);
      upsertLink(db, { from: c.a, to: c.b, kind: "contradicts", at: now, wakeId, weight: SLEEP_LINK });
      if (!known) addChange(db, { at: now, wakeId, subject: "link", subjectId: `${c.a}-${c.b}`, action: "contradicts" });
    }
    if (ch.self !== null) {
      db.prepare(
        "INSERT INTO identity (version, text, created_at, source_wake) VALUES ((SELECT COALESCE(MAX(version), 0) + 1 FROM identity), ?, ?, ?)",
      ).run(ch.self, now, wakeId);
      addChange(db, { at: now, wakeId, subject: "identity", subjectId: "self", action: "rewritten" });
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return {
    merges: ch.merges.length,
    beliefs: ch.beliefs.length,
    revisions: ch.revisions.length,
    links: ch.links.length,
    contradictions: ch.contradictions.length,
    self: ch.self === null ? 0 : 1,
  };
}

function fragment(t: string): string {
  const s = t.trim().replace(/\s+/g, " ");
  if (s.length <= FRAGMENT_CHARS) return s;
  const cut = s.slice(0, FRAGMENT_CHARS + 1).lastIndexOf(" ");
  return cut > 0 ? s.slice(0, cut) : s.slice(0, FRAGMENT_CHARS);
}

export function dreamFragments(m: Material): string[] {
  return [...m.episodes, ...m.distant, ...m.beliefs].slice(0, FRAGMENTS).map((x) => fragment(x.text));
}
