import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Clock } from "./clock.ts";

// Ordered; migrations[i] upgrades user_version i to i+1.
export const migrations: string[] = [
  `
  CREATE TABLE wakes (
    id INTEGER PRIMARY KEY,
    reason TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    ended_at INTEGER,
    status TEXT NOT NULL DEFAULT 'running',
    model TEXT,
    cost_usd REAL NOT NULL DEFAULT 0,
    week_delta REAL,
    note TEXT,
    next_wake_at INTEGER,
    deep_next INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE nodes (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('episode','belief','preference','person','project','skill','question','self')),
    text TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_used_at INTEGER,
    strength REAL NOT NULL DEFAULT 0.5 CHECK (strength BETWEEN 0 AND 1),
    valence REAL NOT NULL DEFAULT 0 CHECK (valence BETWEEN -1 AND 1),
    source_wake INTEGER REFERENCES wakes(id),
    archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1))
  );
  CREATE INDEX nodes_kind ON nodes(kind, archived);
  CREATE INDEX nodes_source_wake ON nodes(source_wake);
  CREATE VIRTUAL TABLE nodes_fts USING fts5(text, content='nodes', content_rowid='id');
  CREATE TRIGGER nodes_ai AFTER INSERT ON nodes BEGIN
    INSERT INTO nodes_fts(rowid, text) VALUES (new.id, new.text);
  END;
  CREATE TRIGGER nodes_ad AFTER DELETE ON nodes BEGIN
    INSERT INTO nodes_fts(nodes_fts, rowid, text) VALUES ('delete', old.id, old.text);
  END;
  CREATE TRIGGER nodes_au AFTER UPDATE ON nodes BEGIN
    INSERT INTO nodes_fts(nodes_fts, rowid, text) VALUES ('delete', old.id, old.text);
    INSERT INTO nodes_fts(rowid, text) VALUES (new.id, new.text);
  END;
  CREATE TABLE links (
    from_node INTEGER NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
    to_node INTEGER NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('associated','caused','supports','contradicts','part-of')),
    weight REAL NOT NULL DEFAULT 0.3 CHECK (weight BETWEEN 0 AND 1),
    last_used_at INTEGER,
    source_wake INTEGER REFERENCES wakes(id),
    PRIMARY KEY (from_node, to_node, kind)
  );
  CREATE INDEX links_to ON links(to_node);
  CREATE TABLE mood (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    label TEXT NOT NULL,
    intensity REAL,
    note TEXT,
    source_wake INTEGER REFERENCES wakes(id)
  );
  CREATE INDEX mood_at ON mood(at);
  CREATE TABLE goals (
    id INTEGER PRIMARY KEY,
    text TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    created_at INTEGER NOT NULL,
    updated_at INTEGER,
    source_wake INTEGER REFERENCES wakes(id)
  );
  CREATE INDEX goals_status ON goals(status);
  CREATE TABLE identity (
    version INTEGER PRIMARY KEY,
    text TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    source_wake INTEGER REFERENCES wakes(id)
  );
  CREATE TABLE messages (
    id INTEGER PRIMARY KEY,
    direction TEXT NOT NULL CHECK (direction IN ('in','out')),
    text TEXT NOT NULL,
    at INTEGER NOT NULL,
    read_at INTEGER,
    source_wake INTEGER REFERENCES wakes(id)
  );
  CREATE INDEX messages_unread ON messages(direction, read_at);
  CREATE TABLE state (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  `
  ALTER TABLE goals ADD COLUMN reason TEXT NOT NULL DEFAULT '';
  ALTER TABLE goals ADD COLUMN notes TEXT NOT NULL DEFAULT '';
  ALTER TABLE mood ADD COLUMN valence REAL NOT NULL DEFAULT 0;
  ALTER TABLE mood ADD COLUMN arousal REAL NOT NULL DEFAULT 0.3;
  `,
  `
  ALTER TABLE wakes ADD COLUMN kind TEXT NOT NULL DEFAULT 'wake';
  ALTER TABLE nodes ADD COLUMN archived_at INTEGER;
  ALTER TABLE nodes ADD COLUMN decayed_at INTEGER;
  ALTER TABLE links ADD COLUMN created_at INTEGER;
  ALTER TABLE links ADD COLUMN decayed_at INTEGER;
  ALTER TABLE links ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE links ADD COLUMN archived_at INTEGER;
  CREATE TABLE wake_uses (
    wake_id INTEGER NOT NULL REFERENCES wakes(id),
    node_id INTEGER NOT NULL REFERENCES nodes(id),
    at INTEGER NOT NULL,
    PRIMARY KEY (wake_id, node_id)
  );
  CREATE TABLE derived_from (
    node_id INTEGER NOT NULL REFERENCES nodes(id),
    from_node INTEGER NOT NULL REFERENCES nodes(id),
    source_wake INTEGER REFERENCES wakes(id),
    PRIMARY KEY (node_id, from_node)
  );
  CREATE INDEX derived_from_from ON derived_from(from_node);
  CREATE TABLE revisions (
    id INTEGER PRIMARY KEY,
    node_id INTEGER NOT NULL REFERENCES nodes(id),
    before TEXT NOT NULL,
    after TEXT NOT NULL,
    why TEXT NOT NULL,
    at INTEGER NOT NULL,
    source_wake INTEGER REFERENCES wakes(id)
  );
  CREATE INDEX revisions_node ON revisions(node_id);
  CREATE TABLE changes (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    wake_id INTEGER REFERENCES wakes(id),
    subject TEXT NOT NULL,
    subject_id TEXT NOT NULL,
    action TEXT NOT NULL,
    detail TEXT
  );
  CREATE INDEX changes_subject ON changes(subject, subject_id);
  CREATE TABLE sleeps (
    wake_id INTEGER PRIMARY KEY REFERENCES wakes(id),
    started_at INTEGER NOT NULL,
    ended_at INTEGER,
    status TEXT NOT NULL DEFAULT 'running',
    error TEXT,
    output TEXT,
    applied TEXT,
    archived_nodes INTEGER NOT NULL DEFAULT 0,
    archived_links INTEGER NOT NULL DEFAULT 0
  );
  `,
  `
  CREATE TABLE goal_steps (
    id INTEGER PRIMARY KEY,
    goal_id INTEGER NOT NULL REFERENCES goals(id),
    text TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done','dropped')),
    created_at INTEGER NOT NULL,
    done_at INTEGER,
    done_wake INTEGER REFERENCES wakes(id),
    source_wake INTEGER REFERENCES wakes(id)
  );
  CREATE INDEX goal_steps_goal ON goal_steps(goal_id);
  `,
  `
  ALTER TABLE wakes ADD COLUMN title TEXT;
  `,
  // the chat: what came with a message (its number there, its files), and all that was said in rooms
  `
  ALTER TABLE messages ADD COLUMN chat_n INTEGER;
  ALTER TABLE messages ADD COLUMN about TEXT;
  ALTER TABLE messages ADD COLUMN files TEXT;
  ALTER TABLE messages ADD COLUMN answers INTEGER;
  CREATE TABLE heard (
    id INTEGER PRIMARY KEY,
    n INTEGER NOT NULL UNIQUE,
    room INTEGER,
    room_name TEXT,
    kind TEXT NOT NULL CHECK (kind IN ('person','creature','mine','note')),
    who TEXT,
    text TEXT NOT NULL,
    about TEXT,
    files TEXT,
    ask TEXT,
    at INTEGER NOT NULL,
    read_at INTEGER,
    source_wake INTEGER REFERENCES wakes(id)
  );
  CREATE INDEX heard_unread ON heard(read_at, kind);
  CREATE INDEX heard_room ON heard(room, n);
  `,
  // what a memory is about, and towards whom a mood is
  `
  CREATE TABLE topics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    place INTEGER NOT NULL UNIQUE CHECK (place BETWEEN 0 AND 6),
    created_at INTEGER NOT NULL
  );
  ALTER TABLE nodes ADD COLUMN topic INTEGER REFERENCES topics(id);
  CREATE INDEX nodes_topic ON nodes(topic);
  ALTER TABLE mood ADD COLUMN towards TEXT;
  `,
  // a question to its person that waits for an answer: the answers to choose from, as [{text, file}]
  `
  ALTER TABLE messages ADD COLUMN ask TEXT;
  `,
  // what a wake is paid with: 'plan' (cost_usd is then only what it would have cost with a key), 'money', or 'time'
  // for a model without a price; null before this was kept
  `
  ALTER TABLE wakes ADD COLUMN pays TEXT;
  `,
  // of a question to its person: {about, stops}, what it is about and what can't go on until it is answered; or of words
  // that take a question back: {settles}, the id of that question
  `
  ALTER TABLE messages ADD COLUMN brief TEXT;
  `,
  // of words in a room with others: 'other', its person's words that another one answers; of another creature's words, that
  // they wake this one: 'ask', 'hand' or 'back' (see chat.ts). null: as before, its person's words are for it and no others
  `
  ALTER TABLE heard ADD COLUMN calls TEXT;
  ALTER TABLE heard ADD COLUMN for_whom TEXT;
  `,
];

function userVersion(db: DatabaseSync): number {
  return (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
}

export function openBrainDb(dataDir: string, clock: Clock): DatabaseSync {
  void clock; // reserved: schema defaults never read the wall clock
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, "brain.db");
  const existed = fs.existsSync(file) && fs.statSync(file).size > 0;
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;");

  const from = userVersion(db);
  if (from < migrations.length) {
    if (existed) {
      const backups = path.join(dataDir, "backups");
      fs.mkdirSync(backups, { recursive: true });
      const copy = path.join(backups, `pre-migration-${from}.db`);
      fs.rmSync(copy, { force: true });
      db.prepare("VACUUM INTO ?").run(copy);
    }
    for (let v = from; v < migrations.length; v++) {
      db.exec("BEGIN");
      try {
        db.exec(migrations[v]!);
        db.exec(`PRAGMA user_version = ${v + 1}`);
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    }
  }
  return db;
}
