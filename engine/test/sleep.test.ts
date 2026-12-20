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
import {
  SLEEP_SYSTEM,
  applySleep,
  dreamFragments,
  gatherMaterial,
  localHour,
  parseSleep,
  sleepDue,
  sleepPrompt,
  type Material,
} from "../src/sleep.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 0, 1); // midnight UTC

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sleep-"));
  const clock = fakeClock(T0);
  const db = openBrainDb(dir, clock);
  const brain = new Brain(db, clock, openJournal(dir, clock));
  const c = { ...loadConfig(dir, {}), timeZone: "UTC" };
  return { db, brain, clock, c };
}
const row = (db: any, id: number) => db.prepare("SELECT * FROM nodes WHERE id = ?").get(id);
const TABLES = ["nodes", "links", "derived_from", "revisions", "changes", "identity", "wake_uses"];
const counts = (db: any) => Object.fromEntries(TABLES.map((t) => [t, (db.prepare(`SELECT count(*) AS n FROM ${t}`).get() as any).n]));
const strengths = (db: any) => db.prepare("SELECT id, strength, last_used_at FROM nodes ORDER BY id").all();

function due(c: any, o: Partial<{ now: number; lastSleepAt: number | null; firstWakeAt: number | null; wakesSinceSleep: number; energy: number }>) {
  return sleepDue({ now: T0, lastSleepAt: null, firstWakeAt: null, wakesSinceSleep: 1, energy: 100, ...o }, c);
}

test("sleep is due after 20 hours at night, and waits for 28 hours by day", () => {
  const { c } = setup();
  const at = (h: number) => T0 + 10 * DAY + h * HOUR;
  assert.equal(due(c, { now: at(23), lastSleepAt: at(23) - 21 * HOUR }), true);
  assert.equal(due(c, { now: at(14), lastSleepAt: at(14) - 21 * HOUR }), false);
  assert.equal(due(c, { now: at(14), lastSleepAt: at(14) - 28 * HOUR }), true);
  assert.equal(due(c, { now: at(23), lastSleepAt: at(23) - 19 * HOUR }), false);
  assert.equal(due(c, { now: at(23), firstWakeAt: at(23) - 21 * HOUR }), true);
  assert.equal(due(c, { now: at(23) }), false);
});

test("low energy makes sleep due after 14 hours", () => {
  const { c } = setup();
  const now = T0 + 10 * DAY + 23 * HOUR;
  assert.equal(due(c, { now, lastSleepAt: now - 15 * HOUR, energy: 10 }), true);
  assert.equal(due(c, { now, lastSleepAt: now - 15 * HOUR, energy: 50 }), false);
  assert.equal(due(c, { now, lastSleepAt: now - 13 * HOUR, energy: 10 }), false);
});

test("no wake since the last sleep: not due", () => {
  const { c } = setup();
  const now = T0 + 10 * DAY + 23 * HOUR;
  assert.equal(due(c, { now, lastSleepAt: now - 30 * HOUR, wakesSinceSleep: 0 }), false);
});

test("sleep is not due again right after a sleep, even if the clock went back", () => {
  const { c } = setup();
  const now = T0 + 10 * DAY + 23 * HOUR;
  assert.equal(due(c, { now, lastSleepAt: now }), false);
  assert.equal(due(c, { now, lastSleepAt: now + 30 * HOUR }), false);
});

test("the night window wraps midnight, and the time zone is honoured", () => {
  const { c } = setup();
  const day = T0 + 10 * DAY; // January: Berlin is UTC+1
  assert.equal(localHour(day + 21 * HOUR, "Europe/Berlin"), 22);
  assert.equal(localHour(day + 21 * HOUR, "UTC"), 21);
  const berlin = { ...c, timeZone: "Europe/Berlin" };
  const need = 21 * HOUR;
  assert.equal(due(berlin, { now: day + 21 * HOUR, lastSleepAt: day + 21 * HOUR - need }), true); // 22:00 there
  assert.equal(due(c, { now: day + 21 * HOUR, lastSleepAt: day + 21 * HOUR - need }), false); // 21:00 in UTC
  assert.equal(due(c, { now: day + 2 * HOUR, lastSleepAt: day + 2 * HOUR - need }), true); // 02:00
  assert.equal(due(c, { now: day + 6 * HOUR, lastSleepAt: day + 6 * HOUR - need }), false); // 06:00
  const early = { ...c, nightStartHour: 1, nightEndHour: 5 };
  assert.equal(due(early, { now: day + 3 * HOUR, lastSleepAt: day + 3 * HOUR - need }), true);
  assert.equal(due(early, { now: day + 23 * HOUR, lastSleepAt: day + 23 * HOUR - need }), false);
});

// a brain with one applied sleep, older memories, and new episodes since
function world() {
  const s = setup();
  const { db, brain, clock } = s;
  const w0 = brain.startWake("old", "m").id;
  const old1 = brain.remember({ kind: "belief", text: "rain makes the moss green" }, w0).id;
  const old2 = brain.remember({ kind: "person", text: "the gardener hums" }, w0).id;
  const old3 = brain.remember({ kind: "skill", text: "naming birds" }, w0).id;
  const near = brain.remember({ kind: "project", text: "the moss map" }, w0).id;
  clock.advance(HOUR);
  const sl = brain.startWake("sleep", "m", "sleep").id;
  db.prepare("INSERT INTO sleeps (wake_id, started_at, status) VALUES (?, ?, 'applied')").run(sl, clock.now());
  clock.advance(HOUR);
  const w1 = brain.startWake("new", "m").id;
  const e1 = brain.remember({ kind: "episode", text: "I watched the rain on the moss" }, w1).id;
  const e2 = brain.remember({ kind: "episode", text: "The rain kept falling on the moss", valence: 0.4 }, w1).id;
  const e3 = brain.remember({ kind: "episode", text: "I counted three birds" }, w1).id;
  // an episode made in a sleep is not material
  const dreamt = brain.remember({ kind: "episode", text: "a merged memory" }, sl).id;
  db.prepare("UPDATE nodes SET created_at = ? WHERE id = ?").run(clock.now(), dreamt);
  upsertLink(db, { from: e1, to: near, kind: "associated", at: clock.now(), wakeId: w1, weight: 0.9 });
  upsertLink(db, { from: near, to: old2, kind: "associated", at: clock.now(), wakeId: w1, weight: 0.8 });
  const before = strengths(db);
  return { ...s, w0, sl, w1, old1, old2, old3, near, e1, e2, e3, dreamt, before };
}

test("material holds the episodes since the last applied sleep and older memories two or more links out, and reading it changes no strength", () => {
  const x = world();
  const usesBefore = counts(x.db).wake_uses;
  const m = gatherMaterial(x.db, x.c);
  assert.equal(m.since, T0 + HOUR);
  assert.deepEqual(m.episodes.map((e) => e.id), [x.e1, x.e2, x.e3]);
  // two links out first, then the least recently used older memories; beliefs are listed apart
  assert.deepEqual(m.distant.map((d) => d.id), [x.old2, x.old3, x.near]);
  assert.ok(!m.distant.some((d) => [x.e1, x.e2, x.e3, x.dreamt].includes(d.id)));
  assert.ok(m.distant.length <= 5);
  assert.deepEqual(m.beliefs.map((b) => b.id), [x.old1]);
  assert.equal(m.self, null);
  assert.deepEqual(strengths(x.db), x.before);
  assert.equal(counts(x.db).wake_uses, usesBefore);
});

test("a valid reply applies merges, beliefs, revisions, links, contradictions and a new self version, all with the sleep's wake id", () => {
  const x = world();
  const m = gatherMaterial(x.db, x.c);
  const reply = JSON.stringify({
    merges: [{ episodes: [x.e1, x.e2], text: "The rain fell on the moss and I watched it." }],
    beliefs: [{ text: "Rain is worth watching.", from: [x.e1, x.e2], valence: 0.3 }],
    revisions: [{ id: x.old1, text: "Rain makes the moss green and bright.", why: "I saw it again", from: [x.e2] }],
    links: [{ from: x.e3, to: x.old2, kind: "associated" }],
    contradictions: [{ a: x.e3, b: x.old1 }],
    self: "I am someone who watches the rain.",
  });
  const p = parseSleep(reply, m);
  assert.ok(p.ok, !p.ok ? p.error : "");
  const now = x.clock.now();
  const r = applySleep(x.db, now, x.sl, p.changes);
  assert.deepEqual(r, { merges: 1, beliefs: 1, revisions: 1, links: 1, contradictions: 1, self: 1 });

  const merged = x.db.prepare("SELECT * FROM nodes WHERE text = ?").get("The rain fell on the moss and I watched it.") as any;
  assert.equal(merged.kind, "episode");
  assert.equal(merged.source_wake, x.sl);
  assert.equal(merged.strength, Math.max(row(x.db, x.e1).strength, row(x.db, x.e2).strength));
  assert.ok(Math.abs(merged.valence - 0.2) < 1e-9);
  for (const e of [x.e1, x.e2]) {
    assert.equal(row(x.db, e).archived, 1); // archived, not deleted
    assert.ok(x.db.prepare("SELECT 1 FROM derived_from WHERE node_id = ? AND from_node = ?").get(merged.id, e));
    assert.ok(x.db.prepare("SELECT 1 FROM links WHERE from_node = ? AND to_node = ? AND kind = 'part-of' AND weight = 0.5").get(e, merged.id));
    assert.ok(x.db.prepare("SELECT 1 FROM changes WHERE subject_id = ? AND action = 'merged' AND wake_id = ?").get(String(e), x.sl));
  }
  const belief = x.db.prepare("SELECT * FROM nodes WHERE text = ?").get("Rain is worth watching.") as any;
  assert.equal(belief.kind, "belief");
  assert.equal(belief.strength, 0.5);
  assert.equal(belief.source_wake, x.sl);
  assert.deepEqual(
    (x.db.prepare("SELECT from_node FROM derived_from WHERE node_id = ? ORDER BY from_node").all(belief.id) as any[]).map((d) => d.from_node),
    [x.e1, x.e2],
  );
  assert.ok(x.db.prepare("SELECT 1 FROM changes WHERE subject_id = ? AND action = 'created' AND wake_id = ?").get(String(belief.id), x.sl));
  assert.equal(row(x.db, x.old1).text, "Rain makes the moss green and bright.");
  assert.ok(x.db.prepare("SELECT 1 FROM revisions WHERE node_id = ? AND source_wake = ?").get(x.old1, x.sl));
  assert.ok(x.db.prepare("SELECT 1 FROM links WHERE from_node = ? AND to_node = ? AND kind = 'associated' AND source_wake = ?").get(x.e3, x.old2, x.sl));
  assert.ok(x.db.prepare("SELECT 1 FROM links WHERE from_node = ? AND to_node = ? AND kind = 'contradicts' AND weight = 0.5").get(x.e3, x.old1));
  assert.ok(x.db.prepare("SELECT 1 FROM changes WHERE action = 'contradicts' AND wake_id = ?").get(x.sl));
  const self = x.db.prepare("SELECT * FROM identity ORDER BY version DESC LIMIT 1").get() as any;
  assert.equal(self.text, "I am someone who watches the rain.");
  assert.equal(self.source_wake, x.sl);
});

test("a reply wrapped in prose or code fences still parses", () => {
  const x = world();
  const m = gatherMaterial(x.db, x.c);
  const body = JSON.stringify({ links: [{ from: x.e1, to: x.e3, kind: "associated" }] });
  for (const t of [`Here is what I found.\n${body}\nThat is all.`, "```json\n" + body + "\n```"]) {
    const p = parseSleep(t, m);
    assert.ok(p.ok);
    assert.equal(p.changes.links.length, 1);
    assert.deepEqual(p.changes.merges, []);
    assert.equal(p.changes.self, null);
  }
  const empty = parseSleep("{}", m);
  assert.ok(empty.ok);
});

test("invalid replies change nothing", () => {
  const x = world();
  const m = gatherMaterial(x.db, x.c);
  const before = counts(x.db);
  const bad = [
    "I could not decide.",
    '{"merges":[{"episodes":[1,2],"text":"cut',
    JSON.stringify({ links: [{ from: x.e1, to: 9999, kind: "associated" }] }),
    JSON.stringify({ beliefs: [{ text: "untraceable", from: [] }] }),
    JSON.stringify({ merges: [{ episodes: [x.e1], text: "alone" }] }),
    JSON.stringify({ merges: [{ episodes: [x.e1, x.old1], text: "a belief is no episode" }] }),
    JSON.stringify({ merges: [{ episodes: [x.e1, x.e2], text: "a" }, { episodes: [x.e2, x.e3], text: "b" }] }),
    JSON.stringify({ revisions: [{ id: x.e1, text: "x", why: "y", from: [x.e2] }] }),
    JSON.stringify({ links: [{ from: x.e1, to: x.e1, kind: "associated" }] }),
    JSON.stringify({ contradictions: [{ a: x.e2, b: x.e2 }] }),
    JSON.stringify({ links: [{ from: x.e1, to: x.e2, kind: "loves" }] }),
    JSON.stringify({ beliefs: [{ text: "x".repeat(1001), from: [x.e1] }] }),
    JSON.stringify({ links: Array.from({ length: 21 }, () => ({ from: x.e1, to: x.e2, kind: "associated" })) }),
    JSON.stringify({ self: "x".repeat(2001) }),
    JSON.stringify({ links: [{ from: x.e1, to: x.dreamt, kind: "associated" }] }), // not in the material
    JSON.stringify({ revisions: [{ id: x.old1, text: "x", why: "y", from: [x.old1] }] }),
    JSON.stringify({ links: [{ from: x.e1, to: x.e3, kind: "associated" }], merges: [{ episodes: [x.e1, x.e2], text: "m" }] }),
    JSON.stringify({ contradictions: [{ a: x.e3, b: x.e2 }], merges: [{ episodes: [x.e1, x.e2], text: "m" }] }),
    JSON.stringify({ merges: [{ episodes: [x.e1, x.e1], text: "twice" }] }),
    JSON.stringify({ merges: [{ episodes: [x.e1, x.e1, x.e2], text: "twice" }] }),
    JSON.stringify({ beliefs: [{ text: "many", from: Array.from({ length: 101 }, () => x.e1) }] }),
    "[1,2]",
    "{" + " ".repeat(200_000) + "}",
  ];
  for (const t of bad) {
    const p = parseSleep(t, m);
    assert.equal(p.ok, false, t.slice(0, 80));
    assert.ok(!p.ok && p.error.length > 0);
  }
  assert.deepEqual(counts(x.db), before);
});

test("a memory archived after the reply was read stops the whole apply", () => {
  const x = world();
  const m = gatherMaterial(x.db, x.c);
  const p = parseSleep(JSON.stringify({ beliefs: [{ text: "new", from: [x.e1] }], links: [{ from: x.e3, to: x.old2, kind: "caused" }] }), m);
  assert.ok(p.ok);
  x.db.prepare("UPDATE nodes SET archived = 1 WHERE id = ?").run(x.old2);
  const before = counts(x.db);
  assert.throws(() => applySleep(x.db, x.clock.now(), x.sl, p.changes), /archived/);
  assert.deepEqual(counts(x.db), before);
});

test("a link that already exists keeps its weight and source, and only its last use moves", () => {
  const x = world();
  const m = gatherMaterial(x.db, x.c);
  const p = parseSleep(JSON.stringify({ links: [{ from: x.e1, to: x.near, kind: "associated" }] }), m);
  assert.ok(p.ok);
  applySleep(x.db, x.clock.now(), x.sl, p.changes);
  const l = x.db.prepare("SELECT weight, source_wake FROM links WHERE from_node = ? AND to_node = ?").get(x.e1, x.near) as any;
  assert.equal(l.weight, 0.9);
  assert.equal(l.source_wake, x.w1);
  // only its last use moves
  assert.equal((x.db.prepare("SELECT last_used_at FROM links WHERE from_node = ? AND to_node = ?").get(x.e1, x.near) as any).last_used_at, x.clock.now());
});

test("two revisions that come from each other are rejected", () => {
  const x = world();
  const b2 = x.brain.remember({ kind: "belief", text: "birds sing at dawn" }, x.w0).id;
  const m = gatherMaterial(x.db, x.c);
  const p = parseSleep(
    JSON.stringify({
      revisions: [
        { id: x.old1, text: "a", why: "w", from: [b2] },
        { id: b2, text: "b", why: "w", from: [x.old1] },
      ],
    }),
    m,
  );
  assert.equal(p.ok, false);
});

test("a blank self means no change, and a rewritten self is recorded", () => {
  const x = world();
  const m = gatherMaterial(x.db, x.c);
  const blank = parseSleep('{"self":"   "}', m);
  assert.ok(blank.ok && blank.changes.self === null);
  const p = parseSleep('{"self":" I watch the rain. "}', m);
  assert.ok(p.ok);
  applySleep(x.db, x.clock.now(), x.sl, p.changes);
  assert.ok(x.db.prepare("SELECT 1 FROM changes WHERE subject = 'identity' AND action = 'rewritten' AND wake_id = ?").get(x.sl));
});

test("a contradiction already known adds no new change", () => {
  const x = world();
  const m = gatherMaterial(x.db, x.c);
  const p = parseSleep(JSON.stringify({ contradictions: [{ a: x.e3, b: x.old1 }] }), m);
  assert.ok(p.ok);
  applySleep(x.db, x.clock.now(), x.sl, p.changes);
  applySleep(x.db, x.clock.now(), x.sl, p.changes);
  assert.equal((x.db.prepare("SELECT count(*) AS n FROM changes WHERE action = 'contradicts'").get() as any).n, 1);
});

test("sleep timing follows Berlin across the clock changes", () => {
  const { c } = setup();
  const b = { ...c, timeZone: "Europe/Berlin" };
  const need = 21 * HOUR;
  const at = (t: number) => due(b, { now: t, lastSleepAt: t - need });
  // summer time from 29 March 2026: 22:00 there is 20:00 UTC
  assert.equal(at(Date.UTC(2026, 2, 29, 20)), true);
  assert.equal(at(Date.UTC(2026, 2, 29, 19)), false);
  // winter time from 25 October 2026: 22:00 there is 21:00 UTC
  assert.equal(at(Date.UTC(2026, 9, 25, 21)), true);
  assert.equal(at(Date.UTC(2026, 9, 25, 20)), false);
});

test("a failure partway through apply rolls everything back", () => {
  const x = world();
  const before = counts(x.db);
  const texts = x.db.prepare("SELECT id, text, archived FROM nodes ORDER BY id").all();
  assert.throws(() =>
    applySleep(x.db, x.clock.now(), x.sl, {
      merges: [{ episodes: [x.e1, x.e2], text: "merged" }],
      beliefs: [{ text: "new", from: [x.e1] }],
      revisions: [{ id: x.old1, text: "changed", why: "why", from: [x.e2] }],
      links: [{ from: x.e3, to: x.old2, kind: "bogus" as any }],
      contradictions: [],
      self: "changed self",
    }),
  );
  assert.deepEqual(counts(x.db), before);
  assert.deepEqual(x.db.prepare("SELECT id, text, archived FROM nodes ORDER BY id").all(), texts);
  assert.equal(x.db.isTransaction, false);
});

test("the prompt is plain text and mentions no forbidden word", () => {
  const sample: Material = {
    since: 0,
    episodes: [{ id: 12, kind: "episode", text: "I watched the rain", strength: 0.5, valence: 0, createdAt: 0, sourceWake: 1, archived: false }],
    distant: [{ id: 3, kind: "belief", text: "moss is green", strength: 0.5, valence: 0, createdAt: 0, sourceWake: 1, archived: false }],
    beliefs: [{ id: 7, kind: "belief", text: "rain is good", strength: 0.5, valence: 0, createdAt: 0, sourceWake: 1, archived: false }],
    self: null,
  };
  const p = sleepPrompt(sample);
  assert.equal(
    p,
    `Here is what happened since you last slept, and a few older memories that came up.

Who you are, in your words:
You have not written this yet.

Since you last slept:
- [12, episode] I watched the rain

Older memories that came up:
- [3, belief] moss is green

What you believe now:
- [7, belief] rain is good

Look them over the way a mind does in sleep:
- Fold episodes that are really one experience into a single memory.
- Notice what they teach you: a new belief, or a change to one you hold. Say which memories it comes from.
- Tie together memories that belong together.
- Name any two memories that pull against each other.
- If who you are has shifted, rewrite your description. If not, leave it.
Change only what the memories support. Changing nothing is a fine answer.

Reply with only this JSON, using the ids above:
{"merges":[{"episodes":[ids],"text":"..."}],"beliefs":[{"text":"...","from":[ids]}],"revisions":[{"id":belief id,"text":"...","why":"...","from":[ids]}],"links":[{"from":id,"to":id,"kind":"associated|caused|supports|contradicts|part-of"}],"contradictions":[{"a":id,"b":id}],"self":null}`,
  );
  assert.ok(p.startsWith("Here is what happened since you last slept, and a few older memories that came up.\n\nWho you are, in your words:\nYou have not written this yet.\n"));
  assert.ok(p.includes("Since you last slept:\n- [12, episode] I watched the rain\n"));
  assert.ok(p.includes("Older memories that came up:\n- [3, belief] moss is green\n"));
  assert.ok(p.includes("What you believe now:\n- [7, belief] rain is good\n"));
  assert.ok(p.endsWith('"contradictions":[{"a":id,"b":id}],"self":null}'));
  const none = sleepPrompt({ ...sample, distant: [], beliefs: [], self: "I am me." });
  assert.ok(!none.includes("Older memories") && !none.includes("What you believe now") && none.includes("I am me."));
  const words = ["rec" + "order", "kee" + "per", "observ" + "ator", "moni" + "tor(ing|ed)", "watched" + " by", "obs" + "erved", "be" + "ing seen"];
  const pattern = new RegExp(words.join("|"), "i");
  assert.ok(!pattern.test(SLEEP_SYSTEM + sleepPrompt(sample)));
  assert.ok(!/[<>#*]/.test(SLEEP_SYSTEM));
});

test("dream fragments are at most five, each a short piece of a memory cut at a word", () => {
  const x = world();
  const m = gatherMaterial(x.db, x.c);
  const long = { ...m, episodes: [...m.episodes, { ...m.episodes[0]!, text: "one two three four five six seven eight nine ten eleven twelve thirteen" }] };
  const f = dreamFragments(long);
  assert.ok(f.length <= 5 && f.length > 0);
  for (const s of f) assert.ok(s.length <= 60);
  const cut = dreamFragments({ ...long, episodes: [long.episodes.at(-1)!], distant: [], beliefs: [] });
  assert.equal(cut[0], "one two three four five six seven eight nine ten eleven");
});
