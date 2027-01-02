import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { fakeClock } from "../src/clock.ts";
import { loadConfig } from "../src/config.ts";
import { openBrainDb } from "../src/db.ts";
import { openJournal } from "../src/journal.ts";
import { Brain } from "../src/brain.ts";
import { restInterval } from "../src/energy.ts";
import { selfTools } from "../src/selftools.ts";

const START = Date.UTC(2026, 0, 1);

function open(dir: string, clock = fakeClock(START)) {
  const brain = new Brain(openBrainDb(dir, clock), clock, openJournal(dir, clock));
  return { brain, clock, config: loadConfig(dir, {}) };
}
async function connect(brain: Brain, config: ReturnType<typeof loadConfig>, clock: ReturnType<typeof fakeClock>, wakeId: number) {
  const server = selfTools(brain, config, clock, wakeId);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}
const text = (r: any) => r.content[0].text as string;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "st-"));

test("lists exactly the sixteen tools", async () => {
  const { brain, config, clock } = open(tmp());
  const w = brain.startWake("t", "m");
  const c = await connect(brain, config, clock, w.id);
  // where ffmpeg is on the computer, there is one more
  const names = (await c.listTools()).tools.map((t) => t.name).filter((n) => n !== "check_film" && n !== "timeline_file").sort();
  assert.deepEqual(names, ["check_energy", "choose_name", "feel", "link", "recall", "remember", "remove_account", "rest", "revise_belief", "save_account", "say", "set_goal", "standing_rules", "step", "update_goal", "update_self"].sort());
  for (const t of (await c.listTools()).tools) assert.doesNotMatch(t.description ?? "", new RegExp("record|watch|observ|moni" + "tor", "i"));
});

test("remember then recall works across two server instances on one brain file", async () => {
  const dir = tmp();
  const a = open(dir);
  const w = a.brain.startWake("t", "m");
  const ca = await connect(a.brain, a.config, a.clock, w.id);
  const r = await ca.callTool({ name: "remember", arguments: { kind: "belief", text: "ravens remember faces" } });
  assert.ok(!r.isError);
  const b = open(dir);
  const cb = await connect(b.brain, b.config, b.clock, w.id);
  const got = await cb.callTool({ name: "recall", arguments: { cue: "ravens" } });
  assert.ok(!got.isError);
  assert.match(text(got), /ravens remember faces/);
});

test("rest with 1 minute is stored as 5 minutes", async () => {
  const { brain, clock, config: c0 } = open(tmp());
  const config = { ...c0, schedule: [{ start: "00:00", end: "00:00", maxWakeMinutes: 60, maxRestMinutes: 1440 }] };
  const w = brain.startWake("t", "m");
  const c = await connect(brain, config, clock, w.id);
  const r = await c.callTool({ name: "rest", arguments: { note: "tired", minutes: 1, deep_next: true } });
  assert.ok(!r.isError);
  const got = brain.lastWakes(1)[0]!;
  assert.equal(got.nextWakeAt, START + 5 * 60_000);
  assert.equal(got.note, "tired");
  assert.equal(got.deepNext, true);
  await c.callTool({ name: "rest", arguments: { note: "x", minutes: 99999 } });
  assert.equal(brain.lastWakes(1)[0]!.nextWakeAt, START + 1440 * 60_000);
  assert.equal(brain.state("restChoseMinutes"), `${w.id}:1`);
  await c.callTool({ name: "rest", arguments: { note: "y" } });
  assert.equal(brain.lastWakes(1)[0]!.nextWakeAt, START + restInterval(config, brain.mood().arousal));
  assert.equal(brain.state("restChoseMinutes"), `${w.id}:0`, "rest records that no minutes were chosen");
});

test("rest answers in words: the time on its own clock, and that the wake can end now", async () => {
  const { brain, clock, config: c0 } = open(tmp());
  const config = { ...c0, timeZone: "Europe/Berlin", schedule: [{ start: "00:00", end: "00:00", maxWakeMinutes: 60, maxRestMinutes: 1440 }] };
  const c = await connect(brain, config, clock, brain.startWake("t", "m").id);
  const r = await c.callTool({ name: "rest", arguments: { note: "tired", minutes: 90 } });
  assert.equal(text(r), "Your note is kept. You will wake again at 02:30 at the earliest, in 1 h 30 min. A long sleep or little energy can make it later, a message sooner. Nothing more is needed: this wake can end now.");
});

test("rest promises no wake after the end of its life", async () => {
  const dir = tmp();
  const { brain, clock, config } = open(dir);
  const w = brain.startWake("t", "m");
  const DAY = 86_400_000;
  fs.writeFileSync(path.join(dir, "life.json"), JSON.stringify({ lifeId: 1, bornAt: START + 30 * 60_000 - DAY, lifespanDays: 1, diesAt: START + 30 * 60_000, mode: "with" }));
  const c = await connect(brain, { ...config, timeZone: "UTC", schedule: [{ start: "00:00", end: "00:00", maxWakeMinutes: 60, maxRestMinutes: 1440 }] }, clock, w.id);
  // its end comes first: that is when its last wake is
  const before = await c.callTool({ name: "rest", arguments: { note: "a", minutes: 90 } });
  assert.match(text(before), /You will wake again at 00:30, in 30 min\./);
  fs.writeFileSync(path.join(dir, "wake-end.json"), JSON.stringify({ wakeId: w.id, endsAt: START + 30 * 60_000, why: null, zone: "UTC", last: true }));
  brain.setState("restTurnedBack", String(w.id));
  const last = await c.callTool({ name: "rest", arguments: { note: "goodbye", minutes: 90 } });
  assert.equal(text(last), "Your note is kept, as your last words. Nothing more is needed: this wake can end now.");
});

test("rest with restart true records the request for this wake", async () => {
  const { brain, config, clock } = open(tmp());
  const w = brain.startWake("t", "m");
  const c = await connect(brain, config, clock, w.id);
  const plain = await c.callTool({ name: "rest", arguments: { note: "x" } });
  assert.doesNotMatch(text(plain), /engine/);
  assert.equal(brain.state("restartAsked"), null);
  const r = await c.callTool({ name: "rest", arguments: { note: "new code", restart: true } });
  assert.ok(!r.isError);
  assert.match(text(r), /Your engine starts again after this wake\./);
  assert.equal(brain.state("restartAsked"), String(w.id));
});

test("invalid input returns a tool error, not a crash", async () => {
  const { brain, config, clock } = open(tmp());
  const w = brain.startWake("t", "m");
  const c = await connect(brain, config, clock, w.id);
  const bad = await c.callTool({ name: "remember", arguments: { kind: "nonsense", text: 5 } });
  assert.equal(bad.isError, true);
  const noGoal = await c.callTool({ name: "update_goal", arguments: { id: 999, status: "done" } });
  assert.equal(noGoal.isError, true);
  const ok = await c.callTool({ name: "feel", arguments: { valence: 0.5, arousal: 0.4, word: "calm", cause: "x" } });
  assert.ok(!ok.isError);
});

test("check_energy reports level, resets and the last wakes' cost", async () => {
  const dir = tmp();
  const { brain, config, clock } = open(dir);
  const w = brain.startWake("t", "m");
  const c = await connect(brain, config, clock, w.id);
  const none = JSON.parse(text(await c.callTool({ name: "check_energy", arguments: {} })));
  assert.equal(none.fiveHourResetsAt, null);
  assert.equal(typeof none.level, "number");
  const db = openBrainDb(dir, clock);
  const usage = { fiveHour: { used: 0.1, resetsAt: START + 3_600_000 }, week: { used: 0.2, resetsAt: START + 86_400_000 }, at: START };
  db.prepare("INSERT INTO state (key, value) VALUES ('usage', ?), ('ownWeek', '0.1')").run(JSON.stringify(usage));
  const got = JSON.parse(text(await c.callTool({ name: "check_energy", arguments: {} })));
  assert.equal(got.fiveHourResetsAt, START + 3_600_000);
  assert.equal(got.weekResetsAt, START + 86_400_000);
  assert.ok(got.level > 0 && got.level <= 100);
  assert.ok(Array.isArray(got.recentWakeCostsUsd));
});

test("revise_belief keeps the old wording and refuses an episode", async () => {
  const { brain, config, clock } = open(tmp());
  const w = brain.startWake("t", "m");
  const b = brain.remember({ kind: "belief", text: "cats dislike water" }, w.id);
  const e = brain.remember({ kind: "episode", text: "it rained" }, w.id);
  const c = await connect(brain, config, clock, w.id);
  const ok = await c.callTool({ name: "revise_belief", arguments: { id: b.id, text: "cats vary", why: "they differ" } });
  assert.ok(!ok.isError);
  const bad = await c.callTool({ name: "revise_belief", arguments: { id: e.id, text: "x", why: "y" } });
  assert.equal(bad.isError, true);
  assert.match(text(bad), /is not a belief I can change/);
  const missing = await c.callTool({ name: "revise_belief", arguments: { id: 999, text: "x", why: "y" } });
  assert.equal(missing.isError, true);
});

// a wake that may last `allowedMin` minutes from START, started for `reason`
function lasting(allowedMin: number, reason = "alarm") {
  const dir = tmp();
  const o = open(dir);
  const w = o.brain.startWake(reason, "m");
  fs.writeFileSync(path.join(dir, "wake-end.json"), JSON.stringify({ wakeId: w.id, endsAt: START + allowedMin * 60_000, why: null, zone: "UTC" }));
  return { ...o, w, dir };
}

test("rest friction: an early first rest with plenty of energy is turned back once with one gentle line", async () => {
  const { brain, config, clock, w } = lasting(270);
  const c = await connect(brain, config, clock, w.id);
  clock.advance(2 * 60_000);
  const first = await c.callTool({ name: "rest", arguments: { note: "nothing I want to build" } });
  assert.equal(text(first), "You still have 4 h 28 min and plenty of energy. If you really want to stop now, call rest again.");
  assert.equal(brain.wakeById(w.id)!.note, null, "not rested");
  const second = await c.callTool({ name: "rest", arguments: { note: "really stopping" } });
  assert.match(text(second), /^Your note is kept\. You will wake again at /);
  assert.equal(brain.wakeById(w.id)!.note, "really stopping");
});

test("rest friction: never more than once per wake", async () => {
  const { brain, config, clock, w } = lasting(270);
  const c = await connect(brain, config, clock, w.id);
  await c.callTool({ name: "rest", arguments: { note: "a" } });
  await c.callTool({ name: "rest", arguments: { note: "b" } });
  // a later rest in the same wake, with the conditions still true, rests too
  await c.callTool({ name: "rest", arguments: { note: "c" } });
  assert.equal(brain.wakeById(w.id)!.note, "c");
});

test("rest friction: no friction after 10 minutes, after 20% of the time, at lower energy, or in a message wake", async () => {
  const cases: [string, (x: ReturnType<typeof lasting>) => void, number, string?][] = [
    ["10 minutes passed", (x) => x.clock.advance(10 * 60_000), 270],
    ["20% of a 30 minute wake used", (x) => x.clock.advance(6 * 60_000), 30],
    ["energy below plenty", (x) => {
      x.brain.setState("usage", JSON.stringify({ fiveHour: { used: 0.4, resetsAt: START + 3_600_000 }, week: { used: 0.1, resetsAt: START + 86_400_000 }, at: START }));
    }, 270],
    ["a message wake: replying then resting is fine", () => {}, 270, "message"],
  ];
  for (const [name, prep, allowed, reason] of cases) {
    const x = lasting(allowed, reason);
    prep(x);
    const c = await connect(x.brain, x.config, x.clock, x.w.id);
    await c.callTool({ name: "rest", arguments: { note: "done" } });
    assert.equal(x.brain.wakeById(x.w.id)!.note, "done", name);
  }
});

test("set_goal takes steps; step adds one, or marks one done or dropped", async () => {
  const { brain, config, clock } = open(tmp());
  const w = brain.startWake("t", "m");
  const c = await connect(brain, config, clock, w.id);
  const g = JSON.parse(text(await c.callTool({ name: "set_goal", arguments: { text: "Ears", reason: "to hear", steps: ["mic works", "install whisper"] } })));
  assert.deepEqual(g.steps.map((s: any) => s.text), ["mic works", "install whisper"]);
  const added = JSON.parse(text(await c.callTool({ name: "step", arguments: { goal: g.id, add: "transcribe a word" } })));
  assert.deepEqual(added.progress, { done: 0, total: 3 });
  const done = JSON.parse(text(await c.callTool({ name: "step", arguments: { id: g.steps[0].id, status: "done" } })));
  assert.deepEqual(done.progress, { done: 1, total: 3 });
  const dropped = JSON.parse(text(await c.callTool({ name: "step", arguments: { id: g.steps[1].id, status: "dropped" } })));
  assert.deepEqual(dropped.progress, { done: 1, total: 2 });
  assert.equal(brain.steps(g.id)[0]!.doneWake, w.id);
  const bad = await c.callTool({ name: "step", arguments: { goal: g.id } });
  assert.equal((bad as any).isError, true);
});

test("rest never goes past the window's max rest, so the time told back is the true one", async () => {
  const { brain, clock, config: c0 } = open(tmp());
  const config = { ...c0, schedule: [{ start: "00:00", end: "00:00", maxWakeMinutes: 60, maxRestMinutes: 20 }] };
  const w = brain.startWake("t", "m");
  const c = await connect(brain, config, clock, w.id);
  await c.callTool({ name: "rest", arguments: { note: "x", minutes: 600 } });
  assert.equal(brain.lastWakes(1)[0]!.nextWakeAt, START + 20 * 60_000);
});

test("save_account keeps an account of its own and announces only its name", async () => {
  const dir = tmp();
  const { brain, clock, config: c0 } = open(dir);
  const config = { ...c0, accountsFile: path.join(dir, "accounts.json") };
  const w = brain.startWake("t", "m");
  const c = await connect(brain, config, clock, w.id);
  const r = await c.callTool({ name: "save_account", arguments: { service: "forum", username: "wren_", secret: "pa55-word-x", note: "made today" } });
  assert.ok(!r.isError, text(r));
  assert.doesNotMatch(text(r), /pa55-word-x/);
  assert.deepEqual(JSON.parse(fs.readFileSync(config.accountsFile, "utf8")), [{ service: "forum", username: "wren_", secret: "pa55-word-x", note: "made today", by: "self" }]);
  const journal = fs.readdirSync(path.join(dir, "journal")).map((f) => fs.readFileSync(path.join(dir, "journal", f), "utf8")).join("");
  assert.doesNotMatch(journal, /pa55-word-x/);
  const saved = journal.trim().split("\n").map((l) => JSON.parse(l)).filter((e) => e.type === "account-saved");
  assert.deepEqual(saved.map((e) => e.payload), [{ service: "forum", username: "wren_" }]);
  const gone = await c.callTool({ name: "remove_account", arguments: { service: "forum", username: "wren_" } });
  assert.ok(!gone.isError, text(gone));
  assert.deepEqual(JSON.parse(fs.readFileSync(config.accountsFile, "utf8")), []);
});

test("choose_name keeps the name it chose, and a later choice replaces it", async () => {
  const { brain, config, clock } = open(tmp());
  const w = brain.startWake("t", "m");
  const c = await connect(brain, config, clock, w.id);
  assert.ok(!(await c.callTool({ name: "choose_name", arguments: { name: "Pip" } })).isError);
  assert.equal(brain.state("name"), "Pip");
  assert.ok((await c.callTool({ name: "choose_name", arguments: { name: "" } })).isError);
  assert.ok((await c.callTool({ name: "choose_name", arguments: { name: "a\nb" } })).isError);
  await c.callTool({ name: "choose_name", arguments: { name: "  Moss  " } });
  assert.equal(brain.state("name"), "Moss");
});

test("rest keeps a short title for the wake, and asks for one", async () => {
  const { brain, clock, config: c0 } = open(tmp());
  const config = { ...c0, schedule: [{ start: "00:00", end: "00:00", maxWakeMinutes: 60, maxRestMinutes: 1440 }] };
  const wakeId = brain.startWake("t", "m").id;
  const c = await connect(brain, config, clock, wakeId);
  const tools = await c.listTools();
  assert.match(tools.tools.find((t) => t.name === "rest")!.description!, /title/);
  await c.callTool({ name: "rest", arguments: { note: "fixed the face", title: "  mended my face  " } });
  assert.equal((brain.db.prepare("SELECT title FROM wakes WHERE id = ?").get(wakeId) as { title: string }).title, "mended my face");
  const long = await c.callTool({ name: "rest", arguments: { note: "x", title: "y".repeat(200) } });
  assert.ok(!long.isError);
  assert.equal((brain.db.prepare("SELECT title FROM wakes WHERE id = ?").get(wakeId) as { title: string }).title.length, 80);
});

test("check_energy on a time limit: the share of today's minutes left and when they come back, not Claude's numbers", async () => {
  const { brain, config, clock } = open(tmp());
  config.timeZone = "UTC";
  const usage = { fiveHour: { used: 1, resetsAt: START + 3_600_000 }, week: { used: 1, resetsAt: START + 86_400_000 }, at: START };
  brain.setState("usage", JSON.stringify(usage));
  brain.setState("mind", JSON.stringify({ via: "relay", name: "a", model: "a", deep: null, contextWindow: null, limit: { kind: "time", minutesPerDay: 60 } }));
  const w = brain.startWake("t", "m");
  clock.advance(15 * 60_000);
  const c = await connect(brain, config, clock, w.id);
  const got = JSON.parse(text(await c.callTool({ name: "check_energy", arguments: {} })));
  assert.deepEqual(got, { level: 75, fiveHourResetsAt: null, weekResetsAt: null, refillsAt: START + 86_400_000, recentWakeCostsUsd: [0] });
});

test("check_energy with a limit in money: what the engine last heard, when more comes, and why there is none", async () => {
  const { brain, config, clock } = open(tmp());
  brain.setState("usage", JSON.stringify({ fiveHour: { used: 1, resetsAt: START + 1 }, week: { used: 1, resetsAt: START + 2 }, at: START }));
  brain.setState("mind", JSON.stringify({ via: "relay", name: "a", model: "a", deep: null, contextWindow: null, limit: { kind: "money" } }));
  const c = await connect(brain, config, clock, brain.startWake("t", "m").id);
  const check = async (left: object | null) => {
    if (left) brain.setState("money", JSON.stringify({ share: 0.42, opens: true, ending: false, more: null, say: null, spent: 0, ...left }));
    const { recentWakeCostsUsd: _, ...rest } = JSON.parse(text(await c.callTool({ name: "check_energy", arguments: {} })));
    return rest;
  };
  const none = { fiveHourResetsAt: null, weekResetsAt: null };
  assert.deepEqual(await check(null), { level: null, ...none, refillsAt: null, note: "How much is left is not known right now." });
  assert.deepEqual(await check({}), { level: 42, ...none, refillsAt: null });
  const say = "The money for today is used up. More comes at midnight.";
  assert.deepEqual(await check({ share: 0, opens: false, more: START + 5, say }), { level: 0, ...none, refillsAt: START + 5, note: say });
  // told that the money is about to end, it rests with the first call: another one would cost more of it
  fs.writeFileSync(path.join(config.dataDir, "wake-end.json"), JSON.stringify({ wakeId: 1, endsAt: START + 60 * 60_000 }));
  await check({ share: 0.9 });
  assert.match(text(await c.callTool({ name: "rest", arguments: { note: "n" } })), /call rest again/);
  brain.setState("restTurnedBack", "");
  await check({ share: 0.9, ending: true });
  assert.match(text(await c.callTool({ name: "rest", arguments: { note: "n" } })), /^Your note is kept/);
  // left over from an earlier model, it says nothing
  brain.setState("mind", "");
  assert.equal("refillsAt" in (await check(null)), false);
});
