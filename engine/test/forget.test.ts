import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fakeClock } from "../src/clock.ts";
import { openBrainDb } from "../src/db.ts";
import { openJournal } from "../src/journal.ts";
import { Brain, upsertLink } from "../src/brain.ts";
import { loadConfig } from "../src/config.ts";
import { decay } from "../src/forget.ts";

const DAY = 24 * 3_600_000;
const T0 = Date.UTC(2026, 0, 1);

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "forget-"));
  const clock = fakeClock(T0);
  const db = openBrainDb(dir, clock);
  const brain = new Brain(db, clock, openJournal(dir, clock));
  const wake = brain.startWake("test", "m").id;
  return { db, brain, wake, c: loadConfig(dir, {}) };
}
const node = (db: any, id: number) => db.prepare("SELECT * FROM nodes WHERE id = ?").get(id);

test("one 30-day pass equals 30 daily passes", () => {
  const a = setup();
  const b = setup();
  const x = a.brain.remember({ kind: "belief", text: "alpha" }, a.wake).id;
  const y = b.brain.remember({ kind: "belief", text: "alpha" }, b.wake).id;
  a.db.prepare("UPDATE nodes SET strength = 1").run(); // keep it above the archive line
  b.db.prepare("UPDATE nodes SET strength = 1").run();
  decay(a.db, T0 + 30 * DAY, a.c, a.wake);
  for (let d = 1; d <= 30; d++) decay(b.db, T0 + d * DAY, b.c, b.wake);
  assert.ok(Math.abs(node(a.db, x).strength - node(b.db, y).strength) < 1e-9);
});

test("an untouched memory at 0.5 is archived after 24 days and not after 22", () => {
  const { db, brain, wake, c } = setup();
  const m = brain.remember({ kind: "belief", text: "the moss garden sings softly" }, wake).id;
  const r22 = decay(db, T0 + 22 * DAY, c, wake);
  assert.deepEqual(r22.nodesArchived, []);
  assert.equal(node(db, m).archived, 0);
  const r24 = decay(db, T0 + 24 * DAY, c, wake);
  assert.deepEqual(r24.nodesArchived, [m]);
  assert.equal(node(db, m).archived, 1);
  assert.equal(node(db, m).archived_at, T0 + 24 * DAY);
  assert.ok(node(db, m)); // never deleted
  assert.deepEqual(brain.recall("moss"), []); // one word is not a strong cue
  assert.equal((db.prepare("SELECT count(*) AS n FROM changes WHERE action = 'archived'").get() as any).n, 1);
});

test("a memory used yesterday decays only from yesterday", () => {
  const { db, brain, wake, c } = setup();
  const m = brain.remember({ kind: "belief", text: "alpha" }, wake).id;
  db.prepare("UPDATE nodes SET last_used_at = ? WHERE id = ?").run(T0 + 29 * DAY, m);
  decay(db, T0 + 30 * DAY, c, wake);
  assert.ok(Math.abs(node(db, m).strength - 0.5 * 0.5 ** (1 / 10)) < 1e-9);
});

test("a Stage 1 link without a baseline starts decaying from the first pass", () => {
  const { db, brain, wake, c } = setup();
  const a = brain.remember({ kind: "belief", text: "alpha" }, wake).id;
  const b = brain.remember({ kind: "belief", text: "beta" }, wake).id;
  db.prepare("INSERT INTO links (from_node, to_node, kind, weight) VALUES (?, ?, 'associated', 0.4)").run(a, b);
  const w = () => db.prepare("SELECT * FROM links WHERE from_node = ?").get(a) as any;
  decay(db, T0 + 5 * DAY, c, wake);
  assert.equal(w().weight, 0.4);
  assert.equal(w().decayed_at, T0 + 5 * DAY);
  decay(db, T0 + 15 * DAY, c, wake);
  assert.ok(Math.abs(w().weight - 0.2) < 1e-9);
});

test("a clock that goes backwards decays nothing", () => {
  const { db, brain, wake, c } = setup();
  const m = brain.remember({ kind: "belief", text: "alpha" }, wake).id;
  decay(db, T0 + 10 * DAY, c, wake);
  const before = node(db, m);
  decay(db, T0 + 5 * DAY, c, wake);
  const after = node(db, m);
  assert.equal(after.strength, before.strength);
  assert.equal(after.decayed_at, before.decayed_at);
});

test("archived links no longer carry recall", () => {
  const { db, brain, wake, c } = setup();
  const a = brain.remember({ kind: "belief", text: "the lighthouse blinks" }, wake).id;
  const b = brain.remember({ kind: "episode", text: "yesterday I felt calm" }, wake).id;
  upsertLink(db, { from: a, to: b, kind: "associated", at: T0, wakeId: wake });
  assert.deepEqual(brain.recall("lighthouse").map((x) => x.id), [a, b]);
  db.prepare("UPDATE nodes SET strength = 1, last_used_at = ?").run(T0 + 100 * DAY);
  const r = decay(db, T0 + 100 * DAY, c, wake);
  assert.equal(r.linksArchived, 1);
  assert.deepEqual(brain.recall("lighthouse").map((x) => x.id), [a]);
});

test("strengthening an archived link un-archives it", () => {
  const { db, brain, wake, c } = setup();
  const a = brain.remember({ kind: "belief", text: "alpha" }, wake).id;
  const b = brain.remember({ kind: "belief", text: "beta" }, wake).id;
  upsertLink(db, { from: a, to: b, kind: "associated", at: T0, wakeId: wake });
  decay(db, T0 + 100 * DAY, c, wake);
  const l = () => db.prepare("SELECT * FROM links").get() as any;
  assert.equal(l().archived, 1);
  upsertLink(db, { from: a, to: b, kind: "associated", at: T0 + 101 * DAY, wakeId: wake, strengthen: true });
  assert.equal(l().archived, 0);
  assert.equal(l().archived_at, null);
});
