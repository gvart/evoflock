import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fakeClock } from "../src/clock.ts";
import { loadConfig } from "../src/config.ts";
import { migrations, openBrainDb } from "../src/db.ts";
import { openJournal } from "../src/journal.ts";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "aware-"));

test("limits.json overrides config.json, which overrides defaults", () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, "control"));
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ facePort: 8000, weeklyShare: 0.3 }));
  fs.writeFileSync(path.join(dir, "control", "limits.json"), JSON.stringify({ weeklyShare: 0.7 }));
  const c = loadConfig(dir, {});
  assert.equal(c.facePort, 8000);
  assert.equal(c.weeklyShare, 0.7);
  assert.deepEqual(c.models, { routine: "opus", deep: "opus" });
});

test("unknown or invalid config values fall back to defaults", () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ weeklyShare: "lots", bogus: 1, facePort: -5 }));
  const c = loadConfig(dir, {});
  assert.equal(c.weeklyShare, 0.5);
  assert.equal(c.facePort, 7070);
  assert.equal("bogus" in c, false);
  fs.writeFileSync(path.join(dir, "config.json"), "{not json");
  assert.equal(loadConfig(dir, {}).weeklyShare, 0.5);
});

test("migrating an existing brain copies it first", () => {
  const dir = tmp();
  const old = new DatabaseSync(path.join(dir, "brain.db"));
  old.exec("CREATE TABLE t (x TEXT); INSERT INTO t VALUES ('kept')");
  old.close();
  const db = openBrainDb(dir, fakeClock(0));
  assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, 10);
  db.close();
  const copy = new DatabaseSync(path.join(dir, "backups", "pre-migration-0.db"));
  assert.equal((copy.prepare("SELECT x FROM t").get() as { x: string }).x, "kept");
  copy.close();
});

test("a fresh brain is migrated without a copy, and reopening makes none", () => {
  const dir = tmp();
  openBrainDb(dir, fakeClock(0)).close();
  assert.equal(fs.existsSync(path.join(dir, "backups")), false);
  const db = openBrainDb(dir, fakeClock(0));
  assert.equal(fs.existsSync(path.join(dir, "backups")), false);
  db.prepare("INSERT INTO nodes (kind, text, created_at, source_wake) VALUES ('episode','hello world',1,NULL)").run();
  assert.equal(db.prepare("SELECT count(*) c FROM nodes_fts WHERE nodes_fts MATCH 'world'").get()?.c, 1);
  db.close();
});

test("journal writes one JSON line with at, wakeId, type, payload", () => {
  const dir = tmp();
  const clock = fakeClock(Date.UTC(2026, 11, 20, 23, 59));
  const j = openJournal(dir, clock);
  j.write("wake.start", 3, { a: 1 });
  clock.advance(120_000);
  j.write("note", null, "x");
  const l1 = fs.readFileSync(path.join(dir, "journal", "2026-12-20.jsonl"), "utf8").trim().split("\n");
  assert.equal(l1.length, 1);
  assert.deepEqual(JSON.parse(l1[0]!), { at: Date.UTC(2026, 11, 20, 23, 59), wakeId: 3, type: "wake.start", payload: { a: 1 } });
  const l2 = fs.readFileSync(path.join(dir, "journal", "2026-12-21.jsonl"), "utf8").trim();
  assert.deepEqual(JSON.parse(l2), { at: Date.UTC(2026, 11, 21, 0, 1), wakeId: null, type: "note", payload: "x" });
});

test("defaults are exactly the spec values", () => {
  const dir = tmp();
  assert.deepEqual(loadConfig(dir, {}), {
    dataDir: dir,
    homeDir: path.join(os.homedir(), "home"),
    facePort: 7070,
    faceDir: path.join(os.homedir(), "face"),
    accountsFile: path.join(os.homedir(), "accounts.json"),
    wakeLimitMs: 60 * 60_000,
    defaultIntervalMs: 90 * 60_000,
    minIntervalMs: 5 * 60_000,
    maxIntervalMs: 24 * 3_600_000,
    weeklyShare: 0.5,
    fiveHourShare: 1,
    fiveHourReserve: 0.7,
    weeklyReserve: 0.85,
    utilizationScale: null,
    models: { routine: "opus", deep: "opus" },
    nodeHalfLifeMs: 10 * 86_400_000,
    linkHalfLifeMs: 10 * 86_400_000,
    archiveStrength: 0.1,
    archiveWeight: 0.05,
    restoreMatch: 0.75,
    sleepAfterMs: 20 * 3_600_000,
    sleepLowEnergyAfterMs: 14 * 3_600_000,
    sleepLatestMs: 28 * 3_600_000,
    sleepMs: 6 * 3_600_000,
    sleepLowEnergyMs: 9 * 3_600_000,
    lowEnergy: 20,
    nightStartHour: 22,
    nightEndHour: 6,
    timeZone: null,
    schedule: [{ start: "00:00", end: "00:00", maxWakeMinutes: 60, maxRestMinutes: null }],
    onCall: false,
  });
});

test("the working folder is never inside the data folder", () => {
  const c = loadConfig(tmp(), {});
  const rel = path.relative(c.dataDir, c.homeDir);
  assert.ok(rel.startsWith("..") || path.isAbsolute(rel), `${c.homeDir} is inside ${c.dataDir}`);
});

test("schema enforces node kinds and ranges, links use from_node/to_node", () => {
  const db = openBrainDb(tmp(), fakeClock(0));
  assert.throws(() => db.exec("INSERT INTO nodes (kind,text,created_at) VALUES ('note','x',1)"));
  assert.throws(() => db.exec("INSERT INTO nodes (kind,text,created_at,strength) VALUES ('belief','x',1,2)"));
  db.exec("INSERT INTO nodes (kind,text,created_at) VALUES ('belief','a',1),('self','b',1)");
  db.exec("INSERT INTO links (from_node,to_node,kind) VALUES (1,2,'part-of')");
  assert.equal((db.prepare("SELECT weight w FROM links").get() as { w: number }).w, 0.3);
  assert.throws(() => db.exec("INSERT INTO links (from_node,to_node,kind) VALUES (1,2,'bogus')"));
  assert.throws(() => db.exec("INSERT INTO links (from_node,to_node,kind) VALUES (1,2,'part-of')"));
  db.close();
});

const uv = (db: DatabaseSync) => (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
const count = (db: DatabaseSync, t: string) => (db.prepare(`SELECT count(*) c FROM ${t}`).get() as { c: number }).c;
const TABLES = ["wakes", "nodes", "links", "mood", "goals", "identity", "messages", "state"];

function stage1Rows(db: DatabaseSync) {
  db.exec("INSERT INTO wakes (reason, started_at, status, model) VALUES ('first', 1, 'running', 'sonnet')");
  db.exec("INSERT INTO nodes (kind, text, created_at, strength, valence, source_wake) VALUES ('episode','a',1,0.5,0,1),('belief','b',2,0.5,0,1)");
  db.exec("INSERT OR IGNORE INTO links (from_node, to_node, kind, weight, source_wake) VALUES (1,2,'associated',0.3,1)");
  db.exec("INSERT INTO mood (at, label, note, valence, arousal, source_wake) VALUES (1,'calm','n',0,0.3,1)");
  db.exec("INSERT INTO goals (text, created_at) VALUES ('g',1)");
  db.exec("INSERT INTO identity (version, text, created_at, source_wake) VALUES ((SELECT COALESCE(MAX(version), 0) + 1 FROM identity), 'me', 1, 1)");
  db.exec("INSERT INTO messages (direction, text, at) VALUES ('in','hi',1)");
  db.exec("INSERT INTO state (key, value) VALUES ('k','v')");
}

test("a stage-1 brain with data migrates to v3 and keeps every row", () => {
  const dir = tmp();
  const old = new DatabaseSync(path.join(dir, "brain.db"));
  old.exec("PRAGMA foreign_keys = ON");
  for (const [i, m] of migrations.slice(0, 2).entries()) {
    old.exec(m);
    old.exec(`PRAGMA user_version = ${i + 1}`);
  }
  stage1Rows(old);
  const before = TABLES.map((t) => count(old, t));
  old.close();
  const db = openBrainDb(dir, fakeClock(0));
  assert.equal(uv(db), migrations.length);
  assert.deepEqual(TABLES.map((t) => count(db, t)), before);
  assert.ok(before.every((n) => n > 0));
  assert.equal((db.prepare("SELECT kind FROM wakes").get() as { kind: string }).kind, "wake");
  db.close();
  const copy = new DatabaseSync(path.join(dir, "backups", "pre-migration-2.db"));
  assert.deepEqual(TABLES.map((t) => count(copy, t)), before);
  copy.close();
});

test("stage 1 writes still work on a v3 brain", () => {
  const db = openBrainDb(tmp(), fakeClock(0));
  assert.doesNotThrow(() => stage1Rows(db));
  const l = db.prepare("SELECT created_at, archived FROM links").get() as { created_at: number | null; archived: number };
  assert.equal(l.created_at, null);
  assert.equal(l.archived, 0);
  db.close();
});

test("memory and sleep config fall back to defaults when invalid", () => {
  const dir = tmp();
  fs.writeFileSync(
    path.join(dir, "config.json"),
    JSON.stringify({ nodeHalfLifeMs: -1, timeZone: 5, nightStartHour: 24, sleepMs: "long", archiveStrength: 2, lowEnergy: 30 }),
  );
  const c = loadConfig(dir, {});
  assert.equal(c.nodeHalfLifeMs, 10 * 86_400_000);
  assert.equal(c.timeZone, null);
  assert.equal(c.nightStartHour, 22);
  assert.equal(c.sleepMs, 6 * 3_600_000);
  assert.equal(c.archiveStrength, 0.1);
  assert.equal(c.lowEnergy, 30);
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ timeZone: "UTC", nightEndHour: 7 }));
  const d = loadConfig(dir, {});
  assert.equal(d.timeZone, "UTC");
  assert.equal(d.nightEndHour, 7);
});

test("migrations only add", () => {
  for (const m of migrations.slice(2)) assert.doesNotMatch(m, /\bDROP\b|\bRENAME\b|\bUPDATE\b|\bDELETE\b/i);
});

test("faceDir comes from config.json and never from limits.json", () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, "control"), { recursive: true });
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ faceDir: "/a/face", accountsFile: "/a/acc.json" }));
  fs.writeFileSync(path.join(dir, "control", "limits.json"), JSON.stringify({ faceDir: "/b/face", accountsFile: "/b/acc.json" }));
  const c = loadConfig(dir, {});
  assert.equal(c.faceDir, "/a/face");
  assert.equal(c.accountsFile, "/a/acc.json");
});

test("a v3 brain with goals migrates in place to v4 with goal steps, keeping every row", () => {
  const dir = tmp();
  const old = new DatabaseSync(path.join(dir, "brain.db"));
  old.exec("PRAGMA foreign_keys = ON");
  for (const [i, m] of migrations.slice(0, 3).entries()) {
    old.exec(m);
    old.exec(`PRAGMA user_version = ${i + 1}`);
  }
  stage1Rows(old);
  old.prepare("INSERT INTO goals (text, status, created_at, updated_at, reason, notes) VALUES ('Ears', 'active', 5, 6, 'to hear', 'n')").run();
  const before = TABLES.map((t) => count(old, t));
  const goalRows = old.prepare("SELECT * FROM goals ORDER BY id").all();
  old.close();
  const db = openBrainDb(dir, fakeClock(0));
  assert.equal(uv(db), migrations.length);
  assert.deepEqual(TABLES.map((t) => count(db, t)), before);
  assert.deepEqual(db.prepare("SELECT * FROM goals ORDER BY id").all(), goalRows);
  assert.equal(count(db, "goal_steps"), 0);
  db.close();
  const copy = new DatabaseSync(path.join(dir, "backups", "pre-migration-3.db"));
  assert.deepEqual(TABLES.map((t) => count(copy, t)), before);
  copy.close();
});
