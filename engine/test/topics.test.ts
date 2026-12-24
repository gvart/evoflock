import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fakeClock } from "../src/clock.ts";
import { openBrainDb } from "../src/db.ts";
import { openJournal } from "../src/journal.ts";
import { Brain } from "../src/brain.ts";
import { loadConfig } from "../src/config.ts";
import { applySleep, gatherMaterial, parseSleep, sleepPrompt } from "../src/sleep.ts";
import { MAX_TOPICS } from "../src/topics.ts";

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 11, 24);

function world() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "topics-"));
  const clock = fakeClock(T0);
  const brain = new Brain(openBrainDb(dir, clock), clock, openJournal(dir, clock));
  const c = { ...loadConfig(dir, {}), timeZone: "UTC" };
  const day = brain.startWake("curiosity", "m").id;
  const saw = (text: string, kind: "episode" | "belief" = "episode") => brain.remember({ kind, text }, day).id;
  const sleep = (reply: (m: ReturnType<typeof gatherMaterial>) => object) => {
    clock.advance(HOUR);
    const m = gatherMaterial(brain.db, c);
    const id = brain.startWake("sleep", "m", "sleep").id;
    brain.insertSleep(id, clock.now());
    const p = parseSleep(JSON.stringify(reply(m)), m);
    assert.ok(p.ok, p.ok ? "" : p.error);
    const applied = applySleep(brain.db, clock.now(), id, p.changes);
    brain.closeSleep(id, { status: "applied", at: clock.now(), applied });
    return { m, p, applied };
  };
  const topicOf = (id: number) => (brain.db.prepare("SELECT t.name FROM nodes n LEFT JOIN topics t ON t.id = n.topic WHERE n.id = ?").get(id) as { name: string | null }).name;
  const places = () => (brain.db.prepare("SELECT name, place FROM topics ORDER BY place").all() as { name: string; place: number }[]).map((t) => `${t.place} ${t.name}`);
  return { brain, c, saw, sleep, topicOf, places };
}

test("a sleep sorts what has no topic, and what comes of it goes where most of its sources are", () => {
  const w = world();
  const [a, b, d] = [w.saw("a robin at the feeder"), w.saw("two robins at the feeder"), w.saw("the clock runs late")];
  const { m, applied } = w.sleep(() => ({
    merges: [{ episodes: [a, b], text: "robins come to the feeder" }],
    beliefs: [{ text: "clocks drift", from: [d] }],
    topics: [{ name: "Birds", ids: [a, b] }, { name: "Clocks", ids: [String(d), 999] }],
  }));
  assert.match(sleepPrompt(m), /you have none yet/);
  assert.match(sleepPrompt(m), /"self":null,"nature":null,"voice":null,"topics":\[\]\}$/);
  assert.equal(applied.topics, 5);
  assert.deepEqual(w.places(), ["0 Birds", "1 Clocks"]);
  const by = (text: string) => (w.brain.db.prepare("SELECT id FROM nodes WHERE text = ?").get(text) as { id: number }).id;
  assert.deepEqual([w.topicOf(by("robins come to the feeder")), w.topicOf(by("clocks drift")), w.topicOf(d)], ["Birds", "Clocks", "Clocks"]);
});

test("nothing is asked when all is sorted; memories from before are sorted some at a time, one topic each", () => {
  const w = world();
  for (let i = 0; i < 100; i++) w.saw(`old thing ${i}`, "belief");
  const first = w.sleep((m) => ({ topics: [{ name: "Things", ids: [...m.sort!.without, ...m.sort!.older.map((o) => o.id)] }, { name: "Again", ids: m.sort!.without }] }));
  assert.deepEqual([first.m.sort!.without.length, first.m.sort!.older.length, first.applied.topics], [20, 40, 60]);
  assert.deepEqual(w.places(), ["0 Things"], "a memory is in the first topic that names it, and an empty one is not made");
  for (let i = 0; i < 2; i++) w.sleep((m) => ({ topics: [{ name: "THINGS", ids: [...m.sort!.without, ...m.sort!.older.map((o) => o.id)] }] }));
  assert.doesNotMatch(sleepPrompt(gatherMaterial(w.brain.db, w.c)), /topic/);
});

test("never more than seven; one keeps its place under a new name; one whose memories all faded gives way", () => {
  const w = world();
  const ids = Array.from({ length: MAX_TOPICS + 1 }, (_, i) => w.saw(`thing ${i}`));
  w.sleep(() => ({ topics: ids.map((id, i) => ({ name: `T${i}`, ids: [id] })) }));
  assert.equal(w.places().length, MAX_TOPICS);
  assert.equal(w.topicOf(ids[7]!), null);
  const next = w.sleep(() => ({ topics: [{ name: "Wide", was: "t2", ids: [ids[7]] }, { name: "T0", was: "T1", ids: [] }] }));
  assert.match(sleepPrompt(next.m), /you have all seven/);
  assert.equal(w.topicOf(ids[7]!), "Wide");
  assert.deepEqual(w.places(), ["0 T0", "1 T1", "2 Wide", "3 T3", "4 T4", "5 T5", "6 T6"], "two topics never get one name");
  w.brain.db.prepare("UPDATE nodes SET archived = 1 WHERE id = ?").run(ids[4]!);
  const late = w.saw("something new");
  w.sleep(() => ({ topics: [{ name: "New", ids: [late] }] }));
  assert.deepEqual([w.places()[4], w.topicOf(ids[4]!)], ["4 New", null]);
});

test("wrong topics are left out with a reason, and the rest of the night stands", () => {
  const w = world();
  const a = w.saw("rain"), b = w.saw("more rain");
  const { p } = w.sleep(() => ({ links: [{ from: a, to: b, kind: "associated" }], topics: [{ name: "x".repeat(25), ids: [a] }, { name: "...", ids: [a] }, { name: "Rain", ids: [a] }, "rain"] }));
  assert.equal(p.ok && p.dropped.length, 3);
  assert.equal(p.ok && p.dropped.some((d) => d.includes("xxx")), false);
  assert.deepEqual([w.topicOf(a), w.topicOf(b)], ["Rain", null]);
  assert.equal(w.sleep(() => ({ topics: "none" })).p.ok, true);
});
