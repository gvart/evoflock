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
export type Mood = { valence: number; arousal: number; word: string; cause: string; at: number };
export type Goal = { id: number; text: string; reason: string; status: "active" | "done" | "dropped"; notes: string };
export type Wake = {
  id: number;
  reason: string;
  startedAt: number;
  endedAt: number | null;
  status: "running" | "rested" | "unfinished" | "interrupted" | "limit" | "error";
  model: string;
  costUsd: number;
  weekDelta: number;
  note: string | null;
  nextWakeAt: number | null;
  deepNext: boolean;
};

// written by the engine when a wake ends without rest: kept on the wake row, never a memory
export const MINIMAL_NOTE = "I stopped without resting.";

const NEW_STRENGTH = 0.5;
const LINK_WEIGHT = 0.3;
const DAY = 86_400_000;
const MOOD_HALF_LIFE = 12 * 3_600_000;
const BASE_AROUSAL = 0.3;
const FTS_CANDIDATES = 200;
const NEIGHBOURS = 20;
const HOPS = 2;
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

function wake(r: Row): Wake {
  return {
    id: r.id,
    reason: r.reason,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    status: r.status,
    model: r.model ?? "",
    costUsd: r.cost_usd,
    weekDelta: r.week_delta ?? 0,
    note: r.note,
    nextWakeAt: r.next_wake_at,
    deepNext: r.deep_next === 1,
  };
}

function goal(r: Row): Goal {
  return { id: r.id, text: r.text, reason: r.reason, status: r.status, notes: r.notes };
}

export class Brain {
  private db: DatabaseSync;
  private clock: Clock;
  private journal: Journal;

  constructor(db: DatabaseSync, clock: Clock, journal: Journal) {
    this.db = db;
    this.clock = clock;
    this.journal = journal;
  }

  remember(m: { kind: NodeKind; text: string; valence?: number }, wakeId: number): Memory {
    const r = this.db
      .prepare(
        "INSERT INTO nodes (kind, text, created_at, strength, valence, source_wake) VALUES (?, ?, ?, ?, ?, ?) RETURNING *",
      )
      .get(m.kind, m.text, this.clock.now(), NEW_STRENGTH, clamp(m.valence ?? 0, -1, 1), wakeId) as Row;
    const mem = memory(r);
    this.use(wakeId, [mem.id]);
    this.journal.write("memory-added", wakeId, { id: mem.id, kind: mem.kind, text: mem.text, valence: mem.valence });
    return mem;
  }

  use(wakeId: number, nodeIds: number[]): void {
    const st = this.db.prepare("INSERT OR IGNORE INTO wake_uses (wake_id, node_id, at) VALUES (?, ?, ?)");
    const now = this.clock.now();
    for (const id of nodeIds) st.run(wakeId, id, now);
  }

  recall(cue: string, opts: { limit?: number; wakeId?: number; restoreMatch?: number } = {}): Memory[] {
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

    const top = [...scored.values()].sort((a, b) => b.score - a.score).slice(0, opts.limit ?? 5);
    const touch = this.db.prepare(
      "UPDATE nodes SET strength = strength + 0.1 * (1 - strength), last_used_at = ? WHERE id = ? RETURNING *",
    );
    const own = !this.db.isTransaction;
    if (own) this.db.exec("BEGIN");
    let out: Memory[];
    try {
      out = top.map((t) => {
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
    this.journal.write("memory-recalled", opts.wakeId ?? null, { cue, ids: out.map((m) => m.id) });
    return out;
  }

  link(from: number, to: number, kind: LinkKind, wakeId: number): void {
    this.db
      .prepare(
        "INSERT OR IGNORE INTO links (from_node, to_node, kind, weight, source_wake) VALUES (?, ?, ?, ?, ?)",
      )
      .run(from, to, kind, LINK_WEIGHT, wakeId);
    this.use(wakeId, [from, to]);
    this.journal.write("link-added", wakeId, { from, to, kind });
  }

  feel(m: { valence: number; arousal: number; word: string; cause: string }, wakeId: number): Mood {
    const valence = clamp(m.valence, -1, 1);
    const arousal = clamp(m.arousal, 0, 1);
    const at = this.clock.now();
    this.db
      .prepare("INSERT INTO mood (at, label, note, valence, arousal, source_wake) VALUES (?, ?, ?, ?, ?, ?)")
      .run(at, m.word, m.cause, valence, arousal, wakeId);
    const mood = { valence, arousal, word: m.word, cause: m.cause, at };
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

  setGoal(text: string, reason: string, wakeId: number): Goal {
    const now = this.clock.now();
    const g = goal(
      this.db
        .prepare(
          "INSERT INTO goals (text, reason, status, created_at, updated_at, source_wake) VALUES (?, ?, 'active', ?, ?, ?) RETURNING *",
        )
        .get(text, reason, now, now, wakeId) as Row,
    );
    this.journal.write("goal-set", wakeId, g);
    return g;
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

  say(text: string, wakeId: number): void {
    this.db
      .prepare("INSERT INTO messages (direction, text, at, source_wake) VALUES ('out', ?, ?, ?)")
      .run(text, this.clock.now(), wakeId);
    this.journal.write("said", wakeId, { text });
  }

  receive(text: string): void {
    this.db.prepare("INSERT INTO messages (direction, text, at) VALUES ('in', ?, ?)").run(text, this.clock.now());
    this.journal.write("message-received", null, { text });
  }

  lastReceived(): string | null {
    const r = this.db.prepare("SELECT text FROM messages WHERE direction = 'in' ORDER BY id DESC LIMIT 1").get() as Row | undefined;
    return r?.text ?? null;
  }

  unread(): { id: number; text: string; at: number }[] {
    return this.db
      .prepare("SELECT id, text, at FROM messages WHERE direction = 'in' AND read_at IS NULL ORDER BY id")
      .all() as { id: number; text: string; at: number }[];
  }

  markRead(ids: number[]): void {
    const st = this.db.prepare("UPDATE messages SET read_at = ? WHERE id = ? AND direction = 'in' AND read_at IS NULL");
    const now = this.clock.now();
    for (const id of ids) st.run(now, id);
    this.journal.write("messages-read", null, { ids });
  }

  startWake(reason: string, model: string): Wake {
    const w = wake(
      this.db
        .prepare("INSERT INTO wakes (reason, started_at, status, model) VALUES (?, ?, 'running', ?) RETURNING *")
        .get(reason, this.clock.now(), model) as Row,
    );
    this.journal.write("wake-start", w.id, { reason, model });
    return w;
  }

  rest(wakeId: number, r: { note: string; nextWakeAt: number; deepNext: boolean }): void {
    this.db
      .prepare("UPDATE wakes SET note = ?, next_wake_at = ?, deep_next = ? WHERE id = ?")
      .run(r.note, r.nextWakeAt, r.deepNext ? 1 : 0, wakeId);
    this.journal.write("rested", wakeId, r);
  }

  endWake(wakeId: number, r: { status: Wake["status"]; costUsd: number; weekDelta: number }): Wake {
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
          .get(r.status, r.costUsd, r.weekDelta, this.clock.now(), wakeId) as Row,
      );
      if (w.note && w.note !== MINIMAL_NOTE) this.remember({ kind: "episode", text: w.note }, wakeId);
      this.db.exec("COMMIT");
      this.journal.write("wake-end", wakeId, { status: r.status, costUsd: r.costUsd, weekDelta: r.weekDelta });
      return w;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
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

  // average cost of the last n wakes that had a cost
  avgCost(n: number): number {
    const r = this.db
      .prepare("SELECT COALESCE(AVG(cost_usd), 0) AS c FROM (SELECT cost_usd FROM wakes WHERE cost_usd > 0 ORDER BY id DESC LIMIT ?)")
      .get(n) as Row;
    return r.c;
  }

  lastWakes(n: number): Wake[] {
    return (this.db.prepare("SELECT * FROM wakes ORDER BY id DESC LIMIT ?").all(n) as Row[]).map(wake);
  }

  openWake(): Wake | null {
    const r = this.db.prepare("SELECT * FROM wakes WHERE status = 'running' ORDER BY id DESC LIMIT 1").get() as
      | Row
      | undefined;
    return r ? wake(r) : null;
  }
}
