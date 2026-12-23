import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fakeClock } from "../src/clock.ts";
import { openBrainDb } from "../src/db.ts";
import { openJournal } from "../src/journal.ts";
import { Brain } from "../src/brain.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "brain-"));
  const clock = fakeClock(Date.UTC(2026, 0, 1));
  const db = openBrainDb(dir, clock);
  const brain = new Brain(db, clock, openJournal(dir, clock));
  const wake = brain.startWake("test", "m");
  return { dir, clock, db, brain, wake: wake.id };
}

function journalTypes(dir: string): string[] {
  const d = path.join(dir, "journal");
  return fs
    .readdirSync(d)
    .flatMap((f) => fs.readFileSync(path.join(d, f), "utf8").trim().split("\n"))
    .map((l) => JSON.parse(l).type);
}

test("recall finds a memory by a word in it and strengthens it", () => {
  const { brain, wake } = setup();
  const m = brain.remember({ kind: "belief", text: "rain makes the garden happy" }, wake);
  assert.equal(m.strength, 0.5);
  const got = brain.recall("garden");
  assert.deepEqual(got.map((x) => x.id), [m.id]);
  assert.ok(Math.abs(got[0]!.strength - 0.55) < 1e-9);
});

test("recall brings in a linked memory that does not match the words", () => {
  const { brain, wake } = setup();
  const a = brain.remember({ kind: "belief", text: "the lighthouse blinks at night" }, wake);
  const b = brain.remember({ kind: "episode", text: "yesterday I felt calm" }, wake);
  brain.link(a.id, b.id, "associated", wake);
  const ids = brain.recall("lighthouse").map((x) => x.id);
  assert.deepEqual(ids, [a.id, b.id]);
});

test("of two equal matches, the recently used one ranks first", () => {
  const { brain, db, clock, wake } = setup();
  const old = brain.remember({ kind: "belief", text: "shared apple alpha" }, wake);
  const fresh = brain.remember({ kind: "belief", text: "shared apple beta" }, wake);
  clock.advance(30 * DAY);
  // equal strength; they differ only in how long ago they were last used
  db.prepare("UPDATE nodes SET last_used_at = ? WHERE id = ?").run(clock.now(), fresh.id);
  const ids = brain.recall("apple").map((x) => x.id);
  assert.deepEqual(ids, [fresh.id, old.id]);
});

test("happy mood favours happy memories", () => {
  const { brain, wake } = setup();
  const sad = brain.remember({ kind: "episode", text: "a walk by the river", valence: -1 }, wake);
  const glad = brain.remember({ kind: "episode", text: "a walk by the river", valence: 1 }, wake);
  brain.feel({ valence: 1, arousal: 0.5, word: "glad", cause: "x" }, wake);
  assert.deepEqual(brain.recall("river").map((x) => x.id), [glad.id, sad.id]);
});

test("recall handles awkward cues", () => {
  const { brain, wake } = setup();
  const m = brain.remember({ kind: "belief", text: "b and AND the café" }, wake);
  for (const cue of ["a* (b", "AND OR NOT"]) {
    assert.deepEqual(brain.recall(cue).map((x) => x.id), [m.id], cue);
  }
  assert.deepEqual(brain.recall("café").map((x) => x.id), [m.id]);
  for (const cue of ['"', "🌧️", ""]) {
    assert.deepEqual(brain.recall(cue), [], cue);
  }
});

test("mood halves its distance to baseline after 12 hours", () => {
  const { brain, clock, wake } = setup();
  assert.deepEqual(
    { ...brain.mood(), at: 0 },
    { valence: 0, arousal: 0.3, word: "new", cause: "", at: 0 },
  );
  brain.feel({ valence: 0.8, arousal: 0.9, word: "excited", cause: "news" }, wake);
  clock.advance(12 * HOUR);
  const m = brain.mood();
  assert.ok(Math.abs(m.valence - 0.4) < 1e-9);
  assert.ok(Math.abs(m.arousal - 0.6) < 1e-9);
  assert.equal(m.word, "excited");
  assert.equal(m.cause, "news");
});

test("values outside range are clamped", () => {
  const { brain, wake } = setup();
  const m = brain.feel({ valence: 9, arousal: -4, word: "w", cause: "c" }, wake);
  assert.equal(m.valence, 1);
  assert.equal(m.arousal, 0);
  assert.equal(brain.remember({ kind: "belief", text: "x", valence: -7 }, wake).valence, -1);
});

test("updating self keeps every version", () => {
  const { brain, db, wake } = setup();
  assert.equal(brain.self(), null);
  brain.updateSelf("I am new", wake);
  brain.updateSelf("I am curious", wake);
  assert.equal(brain.self(), "I am curious");
  assert.equal((db.prepare("SELECT COUNT(*) AS c FROM identity").get() as { c: number }).c, 2);
});

test("ending a wake with a note creates one episode memory with that wake as source", () => {
  const { brain, db, wake } = setup();
  brain.rest(wake, { note: "tidied my thoughts", nextWakeAt: 5, deepNext: true });
  const w = brain.endWake(wake, { status: "rested", costUsd: 0.2, weekDelta: 0.01 });
  assert.equal(w.status, "rested");
  assert.equal(w.deepNext, true);
  assert.equal(brain.openWake(), null);
  const rows = db.prepare("SELECT * FROM nodes WHERE kind = 'episode'").all() as any[];
  assert.equal(rows.length, 1);
  assert.equal(rows[0].text, "tidied my thoughts");
  assert.equal(rows[0].source_wake, wake);

  const w2 = brain.startWake("again", "m");
  brain.endWake(w2.id, { status: "unfinished", costUsd: 0, weekDelta: 0 });
  assert.equal((db.prepare("SELECT COUNT(*) AS c FROM nodes").get() as { c: number }).c, 1);
});

test("every change writes a journal entry", () => {
  const { brain, dir, wake } = setup();
  const a = brain.remember({ kind: "belief", text: "alpha" }, wake);
  const b = brain.remember({ kind: "belief", text: "beta" }, wake);
  brain.recall("alpha");
  brain.link(a.id, b.id, "supports", wake);
  brain.feel({ valence: 0, arousal: 0.3, word: "ok", cause: "" }, wake);
  const g = brain.setGoal("learn", "why", wake);
  brain.updateGoal(g.id, { status: "done", note: "finished" }, wake);
  brain.updateSelf("me", wake);
  brain.say("hello", wake);
  brain.receive("hi");
  brain.rest(wake, { note: "n", nextWakeAt: 1, deepNext: false });
  brain.endWake(wake, { status: "rested", costUsd: 0.1, weekDelta: 0 });
  const types = journalTypes(dir);
  for (const t of [
    "wake-start", "memory-added", "memory-recalled", "link-added", "mood-changed", "goal-set",
    "goal-updated", "self-updated", "said", "message-received", "wake-end",
  ]) {
    assert.ok(types.includes(t), `missing ${t}`);
  }
  assert.equal(brain.goals("done")[0]!.notes, "finished");
});

test("messages: unread, mark read, wakes list", () => {
  const { brain, wake } = setup();
  brain.say("out", wake);
  brain.receive("in1");
  brain.receive("in2");
  const u = brain.unread();
  assert.deepEqual(u.map((x) => x.text), ["in1", "in2"]);
  brain.markRead([u[0]!.id]);
  assert.deepEqual(brain.unread().map((x) => x.text), ["in2"]);
  assert.equal(brain.lastWakes(5).length, 1);
  assert.equal(brain.openWake()?.id, wake);
});

test("endWake twice is a no-op, and an unknown wake throws", () => {
  const { brain, db, wake } = setup();
  brain.rest(wake, { note: "once", nextWakeAt: 1, deepNext: false });
  const first = brain.endWake(wake, { status: "rested", costUsd: 0.1, weekDelta: 0 });
  const second = brain.endWake(wake, { status: "error", costUsd: 9, weekDelta: 9 });
  assert.deepEqual(second, first);
  assert.equal((db.prepare("SELECT COUNT(*) AS c FROM nodes").get() as { c: number }).c, 1);
  assert.throws(() => brain.endWake(999, { status: "rested", costUsd: 0, weekDelta: 0 }), /no wake 999/);
});

const setWeight = (db: any, from: number, to: number, w: number) =>
  db.prepare("UPDATE links SET weight = ? WHERE from_node = ? AND to_node = ?").run(w, from, to);

test("recall reaches a memory two links away, and not three", () => {
  const { brain, db, wake } = setup();
  const a = brain.remember({ kind: "belief", text: "the zephyr lantern hums" }, wake);
  const b = brain.remember({ kind: "belief", text: "bread rises slowly" }, wake);
  const c = brain.remember({ kind: "belief", text: "moss grows on stone" }, wake);
  const d = brain.remember({ kind: "belief", text: "tides follow the moon" }, wake);
  for (const [x, y] of [[a, b], [b, c], [c, d]] as const) {
    brain.link(x.id, y.id, "associated", wake);
    setWeight(db, x.id, y.id, 1);
  }
  assert.deepEqual(brain.recall("zephyr").map((x) => x.id).sort(), [a.id, b.id, c.id].sort());
});

test("a stronger link carries more activation", () => {
  const { brain, db, wake } = setup();
  const a = brain.remember({ kind: "belief", text: "the zephyr lantern hums" }, wake);
  const weak = brain.remember({ kind: "belief", text: "bread rises slowly" }, wake);
  const strong = brain.remember({ kind: "belief", text: "moss grows on stone" }, wake);
  brain.link(a.id, weak.id, "associated", wake);
  brain.link(a.id, strong.id, "associated", wake);
  setWeight(db, a.id, weak.id, 0.2);
  setWeight(db, a.id, strong.id, 0.9);
  assert.deepEqual(brain.recall("zephyr").map((x) => x.id), [a.id, strong.id, weak.id]);
});

test("only returned memories are strengthened", () => {
  const { brain, db, wake } = setup();
  const ids = [1, 2, 3, 4, 5, 6].map((i) => brain.remember({ kind: "belief", text: `shared apple n${i}` }, wake).id);
  ids.forEach((id, i) => db.prepare("UPDATE nodes SET strength = ? WHERE id = ?").run(0.9 - i * 0.1, id));
  const got = brain.recall("apple");
  assert.equal(got.length, 5);
  const last = db.prepare("SELECT strength FROM nodes WHERE id = ?").get(ids[5]!) as { strength: number };
  assert.ok(Math.abs(last.strength - 0.4) < 1e-9);
});

function archive(db: any, id: number) {
  db.prepare("UPDATE nodes SET archived = 1, archived_at = 1, strength = 0.1 WHERE id = ?").run(id);
}

test("an archived memory returns when cued strongly", () => {
  const { brain, db, wake } = setup();
  const k = brain.remember({ kind: "episode", text: "a blue kettle on the windowsill" }, wake);
  archive(db, k.id);
  const got = brain.recall("blue kettle windowsill");
  assert.deepEqual(got.map((x) => x.id), [k.id]);
  assert.equal(got[0]!.archived, false);
  // restored at 0.3, then strengthened once as a returned memory
  assert.ok(Math.abs(got[0]!.strength - 0.37) < 1e-9);
  const row = db.prepare("SELECT archived, archived_at FROM nodes WHERE id = ?").get(k.id) as any;
  assert.equal(row.archived, 0);
  assert.equal(row.archived_at, null);
  const ch = db.prepare("SELECT * FROM changes WHERE subject = 'node' AND action = 'restored'").all() as any[];
  assert.equal(ch.length, 1);
  assert.equal(ch[0].subject_id, String(k.id));
});

test("an archived memory stays put for a weak cue", () => {
  const { brain, db, wake } = setup();
  const k = brain.remember({ kind: "episode", text: "a blue kettle on the windowsill" }, wake);
  archive(db, k.id);
  assert.deepEqual(brain.recall("kettle"), []);
  assert.deepEqual(brain.recall("blue kettle windowsill", { restoreMatch: 1.01 }), []);
  const row = db.prepare("SELECT archived, strength FROM nodes WHERE id = ?").get(k.id) as any;
  assert.equal(row.archived, 1);
  assert.equal(row.strength, 0.1);
  assert.equal((db.prepare("SELECT COUNT(*) AS c FROM changes").get() as any).c, 0);
});

test("recall, remember and link record use in the wake, once per node", () => {
  const { brain, db, wake } = setup();
  const a = brain.remember({ kind: "belief", text: "ravens remember faces" }, wake);
  const b = brain.remember({ kind: "belief", text: "owls are quiet" }, wake);
  brain.link(a.id, b.id, "associated", wake);
  brain.recall("ravens", { wakeId: wake });
  brain.recall("ravens", { wakeId: wake });
  const rows = db.prepare("SELECT node_id FROM wake_uses WHERE wake_id = ? ORDER BY node_id").all(wake) as any[];
  assert.deepEqual(rows.map((r) => r.node_id), [a.id, b.id]);
  brain.use(wake, [a.id]);
  assert.equal((db.prepare("SELECT COUNT(*) AS c FROM wake_uses").get() as any).c, 2);
});

test("at most two archived memories are restored in one recall", () => {
  const { brain, db, wake } = setup();
  const ids = [1, 2, 3].map((i) => brain.remember({ kind: "episode", text: `a blue kettle on the windowsill ${i}` }, wake).id);
  ids.forEach((id) => archive(db, id));
  const got = brain.recall("blue kettle windowsill");
  assert.equal(got.length, 2);
  assert.equal((db.prepare("SELECT COUNT(*) AS c FROM changes WHERE action = 'restored'").get() as any).c, 2);
  assert.equal((db.prepare("SELECT COUNT(*) AS c FROM nodes WHERE archived = 1").get() as any).c, 1);
});

test("an archived memory that matches much worse than the best hit stays put", () => {
  const { brain, db, wake } = setup();
  brain.remember({ kind: "episode", text: "blue kettle windowsill" }, wake);
  for (let i = 0; i < 5; i++) brain.remember({ kind: "episode", text: `filler number ${i} about nothing` }, wake);
  const k = brain.remember({ kind: "episode", text: "a blue kettle on the windowsill beside many other things in a long old rambling sentence" }, wake);
  archive(db, k.id);
  assert.ok(!brain.recall("blue kettle windowsill").some((m) => m.id === k.id));
  assert.equal((db.prepare("SELECT archived FROM nodes WHERE id = ?").get(k.id) as any).archived, 1);
});

test("an archived link or node is not followed when spreading", () => {
  const { brain, db, wake } = setup();
  const a = brain.remember({ kind: "belief", text: "the zephyr lantern hums" }, wake);
  const viaLink = brain.remember({ kind: "belief", text: "bread rises slowly" }, wake);
  const viaNode = brain.remember({ kind: "belief", text: "moss grows on stone" }, wake);
  brain.link(a.id, viaLink.id, "associated", wake);
  brain.link(a.id, viaNode.id, "associated", wake);
  db.prepare("UPDATE links SET archived = 1 WHERE to_node = ?").run(viaLink.id);
  db.prepare("UPDATE nodes SET archived = 1 WHERE id = ?").run(viaNode.id);
  assert.deepEqual(brain.recall("zephyr").map((x) => x.id), [a.id]);
});

test("memories used together in a wake become linked, with the wake recorded", () => {
  const { brain, db, wake } = setup();
  const x = brain.remember({ kind: "belief", text: "ravens remember faces" }, wake);
  brain.recall("ravens", { wakeId: wake });
  const y = brain.remember({ kind: "belief", text: "crows hold grudges" }, wake);
  brain.rest(wake, { note: "a day of birds", nextWakeAt: 1, deepNext: false });
  brain.endWake(wake, { status: "rested", costUsd: 0, weekDelta: 0 });
  const ep = (db.prepare("SELECT id FROM nodes WHERE kind = 'episode'").get() as any).id as number;
  const c = db.prepare("SELECT * FROM changes WHERE subject = 'link' AND action = 'wired' AND wake_id = ?").all(wake) as any[];
  for (const m of [x.id, y.id]) {
    const [a, b] = [Math.min(ep, m), Math.max(ep, m)];
    const l = db.prepare("SELECT * FROM links WHERE from_node = ? AND to_node = ? AND kind = 'associated'").get(a, b) as any;
    assert.ok(l);
    assert.equal(l.source_wake, wake);
    assert.ok(l.created_at !== null);
    assert.ok(c.some((r) => r.subject_id === `${a}-${b}`));
  }
  assert.equal(c.length, 2, "a star, not a clique: x and y are not tied to each other");
});

test("a memory used in a second wake is tied to that wake's own episode", () => {
  const { brain, db } = setup();
  const w1 = brain.startWake("a", "m").id;
  const x = brain.remember({ kind: "belief", text: "alpha" }, w1);
  brain.rest(w1, { note: "first", nextWakeAt: 1, deepNext: false });
  brain.endWake(w1, { status: "rested", costUsd: 0, weekDelta: 0 });
  const w2 = brain.startWake("b", "m").id;
  brain.use(w2, [x.id]);
  brain.rest(w2, { note: "second", nextWakeAt: 1, deepNext: false });
  brain.endWake(w2, { status: "rested", costUsd: 0, weekDelta: 0 });
  const rows = db.prepare("SELECT * FROM links WHERE from_node = ? AND kind = 'associated' ORDER BY to_node").all(x.id) as any[];
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => r.source_wake), [w1, w2]);
  assert.ok(rows.every((r) => Math.abs(r.weight - 0.3) < 1e-9));
});

test("wiring is capped at 8 links per wake, each including the episode", () => {
  const { brain, db, wake, clock } = setup();
  for (let i = 0; i < 12; i++) {
    brain.remember({ kind: "belief", text: `thing${i}` }, wake);
    clock.advance(1000);
  }
  brain.rest(wake, { note: "many things", nextWakeAt: 1, deepNext: false });
  brain.endWake(wake, { status: "rested", costUsd: 0, weekDelta: 0 });
  const n = (db.prepare("SELECT COUNT(*) AS n FROM changes WHERE action = 'wired'").get() as any).n;
  assert.equal(n, 8);
  const ep = (db.prepare("SELECT id FROM nodes WHERE kind = 'episode'").get() as any).id as number;
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM links").get() as any).n, 8);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM links WHERE from_node = ?1 OR to_node = ?1").get(ep) as any).n, 8);
});

test("a sleep-kind wake writes no episode and wires nothing", () => {
  const { brain, db } = setup();
  const s = brain.startWake("sleep", "m", "sleep").id;
  brain.remember({ kind: "belief", text: "alpha" }, s);
  brain.remember({ kind: "belief", text: "beta" }, s);
  brain.rest(s, { note: "slept well", nextWakeAt: 1, deepNext: false });
  brain.endWake(s, { status: "rested", costUsd: 0, weekDelta: 0 });
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM nodes WHERE kind = 'episode'").get() as any).n, 0);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM links").get() as any).n, 0);
  assert.equal(brain.lastSleep()?.id, s);
});

test("lastWakes(n, 'wake') skips sleeps", () => {
  const { brain, wake } = setup();
  const s = brain.startWake("sleep", "m", "sleep").id;
  assert.deepEqual(brain.lastWakes(5, "wake").map((w) => w.id), [wake]);
  assert.deepEqual(brain.lastWakes(5).map((w) => w.id), [s, wake]);
  assert.equal(brain.lastWakes(1, "sleep")[0]!.kind, "sleep");
  assert.equal(brain.wakesSince(0, "wake"), 1);
  assert.equal(brain.wakesSince(0, "sleep"), 1);
});

test("reviseBelief keeps every wording", () => {
  const { brain, db, wake } = setup();
  const m = brain.remember({ kind: "belief", text: "cats dislike water" }, wake);
  brain.reviseBelief(m.id, "cats tolerate baths", "one did", wake);
  const r = brain.reviseBelief(m.id, "cats vary about water", "they differ", wake);
  assert.equal(r.text, "cats vary about water");
  const revs = db.prepare("SELECT before, after FROM revisions WHERE node_id = ? ORDER BY id").all(m.id) as any[];
  assert.deepEqual(revs.map((x) => [x.before, x.after]), [
    ["cats dislike water", "cats tolerate baths"],
    ["cats tolerate baths", "cats vary about water"],
  ]);
  assert.equal(brain.recall("vary").length, 1);
  assert.equal(brain.recall("dislike").length, 0);
});

test("reviseBelief refuses an episode or an unknown id", () => {
  const { brain, db, wake } = setup();
  const e = brain.remember({ kind: "episode", text: "it rained" }, wake);
  assert.throws(() => brain.reviseBelief(e.id, "x", "y", wake), new RegExp(`memory ${e.id} is not a belief I can change`));
  assert.throws(() => brain.reviseBelief(999, "x", "y", wake), /memory 999 is not a belief I can change/);
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM revisions").get() as any).n, 0);
});

test("link: a new link has created_at and last_used_at; linking again strengthens it", () => {
  const { brain, db, clock, wake } = setup();
  const a = brain.remember({ kind: "episode", text: "alpha" }, wake);
  const b = brain.remember({ kind: "episode", text: "beta" }, wake);
  brain.link(a.id, b.id, "associated", wake);
  const q = () => db.prepare("SELECT * FROM links WHERE from_node = ? AND to_node = ?").get(a.id, b.id) as any;
  const first = q();
  assert.equal(first.created_at, clock.now());
  assert.equal(first.last_used_at, clock.now());
  assert.ok(Math.abs(first.weight - 0.3) < 1e-9);
  clock.advance(HOUR);
  brain.link(a.id, b.id, "associated", wake);
  const second = q();
  assert.ok(Math.abs(second.weight - 0.37) < 1e-9);
  assert.equal(second.created_at, first.created_at);
  assert.equal(second.last_used_at, clock.now());
});

test("link: linking an archived pair again un-archives it", () => {
  const { brain, db, wake } = setup();
  const a = brain.remember({ kind: "episode", text: "alpha" }, wake);
  const b = brain.remember({ kind: "episode", text: "beta" }, wake);
  brain.link(a.id, b.id, "associated", wake);
  db.prepare("UPDATE links SET archived = 1, archived_at = 1").run();
  brain.link(a.id, b.id, "associated", wake);
  const row = db.prepare("SELECT archived, archived_at FROM links WHERE from_node = ? AND to_node = ?").get(a.id, b.id) as any;
  assert.equal(row.archived, 0);
  assert.equal(row.archived_at, null);
});

test("runMsSince counts wake time inside the span, a running wake up to now, and no sleeps", () => {
  const { clock, brain, wake } = setup();
  const t0 = clock.now();
  clock.advance(HOUR);
  brain.endWake(wake, { status: "rested", costUsd: 0, weekDelta: 0 });
  clock.advance(HOUR);
  const s = brain.startWake("sleep", "m", "sleep");
  clock.advance(HOUR);
  brain.endWake(s.id, { status: "rested", costUsd: 0, weekDelta: 0 });
  brain.startWake("alarm", "m");
  clock.advance(30 * 60_000);
  assert.equal(brain.runMsSince(t0), HOUR + 30 * 60_000);
  assert.equal(brain.runMsSince(t0 + 30 * 60_000), 30 * 60_000 + 30 * 60_000, "only the part inside the span");
});

test("goal steps: added with the goal or later, done or dropped, with progress that ignores dropped steps", () => {
  const { clock, brain, wake } = setup();
  const g = brain.setGoal("Ears", "to hear", wake, ["mic works", "install whisper", "transcribe a word"]);
  assert.deepEqual(brain.steps(g.id).map((s) => [s.text, s.status]), [["mic works", "pending"], ["install whisper", "pending"], ["transcribe a word", "pending"]]);
  const extra = brain.addStep(g.id, "say it back", wake);
  clock.advance(HOUR);
  const [a, b] = brain.steps(g.id);
  brain.setStep(a!.id, "done", wake);
  brain.setStep(b!.id, "dropped", wake);
  const steps = brain.steps(g.id);
  assert.equal(steps[0]!.doneAt, clock.now());
  assert.equal(steps[0]!.doneWake, wake);
  assert.deepEqual(brain.progress(g.id), { done: 1, total: 3 });
  assert.equal(extra.text, "say it back");
  assert.throws(() => brain.addStep(999, "x", wake), /no goal 999/);
  assert.throws(() => brain.setStep(999, "done", wake), /no step 999/);
});

test("runMsSince counts sleeps too when asked", () => {
  const { clock, brain, wake } = setup();
  const t0 = clock.now();
  clock.advance(HOUR);
  brain.endWake(wake, { status: "rested", costUsd: 0, weekDelta: 0 });
  brain.startWake("sleep", "m", "sleep");
  clock.advance(HOUR / 2);
  assert.equal(brain.runMsSince(t0, true), 1.5 * HOUR);
});

test("runMsSince leaves out wakes noted as another model's, unless all are asked for; the note survives a restart", () => {
  const { dir, clock, brain, wake } = setup();
  const t0 = clock.now();
  clock.advance(HOUR);
  brain.endWake(wake, { status: "rested", costUsd: 0, weekDelta: 0 }); // nothing noted: Claude
  const w = brain.startWake("alarm", "m");
  brain.noteOther(w.id);
  clock.advance(HOUR / 2);
  brain.endWake(w.id, { status: "rested", costUsd: 0, weekDelta: 0 });
  const again = new Brain(openBrainDb(dir, clock), clock, openJournal(dir, clock));
  assert.equal(again.runMsSince(t0), HOUR);
  assert.equal(again.runMsSince(t0, true), 1.5 * HOUR);
});
