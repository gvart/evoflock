import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Clock } from "./clock.ts";

// Ordered; migrations[i] upgrades user_version i to i+1.
const migrations: string[] = [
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
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    importance REAL NOT NULL DEFAULT 0.5,
    created_at INTEGER NOT NULL,
    updated_at INTEGER,
    last_accessed_at INTEGER,
    access_count INTEGER NOT NULL DEFAULT 0,
    archived INTEGER NOT NULL DEFAULT 0,
    source_wake INTEGER REFERENCES wakes(id)
  );
  CREATE INDEX nodes_kind ON nodes(kind, archived);
  CREATE INDEX nodes_source_wake ON nodes(source_wake);
  CREATE VIRTUAL TABLE nodes_fts USING fts5(title, body, content='nodes', content_rowid='id');
  CREATE TRIGGER nodes_ai AFTER INSERT ON nodes BEGIN
    INSERT INTO nodes_fts(rowid, title, body) VALUES (new.id, new.title, new.body);
  END;
  CREATE TRIGGER nodes_ad AFTER DELETE ON nodes BEGIN
    INSERT INTO nodes_fts(nodes_fts, rowid, title, body) VALUES ('delete', old.id, old.title, old.body);
  END;
  CREATE TRIGGER nodes_au AFTER UPDATE ON nodes BEGIN
    INSERT INTO nodes_fts(nodes_fts, rowid, title, body) VALUES ('delete', old.id, old.title, old.body);
    INSERT INTO nodes_fts(rowid, title, body) VALUES (new.id, new.title, new.body);
  END;
  CREATE TABLE links (
    id INTEGER PRIMARY KEY,
    from_id INTEGER NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
    to_id INTEGER NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'related',
    weight REAL NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    source_wake INTEGER REFERENCES wakes(id),
    UNIQUE (from_id, to_id, kind)
  );
  CREATE INDEX links_to ON links(to_id);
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
