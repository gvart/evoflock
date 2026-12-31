import { extraOf, wordsLine } from "./chat.ts";
import type { ChatFile, Extra } from "./chat.ts";
import type { DatabaseSync } from "node:sqlite";
import type { Clock } from "./clock.ts";
import type { Journal } from "./journal.ts";

export type NodeKind = "episode" | "belief" | "preference" | "person" | "project" | "skill" | "question" | "self";
export type LinkKind = "associated" | "caused" | "supports" | "contradicts" | "part-of";
export type Memory = {
  id: number;
  kind: NodeKind;
  text: string;
  strength: number;
  valence: number;
  createdAt: number;
  sourceWake: number | null;
  archived: boolean;
};
export type Mood = { valence: number; arousal: number; word: string; cause: string; at: number; towards?: string };
export type Goal = { id: number; text: string; reason: string; status: "active" | "done" | "dropped"; notes: string };
export type Step = { id: number; goalId: number; text: string; status: "pending" | "done" | "dropped"; createdAt: number; doneAt: number | null; doneWake: number | null };
export type WakeKind = "wake" | "sleep";
/** What a wake is paid with: a plan, money, or neither, for a model without a price. */
export type Pays = "plan" | "money" | "time";
export type Wake = {
  id: number;
  kind: WakeKind;
  reason: string;
  startedAt: number;
  endedAt: number | null;
  status: "running" | "rested" | "unfinished" | "interrupted" | "limit" | "error";
  model: string;
  /** null: from before this was kept */
  pays: Pays | null;
  costUsd: number;
  weekDelta: number;
  note: string | null;
  nextWakeAt: number | null;
  deepNext: boolean;
};

// written by the engine when a wake ends without rest: kept on the wake row, never a memory
export const MINIMAL_NOTE = "I stopped without resting.";
export const STUCK_NOTE = "I was stopped: the same tool call failed 10 times in a row.";

/** The note when it wrote one itself. */
export const ownNote = (note: string | null | undefined): string | null => (note && note !== MINIMAL_NOTE && note !== STUCK_NOTE ? note : null);

/** Whether two notes say nearly the same: most of their words are in both. */
const ALIKE = 0.6;
function alike(a: Set<string>, b: Set<string>): boolean {
  let both = 0;
  for (const w of a) if (b.has(w)) both++;
  return both > 0 && both / (a.size + b.size - both) >= ALIKE;
}

const OTHER_WAKES = "otherWakes"; // state: ids of wakes that did not think with Claude
const NEW_STRENGTH = 0.5;
const LINK_WEIGHT = 0.3;
const DAY = 86_400_000;
const MOOD_HALF_LIFE = 12 * 3_600_000;
const BASE_AROUSAL = 0.3;
const TIE_HALF_LIFE = 5 * DAY; // what it feels towards another lasts longer than a mood
const TIE_LASTS = 14 * DAY;
const FTS_CANDIDATES = 200;
const NEIGHBOURS = 20;
const HOPS = 2;
const WIRED_USES = 8;
const STRENGTHEN = 0.1;
const MAX_RESTORED = 2;
const RESTORED_STRENGTH = 0.3;

type Row = Record<string, any>;

const clamp = (x: number, lo: number, hi: number) => (Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : lo);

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

// the same word, whatever its case or accents
const fold = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const words = (s: string) => (s.match(/[\p{L}\p{N}\p{M}]+/gu) ?? []).map(fold);

// Writes nothing to the journal, so a caller can use it inside its own transaction.
export function addChange(
  db: DatabaseSync,
  c: { at: number; wakeId: number | null; subject: "node" | "link" | "identity"; subjectId: string; action: string; detail?: unknown },
): void {
  db.prepare("INSERT INTO changes (at, wake_id, subject, subject_id, action, detail) VALUES (?, ?, ?, ?, ?, ?)").run(
    c.at,
    c.wakeId,
    c.subject,
    c.subjectId,
    c.action,
    c.detail === undefined ? null : JSON.stringify(c.detail),
  );
}

export function insertNode(
  db: DatabaseSync,
  n: { kind: NodeKind; text: string; strength: number; valence: number; at: number; wakeId: number },
): number {
  const r = db
    .prepare("INSERT INTO nodes (kind, text, created_at, strength, valence, source_wake) VALUES (?, ?, ?, ?, ?, ?) RETURNING id")
    .get(n.kind, n.text, n.at, n.strength, n.valence, n.wakeId) as Row;
  return r.id;
}

export function upsertLink(
  db: DatabaseSync,
  l: { from: number; to: number; kind: LinkKind; at: number; wakeId: number; weight?: number; strengthen?: boolean },
): void {
  db.prepare(
    `INSERT INTO links (from_node, to_node, kind, weight, created_at, last_used_at, source_wake) VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6)
     ON CONFLICT(from_node, to_node, kind) DO UPDATE SET
       weight = CASE WHEN ?7 = 1 THEN weight + ${STRENGTHEN} * (1 - weight) ELSE weight END, last_used_at = ?5,
       archived = CASE WHEN ?7 = 1 THEN 0 ELSE archived END, archived_at = CASE WHEN ?7 = 1 THEN NULL ELSE archived_at END`,
  ).run(l.from, l.to, l.kind, l.weight ?? LINK_WEIGHT, l.at, l.wakeId, l.strengthen ? 1 : 0);
}

export function insertRevision(
  db: DatabaseSync,
  r: { nodeId: number; after: string; why: string; at: number; wakeId: number; from?: number[] },
): void {
  const cur = db.prepare("SELECT text FROM nodes WHERE id = ?").get(r.nodeId) as Row;
  db.prepare("UPDATE nodes SET text = ? WHERE id = ?").run(r.after, r.nodeId);
  db.prepare("INSERT INTO revisions (node_id, before, after, why, at, source_wake) VALUES (?, ?, ?, ?, ?, ?)").run(
    r.nodeId,
    cur.text,
    r.after,
    r.why,
    r.at,
    r.wakeId,
  );
  const st = db.prepare("INSERT OR IGNORE INTO derived_from (node_id, from_node, source_wake) VALUES (?, ?, ?)");
  for (const f of r.from ?? []) st.run(r.nodeId, f, r.wakeId);
  addChange(db, { at: r.at, wakeId: r.wakeId, subject: "node", subjectId: String(r.nodeId), action: "revised" });
}

function wake(r: Row): Wake {
  return {
    id: r.id,
    kind: r.kind ?? "wake",
    reason: r.reason,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    status: r.status,
    model: r.model ?? "",
    pays: r.pays ?? null,
    costUsd: r.cost_usd,
    weekDelta: r.week_delta ?? 0,
    note: r.note,
    nextWakeAt: r.next_wake_at,
    deepNext: r.deep_next === 1,
  };
}

function step(r: Row): Step {
  return { id: r.id, goalId: r.goal_id, text: r.text, status: r.status, createdAt: r.created_at, doneAt: r.done_at ?? null, doneWake: r.done_wake ?? null };
}

function goal(r: Row): Goal {
  return { id: r.id, text: r.text, reason: r.reason, status: r.status, notes: r.notes };
}

export class Brain {
  readonly db: DatabaseSync;
  private clock: Clock;
  private journal: Journal;

  constructor(db: DatabaseSync, clock: Clock, journal: Journal) {
    this.db = db;
    this.clock = clock;
    this.journal = journal;
  }

  remember(m: { kind: NodeKind; text: string; valence?: number }, wakeId: number): Memory {
    const id = insertNode(this.db, {
      kind: m.kind,
      text: m.text,
      strength: NEW_STRENGTH,
      valence: clamp(m.valence ?? 0, -1, 1),
      at: this.clock.now(),
      wakeId,
    });
    const mem = memory(this.db.prepare("SELECT * FROM nodes WHERE id = ?").get(id) as Row);
    this.use(wakeId, [mem.id]);
    this.journal.write("memory-added", wakeId, { id: mem.id, kind: mem.kind, text: mem.text, valence: mem.valence });
    return mem;
  }

  use(wakeId: number, nodeIds: number[]): void {
    const st = this.db.prepare("INSERT OR IGNORE INTO wake_uses (wake_id, node_id, at) VALUES (?, ?, ?)");
    const now = this.clock.now();
    for (const id of nodeIds) st.run(wakeId, id, now);
  }

  /** `told`: what stands beside the memories anyway, its last note. Of notes that say the same, that one or else the best is
   *  enough, so the others leave their place to something else. */
  recall(cue: string, opts: { limit?: number; wakeId?: number; restoreMatch?: number; told?: string } = {}): Memory[] {
    const tokens = cue.match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
    if (tokens.length === 0) return [];
    const query = tokens.map((t) => `"${t}"`).join(" OR ");
    const now = this.clock.now();
    const moodValence = this.mood().valence;
    const restoreMatch = opts.restoreMatch ?? 0.75;
    const cueWords = new Set(tokens.map(fold));

    const hits = this.db
      .prepare(
        `SELECT n.*, -bm25(nodes_fts) AS rel FROM nodes_fts JOIN nodes n ON n.id = nodes_fts.rowid
         WHERE nodes_fts MATCH ? ORDER BY rel DESC LIMIT ?`,
      )
      .all(query, FTS_CANDIDATES) as Row[];
    if (hits.length === 0) return [];
    const best = Math.max(...hits.map((h) => h.rel)) || 1;

    const scored = new Map<number, { row: Row; score: number }>();
    const seeds: number[] = [];
    let restored = 0;
    for (const h of hits) {
      if (h.archived === 1) {
        const found = new Set(words(h.text).filter((w) => cueWords.has(w))).size;
        if (restored >= MAX_RESTORED || h.rel / best < restoreMatch || found < 2) continue;
        h.strength = Math.max(h.strength, RESTORED_STRENGTH);
        restored++;
      }
      const days = (now - (h.last_used_at ?? h.created_at)) / DAY;
      const score =
        (h.rel / best) * h.strength * 0.5 ** (Math.max(0, days) / 14) * (1 + 0.2 * moodValence * h.valence);
      scored.set(h.id, { row: h, score });
      seeds.push(h.id);
    }

    const neighbours = this.db.prepare(
      `SELECT n.*, l.weight AS w FROM links l JOIN nodes n ON n.id = CASE WHEN l.from_node = ?1 THEN l.to_node ELSE l.from_node END
       WHERE (l.from_node = ?1 OR l.to_node = ?1) AND l.archived = 0 AND n.archived = 0
       ORDER BY l.weight DESC LIMIT ${NEIGHBOURS}`,
    );
    let frontier = seeds;
    for (let hop = 0; hop < HOPS; hop++) {
      const next: number[] = [];
      for (const pid of frontier) {
        const parent = scored.get(pid)!;
        for (const n of neighbours.all(pid) as Row[]) {
          const score = parent.score * n.w * 0.5;
          const have = scored.get(n.id);
          if (score > (have?.score ?? 0)) {
            scored.set(n.id, { row: n, score });
            next.push(n.id);
          }
        }
      }
      frontier = next;
    }

    const limit = opts.limit ?? 5, top: { row: Row; score: number }[] = [];
    let read: { row: Row; score: number } | undefined;
    const notes = opts.told === undefined ? null : [new Set(words(opts.told))];
    for (const t of [...scored.values()].sort((a, b) => b.score - a.score)) {
      if (top.length >= limit) break;
      if (notes && t.row.kind === "episode") {
        const has = new Set(words(t.row.text));
        const as = notes.findIndex((n) => alike(n, has));
        // the last note itself is read with this wake as well, only not twice
        if (as === 0) read ??= t;
        if (as >= 0) continue;
        notes.push(has);
      }
      top.push(t);
    }
    const touch = this.db.prepare(
      "UPDATE nodes SET strength = strength + 0.1 * (1 - strength), last_used_at = ? WHERE id = ? RETURNING *",
    );
    const own = !this.db.isTransaction;
    if (own) this.db.exec("BEGIN");
    let out: Memory[];
    try {
      out = (read ? [...top, read] : top).map((t) => {
        if (t.row.archived === 1) {
          // only an archived memory that is really returned comes back
          this.db.prepare("UPDATE nodes SET archived = 0, archived_at = NULL, strength = ? WHERE id = ?").run(t.row.strength, t.row.id);
          addChange(this.db, { at: now, wakeId: opts.wakeId ?? null, subject: "node", subjectId: String(t.row.id), action: "restored" });
        }
        return memory(touch.get(now, t.row.id) as Row);
      });
      if (own) this.db.exec("COMMIT");
    } catch (e) {
      if (own) this.db.exec("ROLLBACK");
      throw e;
    }
    if (opts.wakeId !== undefined) this.use(opts.wakeId, out.map((m) => m.id));
    if (read) out.pop();
    this.journal.write("memory-recalled", opts.wakeId ?? null, { cue, ids: out.map((m) => m.id) });
    return out;
  }

  link(from: number, to: number, kind: LinkKind, wakeId: number): void {
    upsertLink(this.db, { from, to, kind, at: this.clock.now(), wakeId, strengthen: true });
    this.use(wakeId, [from, to]);
    this.journal.write("link-added", wakeId, { from, to, kind });
  }

  feel(m: { valence: number; arousal: number; word: string; cause: string; towards?: string }, wakeId: number): Mood {
    const valence = clamp(m.valence, -1, 1);
    const arousal = clamp(m.arousal, 0, 1);
    const at = this.clock.now();
    this.db
      .prepare("INSERT INTO mood (at, label, note, valence, arousal, source_wake, towards) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(at, m.word, m.cause, valence, arousal, wakeId, m.towards ?? null);
    const mood = { valence, arousal, word: m.word, cause: m.cause, at, ...(m.towards ? { towards: m.towards } : {}) };
    this.journal.write("mood-changed", wakeId, mood);
    return mood;
  }

  mood(): Mood {
    const now = this.clock.now();
    const r = this.db.prepare("SELECT * FROM mood ORDER BY id DESC LIMIT 1").get() as Row | undefined;
    if (!r) return { valence: 0, arousal: BASE_AROUSAL, word: "new", cause: "", at: now };
    const k = 0.5 ** (Math.max(0, now - r.at) / MOOD_HALF_LIFE);
    return {
      valence: r.valence * k,
      arousal: BASE_AROUSAL + (r.arousal - BASE_AROUSAL) * k,
      word: r.label,
      cause: r.note ?? "",
      at: r.at,
    };
  }

  // the last it felt towards each of the others, newest first, weaker with time
  feelings(): (Mood & { towards: string })[] {
    const now = this.clock.now();
    const rows = this.db.prepare("SELECT * FROM mood WHERE id IN (SELECT max(id) FROM mood WHERE towards IS NOT NULL GROUP BY towards) AND at > ? ORDER BY id DESC").all(now - TIE_LASTS) as Row[];
    return rows.map((r) => ({ valence: r.valence * 0.5 ** (Math.max(0, now - r.at) / TIE_HALF_LIFE), arousal: r.arousal, word: r.label, cause: r.note ?? "", at: r.at, towards: r.towards }));
  }

  setGoal(text: string, reason: string, wakeId: number, steps: string[] = []): Goal {
    const now = this.clock.now();
    const g = goal(
      this.db
        .prepare(
          "INSERT INTO goals (text, reason, status, created_at, updated_at, source_wake) VALUES (?, ?, 'active', ?, ?, ?) RETURNING *",
        )
        .get(text, reason, now, now, wakeId) as Row,
    );
    this.journal.write("goal-set", wakeId, g);
    for (const t of steps) this.addStep(g.id, t, wakeId);
    return g;
  }

  addStep(goalId: number, text: string, wakeId: number): Step {
    if (!this.db.prepare("SELECT 1 FROM goals WHERE id = ?").get(goalId)) throw new Error(`no goal ${goalId}`);
    const now = this.clock.now();
    const s = step(this.db.prepare("INSERT INTO goal_steps (goal_id, text, created_at, source_wake) VALUES (?, ?, ?, ?) RETURNING *").get(goalId, text, now, wakeId) as Row);
    this.db.prepare("UPDATE goals SET updated_at = ? WHERE id = ?").run(now, goalId);
    this.journal.write("step-added", wakeId, s);
    return s;
  }

  // a done step keeps when and in which wake it was done
  setStep(id: number, status: Step["status"], wakeId: number): Step {
    const cur = this.db.prepare("SELECT * FROM goal_steps WHERE id = ?").get(id) as Row | undefined;
    if (!cur) throw new Error(`no step ${id}`);
    const now = this.clock.now();
    const done = status === "done";
    const s = step(this.db.prepare("UPDATE goal_steps SET status = ?, done_at = ?, done_wake = ? WHERE id = ? RETURNING *").get(status, done ? now : null, done ? wakeId : null, id) as Row);
    this.db.prepare("UPDATE goals SET updated_at = ? WHERE id = ?").run(now, cur.goal_id);
    this.journal.write("step-updated", wakeId, { id, status });
    return s;
  }

  steps(goalId: number): Step[] {
    return (this.db.prepare("SELECT * FROM goal_steps WHERE goal_id = ? ORDER BY id").all(goalId) as Row[]).map(step);
  }

  // dropped steps do not count
  progress(goalId: number): { done: number; total: number } {
    const r = this.db.prepare("SELECT COALESCE(SUM(status = 'done'), 0) AS done, COALESCE(SUM(status != 'dropped'), 0) AS total FROM goal_steps WHERE goal_id = ?").get(goalId) as Row;
    return { done: r.done, total: r.total };
  }

  updateGoal(id: number, change: { status?: Goal["status"]; note?: string }, wakeId: number): Goal {
    const cur = this.db.prepare("SELECT * FROM goals WHERE id = ?").get(id) as Row | undefined;
    if (!cur) throw new Error(`no goal ${id}`);
    const notes = change.note ? (cur.notes ? `${cur.notes}\n${change.note}` : change.note) : cur.notes;
    const g = goal(
      this.db
        .prepare("UPDATE goals SET status = ?, notes = ?, updated_at = ? WHERE id = ? RETURNING *")
        .get(change.status ?? cur.status, notes, this.clock.now(), id) as Row,
    );
    this.journal.write("goal-updated", wakeId, { id, change });
    return g;
  }

  goals(status?: Goal["status"]): Goal[] {
    const rows = status
      ? this.db.prepare("SELECT * FROM goals WHERE status = ? ORDER BY id").all(status)
      : this.db.prepare("SELECT * FROM goals ORDER BY id").all();
    return (rows as Row[]).map(goal);
  }

  updateSelf(text: string, wakeId: number): void {
    const r = this.db
      .prepare(
        "INSERT INTO identity (version, text, created_at, source_wake) VALUES ((SELECT COALESCE(MAX(version), 0) + 1 FROM identity), ?, ?, ?) RETURNING version",
      )
      .get(text, this.clock.now(), wakeId) as Row;
    this.journal.write("self-updated", wakeId, { version: r.version, text });
  }

  self(): string | null {
    const r = this.db.prepare("SELECT text FROM identity ORDER BY version DESC LIMIT 1").get() as Row | undefined;
    return r?.text ?? null;
  }

  say(text: string, wakeId: number, x: { files?: ChatFile[]; answers?: number; /** it is a question: what its person can choose from */ ask?: { text: string; file: string | null; /** one of several questions asked at once */ part?: true; suggest?: string; choices?: string[]; many?: true; wants?: "file"; by?: string; connect?: string }[]; /** of a question: what it is about, and what stands still until the answer; or which question these words take back */ brief?: { about?: string; stops?: string; which?: string; /** controls of its own for the question: the id of the page among the files, and how tall it stands */ panel?: string; view?: string; tall?: number } | { settles: number } } = {}): number {
    const { id } = this.db
      .prepare("INSERT INTO messages (direction, text, at, source_wake, files, answers, ask, brief) VALUES ('out', ?, ?, ?, ?, ?, ?, ?) RETURNING id")
      .get(text, this.clock.now(), wakeId, x.files?.length ? JSON.stringify(x.files) : null, x.answers ?? null, x.ask ? JSON.stringify(x.ask) : null, x.brief && Object.keys(x.brief).length ? JSON.stringify(x.brief) : null) as { id: number };
    this.journal.write("said", wakeId, { text, ...(x.files?.length ? { files: x.files.map((f) => f.name) } : {}) });
    return id;
  }

  /** The questions to its person that it has not taken back, the newest first. It is not told here which were answered on their card. */
  asked(most = 20): { id: number; text: string; at: number }[] {
    return this.db
      .prepare("SELECT id, text, at FROM messages q WHERE direction = 'out' AND ask IS NOT NULL AND NOT EXISTS (SELECT 1 FROM messages t WHERE json_extract(t.brief, '$.settles') = q.id) ORDER BY id DESC LIMIT ?")
      .all(most) as { id: number; text: string; at: number }[];
  }

  // its own words in a room, under the number the chat gave them
  saidIn(room: { room: number; name: string }, n: number, text: string, files: ChatFile[], wakeId: number, about: string | null = null): void {
    const now = this.clock.now();
    this.db
      .prepare("INSERT OR IGNORE INTO heard (n, room, room_name, kind, text, about, files, at, read_at, source_wake) VALUES (?, ?, ?, 'mine', ?, ?, ?, ?, ?, ?)")
      .run(n, room.room, room.name, text, about, files.length ? JSON.stringify(files) : null, now, now, wakeId);
    this.journal.write("said", wakeId, { text, room: room.name, ...(files.length ? { files: files.map((f) => f.name) } : {}) });
  }

  receive(text: string, x: Extra = {}): void {
    if (x.n && this.db.prepare("SELECT 1 FROM messages WHERE chat_n = ?").get(x.n)) return; // it has this one
    this.db
      .prepare("INSERT INTO messages (direction, text, at, chat_n, about, files) VALUES ('in', ?, ?, ?, ?, ?)")
      .run(text, this.clock.now(), x.n ?? null, x.about ?? null, x.files?.length ? JSON.stringify(x.files) : null);
    this.journal.write("message-received", null, { text });
  }

  lastReceived(): string | null {
    const r = this.db.prepare("SELECT text FROM messages WHERE direction = 'in' ORDER BY id DESC LIMIT 1").get() as Row | undefined;
    return r?.text ?? null;
  }

  // an event that belongs to no table, such as an account kept by name
  journalWrite(type: string, wakeId: number | null, payload: Record<string, unknown>): void {
    this.journal.write(type, wakeId, payload);
  }

  // line: the words with their number, their files and what they are about, as it is told them
  unread(): { id: number; text: string; at: number; line: string }[] {
    return (this.db.prepare("SELECT id, text, at, chat_n, about, files FROM messages WHERE direction = 'in' AND read_at IS NULL ORDER BY id").all() as Row[])
      .map((r) => ({ id: r.id as number, text: r.text as string, at: r.at as number, line: wordsLine(r.text as string, extraOf(r)) }));
  }

  markRead(ids: number[]): void {
    const st = this.db.prepare("UPDATE messages SET read_at = ? WHERE id = ? AND direction = 'in' AND read_at IS NULL");
    const now = this.clock.now();
    for (const id of ids) if (st.run(now, id).changes > 0) this.journal.write("message-read", null, { id });
  }

  reviseBelief(id: number, text: string, why: string, wakeId: number, from?: number[]): Memory {
    const cur = this.db.prepare("SELECT * FROM nodes WHERE id = ?").get(id) as Row | undefined;
    if (!cur || cur.kind !== "belief" || cur.archived === 1) throw new Error(`memory ${id} is not a belief I can change`);
    this.db.exec("BEGIN");
    try {
      insertRevision(this.db, { nodeId: id, after: text, why, at: this.clock.now(), wakeId, from });
      this.use(wakeId, [id]);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
    this.journal.write("belief-revised", wakeId, { id, before: cur.text, after: text, why });
    return memory(this.db.prepare("SELECT * FROM nodes WHERE id = ?").get(id) as Row);
  }

  startWake(reason: string, model: string, kind: WakeKind = "wake", pays: Pays | null = null): Wake {
    const w = wake(
      this.db
        .prepare("INSERT INTO wakes (reason, started_at, status, model, kind, pays) VALUES (?, ?, 'running', ?, ?, ?) RETURNING *")
        .get(reason, this.clock.now(), model, kind, pays) as Row,
    );
    this.journal.write("wake-start", w.id, { reason, model });
    return w;
  }

  rest(wakeId: number, r: { note: string; nextWakeAt: number; deepNext: boolean; title?: string }): void {
    const title = r.title?.replace(/\s+/g, " ").trim().slice(0, 80) || null;
    this.db
      .prepare("UPDATE wakes SET note = ?, next_wake_at = ?, deep_next = ?, title = ? WHERE id = ?")
      .run(r.note, r.nextWakeAt, r.deepNext ? 1 : 0, title, wakeId);
    this.journal.write("rested", wakeId, r);
  }

  endWake(wakeId: number, r: { status: Wake["status"]; costUsd: number; weekDelta: number; at?: number }): Wake {
    const cur = this.db.prepare("SELECT * FROM wakes WHERE id = ?").get(wakeId) as Row | undefined;
    if (!cur) throw new Error(`no wake ${wakeId}`);
    if (cur.status !== "running") return wake(cur);
    this.db.exec("BEGIN");
    try {
      const w = wake(
        this.db
          .prepare(
            "UPDATE wakes SET status = ?, cost_usd = ?, week_delta = ?, ended_at = ? WHERE id = ? RETURNING *",
          )
          .get(r.status, r.costUsd, r.weekDelta, r.at ?? this.clock.now(), wakeId) as Row,
      );
      if (w.kind === "wake") {
        const note = ownNote(w.note);
        const episode = note ? this.remember({ kind: "episode", text: note }, wakeId).id : null;
        this.wire(wakeId, episode);
      }
      this.db.exec("COMMIT");
      this.journal.write("wake-end", wakeId, { status: r.status, kind: w.kind, costUsd: r.costUsd, weekDelta: r.weekDelta });
      return w;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  // the wake's episode is tied to each memory the wake used; no episode, nothing wired
  private wire(wakeId: number, episode: number | null): void {
    if (episode === null) return;
    const newest = this.db
      .prepare("SELECT node_id FROM wake_uses WHERE wake_id = ? AND node_id IS NOT ? ORDER BY at DESC, rowid DESC LIMIT ?")
      .all(wakeId, episode, WIRED_USES) as Row[];
    const at = this.clock.now();
    for (const r of newest) {
      const [a, b] = [Math.min(episode, r.node_id as number), Math.max(episode, r.node_id as number)];
      upsertLink(this.db, { from: a, to: b, kind: "associated", at, wakeId, strengthen: true });
      addChange(this.db, { at, wakeId, subject: "link", subjectId: `${a}-${b}`, action: "wired" });
    }
  }

  state(key: string): string | null {
    const r = this.db.prepare("SELECT value FROM state WHERE key = ?").get(key) as Row | undefined;
    return r?.value ?? null;
  }

  setState(key: string, value: string): void {
    this.db.prepare("INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
  }

  wakeById(id: number): Wake | null {
    const r = this.db.prepare("SELECT * FROM wakes WHERE id = ?").get(id) as Row | undefined;
    return r ? wake(r) : null;
  }

  costSince(t: number): number {
    const r = this.db.prepare("SELECT COALESCE(SUM(cost_usd), 0) AS c FROM wakes WHERE started_at >= ?").get(t) as Row;
    return r.c;
  }

  // a wake that thought with another model than Claude; the newest are kept, more than five hours can hold
  noteOther(wakeId: number): void {
    const ids: number[] = JSON.parse(this.state(OTHER_WAKES) ?? "[]");
    this.setState(OTHER_WAKES, JSON.stringify([...ids, wakeId].slice(-500)));
  }

  // how long wakes on Claude (not sleeps) ran from t to now, or with `all` every wake and sleep;
  // a running one counts up to now
  runMsSince(t: number, all = false): number {
    const now = this.clock.now();
    const r = this.db
      .prepare("SELECT COALESCE(SUM(MIN(COALESCE(ended_at, ?), ?) - MAX(started_at, ?)), 0) AS ms FROM wakes WHERE (? OR (kind = 'wake' AND id NOT IN (SELECT value FROM json_each(?)))) AND COALESCE(ended_at, ?) > ? AND started_at < ?")
      .get(now, now, t, all ? 1 : 0, this.state(OTHER_WAKES) ?? "[]", now, t, now) as Row;
    return Math.max(0, r.ms);
  }

  // average cost of the last n wakes that had a cost
  avgCost(n: number): number {
    const r = this.db
      .prepare("SELECT COALESCE(AVG(cost_usd), 0) AS c FROM (SELECT cost_usd FROM wakes WHERE cost_usd > 0 ORDER BY id DESC LIMIT ?)")
      .get(n) as Row;
    return r.c;
  }

  lastWakes(n: number, kind?: WakeKind): Wake[] {
    const rows = kind
      ? this.db.prepare("SELECT * FROM wakes WHERE kind = ? ORDER BY id DESC LIMIT ?").all(kind, n)
      : this.db.prepare("SELECT * FROM wakes ORDER BY id DESC LIMIT ?").all(n);
    return (rows as Row[]).map(wake);
  }

  firstWakeAt(): number | null {
    return (this.db.prepare("SELECT MIN(started_at) AS t FROM wakes WHERE kind = 'wake'").get() as Row).t ?? null;
  }

  insertSleep(wakeId: number, at: number): void {
    this.db.prepare("INSERT INTO sleeps (wake_id, started_at) VALUES (?, ?)").run(wakeId, at);
  }

  setSleepDecay(wakeId: number, nodes: number, links: number): void {
    this.db.prepare("UPDATE sleeps SET archived_nodes = ?, archived_links = ? WHERE wake_id = ?").run(nodes, links, wakeId);
  }

  closeSleep(wakeId: number, s: { status: string; at: number; error?: string | null; output?: string | null; applied?: object | null }): void {
    this.db
      .prepare("UPDATE sleeps SET status = ?, ended_at = ?, error = ?, output = ?, applied = ? WHERE wake_id = ?")
      .run(s.status, s.at, s.error ?? null, s.output ?? null, s.applied ? JSON.stringify(s.applied) : null, wakeId);
  }

  // a sleep still running is closed as failed; a closed one is left as it is
  markRunningSleepFailed(wakeId: number, at: number, error: string): void {
    this.db.prepare("UPDATE sleeps SET status = 'failed', ended_at = ?, error = ? WHERE wake_id = ? AND status = 'running'").run(at, error, wakeId);
  }

  // every sleep still running, whatever wake it belongs to (e.g. one left by an older engine)
  markAllRunningSleepsFailed(at: number, error: string): void {
    this.db.prepare("UPDATE sleeps SET status = 'failed', ended_at = ?, error = ? WHERE status = 'running'").run(at, error);
  }

  // what a sleep left behind, for the wake after it
  sleepSummary(wakeId: number): {
    status: string;
    archivedNodes: number;
    merged: number;
    selfRewritten: boolean;
    created: { id: number; text: string }[];
    revised: { id: number; text: string }[];
  } | null {
    const s = this.db.prepare("SELECT status, archived_nodes FROM sleeps WHERE wake_id = ?").get(wakeId) as Row | undefined;
    if (!s) return null;
    const count = (subject: string, action: string) =>
      (this.db.prepare("SELECT COUNT(*) AS n FROM changes WHERE wake_id = ? AND subject = ? AND action = ?").get(wakeId, subject, action) as Row).n as number;
    const created = this.db
      .prepare("SELECT n.id, n.text FROM changes c JOIN nodes n ON n.id = CAST(c.subject_id AS INTEGER) WHERE c.wake_id = ? AND c.subject = 'node' AND c.action = 'created' AND n.kind = 'belief' ORDER BY c.id")
      .all(wakeId) as { id: number; text: string }[];
    const revised = this.db
      .prepare("SELECT DISTINCT n.id, n.text FROM revisions r JOIN nodes n ON n.id = r.node_id WHERE r.source_wake = ? ORDER BY r.id")
      .all(wakeId) as { id: number; text: string }[];
    return { status: s.status, archivedNodes: s.archived_nodes, merged: count("node", "merged"), selfRewritten: count("identity", "rewritten") > 0, created, revised };
  }

  lastSleep(): Wake | null {
    return this.lastWakes(1, "sleep")[0] ?? null;
  }

  wakesSince(t: number, kind: WakeKind): number {
    const r = this.db.prepare("SELECT COUNT(*) AS n FROM wakes WHERE kind = ? AND started_at >= ?").get(kind, t) as Row;
    return r.n;
  }

  openWake(): Wake | null {
    const r = this.db.prepare("SELECT * FROM wakes WHERE status = 'running' ORDER BY id DESC LIMIT 1").get() as
      | Row
      | undefined;
    return r ? wake(r) : null;
  }
}
