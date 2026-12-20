import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fakeClock } from "../src/clock.ts";
import { loadConfig } from "../src/config.ts";
import { openBrainDb } from "../src/db.ts";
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
  assert.equal(c.weeklyBudgetUsd, 20);
  assert.deepEqual(c.models, { routine: "sonnet", deep: "opus" });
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
  assert.equal((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version, 2);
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
    wakeLimitMs: 15 * 60_000,
    defaultIntervalMs: 90 * 60_000,
    minIntervalMs: 5 * 60_000,
    maxIntervalMs: 24 * 3_600_000,
    weeklyShare: 0.5,
    fiveHourReserve: 0.7,
    weeklyReserve: 0.85,
    utilizationScale: null,
    weeklyBudgetUsd: 20,
    models: { routine: "sonnet", deep: "opus" },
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
