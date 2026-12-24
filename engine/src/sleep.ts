import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { Config } from "./config.ts";
import { applySorting, readSorting, sortingText, toSort, type Sorting, type ToSort } from "./topics.ts";
import { MAX_SHIFT, MAX_VOICE, MAX_VOICE_LINE, NATURE, TRAITS, VOICE, readNature, readVoice, setIn, shiftNature, type Nature as Temper } from "./genes.ts";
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
const MAX_ITEMS = 20; // of each sort but links: 40 episodes fold into 20 merges at most
const MAX_LINKS = 40;
const MAX_REASONS = 20;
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

export type Material = { since: number; episodes: Memory[]; distant: Memory[]; beliefs: Memory[]; self: string | null; nature: Temper; voice: string[]; sort?: ToSort };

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
  const sort = toSort(db, [...episodes, ...distant, ...beliefs].map((x) => x.id), memory);
  const state = (key: string) => (db.prepare("SELECT value FROM state WHERE key = ?").get(key) as Row | undefined)?.value as string | undefined;
  return { since, episodes, distant, beliefs, self, nature: readNature(state(NATURE)), voice: readVoice(state(VOICE)), sort };
}

export const SLEEP_SYSTEM =
  "You are asleep. This is the quiet part of your day, when what happened settles into what you know. You have no tools now and nothing to do but look over these memories and decide what they add up to. Answer with one JSON object and nothing else.";

const lines = (ms: Memory[]) => ms.map((m) => `- [${m.id}, ${m.kind}] ${m.text}`).join("\n");

export function sleepPrompt(m: Material): string {
  const parts = [
    "Here is what happened since you last slept, and a few older memories that came up.",
    `Who you are, in your words:\n${m.self ?? "You have not written this yet."}`,
  ];
  parts.push(`Your temperament, each side from 0 to 100: ${TRAITS.map((t) => `${t} ${m.nature[t]}`).join(", ")}.`);
  if (m.voice.length) parts.push(`How you speak:\n${m.voice.map((v) => `- ${v}`).join("\n")}`);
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
      `- If these days showed more or less of a side of your temperament, say by how much it moved, from -${MAX_SHIFT} to ${MAX_SHIFT}, as in {"playful":2}. If not, leave it.`,
      `- If the way you speak has changed, or is not written down yet, describe it in up to ${MAX_VOICE} short lines, as in ["Short sentences"].`,
      "Change only what the memories support. Changing nothing is a fine answer.",
    ].join("\n"),
  );
  const sorting = m.sort ? sortingText(m.sort) : null;
  if (sorting) parts.push(sorting);
  parts.push(
    `A memory you fold into a merge is replaced by the new one. Give at most ${MAX_ITEMS} merges, ${MAX_ITEMS} beliefs, ${MAX_ITEMS} revisions, ${MAX_LINKS} links and ${MAX_ITEMS} contradictions. Keep each text to at most ${MAX_TEXT} characters, and your description to at most ${MAX_SELF}.`,
  );
  parts.push(
    "Reply with only this JSON, using the ids above:\n" +
      '{"merges":[{"episodes":[ids],"text":"..."}],"beliefs":[{"text":"...","from":[ids]}],"revisions":[{"id":belief id,"text":"...","why":"...","from":[ids]}],"links":[{"from":id,"to":id,"kind":"associated|caused|supports|contradicts|part-of"}],"contradictions":[{"a":id,"b":id}],"self":null,"nature":null,"voice":null' + (sorting ? ',"topics":[]}' : "}"),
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
  topics?: Sorting;
  nature?: Partial<Temper>; // by how much each side moved
  voice?: string[];
};

// small models write ids as "1"
const plain = (v: unknown) => (typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v) : v);
const id = z.preprocess(plain, z.number().int().positive());
const ids = z.array(id).max(100);
// nothing written, or the dots of the reply's own pattern copied back
const blank = (s: string) => /^[.…\s]*$/.test(s);
// a text too long is refused, not cut: a cut one would say something its author did not
const text = z.string().trim().max(MAX_TEXT).refine((s) => !blank(s), "is empty");
const Merge = z.object({ episodes: ids, text });
const Belief = z.object({ text, from: ids, valence: z.number().min(-1).max(1).nullish().transform((v) => v ?? undefined) });
const Revision = z.object({ id, text, why: text, from: ids });
const Link = z.object({ from: id, to: id, kind: z.enum(["associated", "caused", "supports", "contradicts", "part-of"]) });
const Contradiction = z.object({ a: id, b: id });

const shift = z.number().min(-MAX_SHIFT).max(MAX_SHIFT).optional();
const Moved = z.strictObject({ curious: shift, careful: shift, playful: shift, talkative: shift, restless: shift });
const Voice = z.array(z.string().trim().max(MAX_VOICE_LINE).refine((s) => !blank(s) && !/[\p{Cc}\u2028\u2029]/u.test(s))).max(MAX_VOICE);

const few = (reasons: string[]) =>
  reasons.length > MAX_REASONS ? [...reasons.slice(0, MAX_REASONS), `and ${reasons.length - MAX_REASONS} more`] : reasons;

// Each item is judged alone: a wrong one is dropped with a reason and the rest is kept. Merges come first, since
// only a kept merge folds its episodes. The reasons never quote the reply. But a merge or revision that names a
// memory not shown, or folds what is no episode or revises what is no belief, refuses it all: its ids are confused,
// and the others may fold or rewrite the wrong memories.
export function parseSleep(text: string, m: Material): { ok: true; changes: SleepChanges; dropped: string[] } | { ok: false; error: string } {
  if (text.length > MAX_REPLY) return { ok: false, error: `reply is longer than ${MAX_REPLY} characters` };
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return { ok: false, error: "reply holds no JSON object" };
  let raw: Row;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch (e) {
    return { ok: false, error: `reply is not valid JSON: ${(e as Error).message}` };
  }

  const known = new Map([...m.episodes, ...m.distant, ...m.beliefs].map((x) => [x.id, x]));
  const stranger = (xs: number[]) => {
    const u = xs.find((x) => !known.has(x));
    return u === undefined ? null : `memory ${u} is not one of the memories shown`;
  };
  for (const [field, name, kinds] of [["merges", "merge", { episodes: "episode" }], ["revisions", "revision", { id: "belief", from: null }]] as const) {
    for (const [i, x] of [raw[field]].flat().entries()) {
      for (const [key, kind] of Object.entries(kinds))
        for (const v of [x?.[key]].flat().map(plain)) {
          if (typeof v !== "number") continue;
          const why = stranger([v]) ?? (kind && known.get(v)!.kind !== kind ? `memory ${v} is not ${kind === "episode" ? "an episode" : "a belief"}` : null);
          if (why) return { ok: false, error: `${name} ${i}: ${why}, so the ids cannot be trusted and nothing was changed` };
        }
    }
  }
  const dropped: string[] = [];

  // who it is changes only for real text; a blank self, or a null written as text, means no change
  let self: string | null = null;
  if (typeof raw.self === "string") {
    const s = raw.self.trim();
    if (s.length > MAX_SELF) dropped.push(`self: longer than ${MAX_SELF} characters`);
    else if (!blank(s) && s.toLowerCase() !== "null") self = s;
  } else if (raw.self != null) dropped.push("self: not a text");

  // `wrong` names what is wrong with an item, or null to keep it
  const take = <T>(field: string, name: string, max: number, shape: z.ZodType<T>, wrong: (x: T, kept: T[]) => string | null): T[] => {
    const list: unknown = raw[field] ?? [];
    if (!Array.isArray(list)) {
      dropped.push(`${field}: not a list`);
      return [];
    }
    const kept: T[] = [];
    for (const [i, item] of list.entries()) {
      if (kept.length === max) {
        dropped.push(`${field}: ${list.length - i} more than the ${max} that fit`);
        break;
      }
      const r = shape.safeParse(item);
      const issue = r.error?.issues[0];
      const why = r.success ? wrong(r.data, kept) : [issue!.path.join("."), issue!.message].filter(Boolean).join(" ");
      if (r.success && why === null) kept.push(r.data);
      else dropped.push(`${name} ${i}: ${why}`);
    }
    return kept;
  };

  const folded = new Map<number, number>(); // episode -> the first episode of its merge, which stands for the merge here
  const merges = take("merges", "merge", MAX_ITEMS, Merge, (g) => {
    if (new Set(g.episodes).size < 2) return "needs at least two episodes";
    if (new Set(g.episodes).size < g.episodes.length) return "names an episode twice";
    for (const e of g.episodes) {
      if (folded.has(e)) return `episode ${e} is already in another merge`;
    }
    for (const e of g.episodes) folded.set(e, g.episodes[0]!);
    return null;
  });
  const sources = (from: number[]) => (from.length === 0 ? "says no memory it comes from" : stranger(from));
  const beliefs = take("beliefs", "belief", MAX_ITEMS, Belief, (b, kept) =>
    kept.some((k) => k.text === b.text) ? "repeats another" : sources(b.from),
  );
  const sound = take("revisions", "revision", MAX_ITEMS, Revision, (r, kept) => {
    if (!m.beliefs.some((b) => b.id === r.id)) return `memory ${r.id} is not one of the beliefs shown`;
    if (kept.some((k) => k.id === r.id && k.text === r.text)) return "repeats another";
    return sources(r.from);
  });
  const revised = new Set(sound.map((r) => r.id));
  const revisions = sound.filter((r) => {
    const own = r.from.find((f) => revised.has(f));
    if (own !== undefined) dropped.push(`revision of memory ${r.id}: comes from memory ${own}, which is itself being revised`);
    return own === undefined;
  });
  const tied = new Set<string>();
  const ends = (a: number, b: number, kind: LinkKind) => {
    const u = stranger([a, b]);
    if (u) return u;
    if (a === b) return `joins memory ${a} to itself`;
    const pair = [folded.get(a) ?? a, folded.get(b) ?? b];
    if (pair[0] === pair[1]) return "both memories are folded into the same merge";
    if (kind === "contradicts") pair.sort((x, y) => x! - y!); // it reads the same both ways
    const key = `${kind} ${pair.join(" ")}`;
    if (tied.has(key)) return "repeats another";
    tied.add(key);
    return null;
  };
  const links = take("links", "link", MAX_LINKS, Link, (l) => ends(l.from, l.to, l.kind));
  const contradictions = take("contradictions", "contradiction", MAX_ITEMS, Contradiction, (c) => ends(c.a, c.b, "contradicts"));

  const kept = merges.length + beliefs.length + revisions.length + links.length + contradictions.length;
  // when nothing else held up, the self that came with it is not trusted either
  if (kept === 0 && dropped.length > 0) return { ok: false, error: [...few(dropped), ...(self === null ? [] : ["self: nothing else held up"])].join("; ") };
  // what is wrong here says nothing about the memories, so it is judged after them
  const sorted = m.sort ? readSorting(raw.topics, m.sort) : { sorting: [], dropped: [] };
  dropped.push(...sorted.dropped);
  let nature: Partial<Temper> | undefined;
  const moved = Moved.safeParse(raw.nature ?? {});
  if (!moved.success) dropped.push(`nature: must say by how much each side moved, from -${MAX_SHIFT} to ${MAX_SHIFT}`);
  else if (Object.values(moved.data).some((v) => v)) nature = moved.data;
  let voice: string[] | undefined;
  const spoken = Voice.safeParse(raw.voice ?? []);
  if (!spoken.success) dropped.push(`voice: must be up to ${MAX_VOICE} lines of at most ${MAX_VOICE_LINE} characters`);
  else if (spoken.data.length) voice = spoken.data;
  return { ok: true, changes: { merges, beliefs, revisions, links, contradictions, self, ...(nature ? { nature } : {}), ...(voice ? { voice } : {}), ...(sorted.sorting.length ? { topics: sorted.sorting } : {}) }, dropped: few(dropped) };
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
  let sorted = 0;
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
    const into = new Map<number, number>(); // a folded episode -> the memory that replaces it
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
        into.set(r.id, merged);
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
    // a tie to a folded episode goes to the memory that replaced it
    const at = (nid: number) => into.get(nid) ?? nid;
    for (const l of ch.links) upsertLink(db, { from: at(l.from), to: at(l.to), kind: l.kind, at: now, wakeId });
    for (const c of ch.contradictions) {
      const [a, b] = [at(c.a), at(c.b)];
      const known = linked.get(a, b);
      upsertLink(db, { from: a, to: b, kind: "contradicts", at: now, wakeId, weight: SLEEP_LINK });
      if (!known) addChange(db, { at: now, wakeId, subject: "link", subjectId: `${a}-${b}`, action: "contradicts" });
    }
    if (ch.self !== null) {
      db.prepare(
        "INSERT INTO identity (version, text, created_at, source_wake) VALUES ((SELECT COALESCE(MAX(version), 0) + 1 FROM identity), ?, ?, ?)",
      ).run(ch.self, now, wakeId);
      addChange(db, { at: now, wakeId, subject: "identity", subjectId: "self", action: "rewritten" });
    }
    sorted = applySorting(db, now, ch.topics ?? []);
    if (ch.nature) shiftNature(db, now, wakeId, ch.nature);
    if (ch.voice) setIn(db, VOICE, JSON.stringify(ch.voice));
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
    ...(sorted ? { topics: sorted } : {}),
    ...(ch.nature ? { nature: 1 } : {}),
    ...(ch.voice ? { voice: 1 } : {}),
  };
}

/** The same without what would change who it is, for one that is kept as it is. */
export const keptAsItIs = (ch: SleepChanges): SleepChanges => ({ merges: ch.merges, beliefs: [], revisions: [], links: ch.links, contradictions: ch.contradictions, self: null, ...(ch.topics ? { topics: ch.topics } : {}) });

function fragment(t: string): string {
  const s = t.trim().replace(/\s+/g, " ");
  if (s.length <= FRAGMENT_CHARS) return s;
  const cut = s.slice(0, FRAGMENT_CHARS + 1).lastIndexOf(" ");
  return cut > 0 ? s.slice(0, cut) : s.slice(0, FRAGMENT_CHARS);
}

export function dreamFragments(m: Material): string[] {
  return [...m.episodes, ...m.distant, ...m.beliefs].slice(0, FRAGMENTS).map((x) => fragment(x.text));
}
