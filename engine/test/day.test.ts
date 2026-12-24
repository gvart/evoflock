import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fakeClock } from "../src/clock.ts";
import { loadConfig } from "../src/config.ts";
import { openBrainDb } from "../src/db.ts";
import { openJournal } from "../src/journal.ts";
import { Brain } from "../src/brain.ts";
import { fakeAdapter } from "../src/adapter/fake.ts";
import type { ModelEvent, WakeRequest } from "../src/adapter/types.ts";
import { Life } from "../src/life.ts";
import { partsFrom } from "../src/schedule.ts";
import { markWork, workNow } from "../src/day.ts";
import { lifeLines, readLife } from "../src/lifespan.ts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { selfTools } from "../src/selftools.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;
const START = Date.UTC(2026, 0, 1, 8);
const CUT: ModelEvent[] = [{ type: "text", text: "hm" }, { type: "end", reason: "error", costUsd: 0 }];

/** One creature on UTC. Each wake rests for `minutes`, unless `how` says otherwise; a long sleep changes nothing. */
function world(limits: object, o: { life?: object; minutes?: number; how?: (req: WakeRequest, n: number) => ModelEvent[] | null; at?: number } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "day-"));
  fs.mkdirSync(path.join(dir, "control", "inbox"), { recursive: true });
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ homeDir: fs.mkdtempSync(path.join(os.tmpdir(), "day-home-")), timeZone: "UTC" }));
  const set = (l: object) => fs.writeFileSync(path.join(dir, "control", "limits.json"), JSON.stringify(l));
  set(limits);
  if (o.life) fs.writeFileSync(path.join(dir, "life.json"), JSON.stringify({ lifeId: 1, bornAt: START, lifespanDays: null, diesAt: null, mode: "with", ...o.life }));
  const clock = fakeClock(o.at ?? START);
  const journal = openJournal(dir, clock);
  const brain = new Brain(openBrainDb(dir, clock), clock, journal);
  const wakes: { at: number; reason: string; prompt: string; system: string }[] = [];
  const sleeps: number[] = [];
  const adapter = fakeAdapter(Array.from({ length: 500 }, () => (req: WakeRequest) => {
    if (req.kind === "sleep") {
      sleeps.push(clock.now());
      return [{ type: "text", text: '{"merges":[],"beliefs":[],"revisions":[],"links":[],"contradictions":[],"self":null}' }] as ModelEvent[];
    }
    wakes.push({ at: clock.now(), reason: brain.wakeById(req.wakeId)!.reason, prompt: req.prompt, system: req.system });
    const other = o.how?.(req, wakes.length);
    if (other) return other;
    brain.rest(req.wakeId, { note: "done", nextWakeAt: clock.now() + (o.minutes ?? 30) * MIN, deepNext: false });
    return [{ type: "text", text: "hello" }] as ModelEvent[];
  }));
  const life = new Life({ brain, adapter, config: () => loadConfig(dir, {}), clock, journal, body: { memoryMb: 1, diskFreeMb: 1, cpus: 1, screens: [], touch: false, audioOut: false, microphone: false, camera: false, desktop: null }, onState: () => {} });
  const step = async () => { await life.tick(); await life.settled(); };
  const run = async (ms: number) => { for (let t = 0; t < ms; t += MIN) { clock.advance(MIN); await step(); } };
  return { dir, set, clock, brain, wakes, sleeps, step, run };
}
const hour = (t: number) => new Date(t).getUTCHours();
const at = (h: number) => `${String(h % 24).padStart(2, "0")}:00`;
/** 24 hours, one letter each: s, r, w, a. */
const day = (letters: string) => ({ schedule: [...letters].map((l, i) => ({ start: at(i), end: at(i + 1), kind: { s: "sleep", r: "rest", w: "work", a: "anything" }[l], profile: l === "s" ? "asleep" : "steady" })) });
const PLAN = day("sssssssrrwwwwwwwrrrraaas");

test("a day of 24 parts is read, each with what it is for; what a kind cannot be is left out", () => {
  const s = partsFrom(PLAN, 60)!.schedule;
  assert.equal(s.length, 24);
  assert.deepEqual([s[0]!.kind, s[7]!.kind, s[9]!.kind, s[20]!.kind], ["sleep", "rest", "work", "anything"]);
  const odd = partsFrom({ schedule: [{ start: "00:00", end: "12:00", profile: "steady", kind: "sleep" }, { start: "12:00", end: "00:00", profile: "steady", kind: "dance" }] }, 60)!.schedule;
  assert.ok(odd.every((p) => !("kind" in p)));
});

test("each wake is told what its hours are for; without a plan it is told nothing", async () => {
  const w = world(PLAN);
  await w.step();
  await w.run(23 * HOUR);
  const told = (h: number) => w.wakes.filter((x) => hour(x.at) === h).at(-1)!.prompt;
  assert.match(told(8), /free time, until 09:00\. No work is asked of you/);
  assert.match(told(12), /time for work, until 13:00\. If your person asked you for something/);
  assert.match(told(21), /This time is yours to fill, until 22:00/);
  assert.ok(w.wakes.every((x) => hour(x.at) >= 7 && hour(x.at) < 23), "asleep from 23 to 7");
  const plain = world({});
  await plain.step();
  await plain.run(3 * HOUR);
  assert.doesNotMatch(plain.wakes.at(-1)!.prompt, /free time|time for work|yours to fill|on call/);
  assert.match(plain.wakes.at(-1)!.system, /Nobody gives you tasks/);
});

test("its long sleep falls in the hours for sleep, by day too, and ends with them", async () => {
  // a night shift: nobody would call 9 to 17 a night
  const w = world(day("wwwwwwwwwssssssssrrrrwww"), { at: START - 6 * HOUR });
  await w.step();
  await w.run(3 * 24 * HOUR);
  assert.ok(w.sleeps.length >= 2);
  for (const t of w.sleeps) assert.equal(hour(t), 9);
  assert.ok(w.wakes.every((x) => hour(x.at) < 9 || hour(x.at) >= 17));
  assert.ok(w.wakes.some((x) => hour(x.at) === 17), "up when they are over");
});

test("no clock wakes it for the last minutes of a part", async () => {
  const w = world(PLAN, { minutes: 57, at: START + HOUR });
  await w.step();
  await w.run(4 * HOUR);
  assert.ok(w.wakes.slice(1).every((x) => (x.at % HOUR) <= 55 * MIN), w.wakes.map((x) => new Date(x.at).toISOString()).join());
});

test("on call: it is born, then sleeps until somebody writes, also in hours that were for sleep, and still has its long sleep", async () => {
  const w = world({ ...PLAN, onCall: true });
  await w.step();
  assert.equal(w.wakes.length, 1);
  await w.run(3 * 24 * HOUR);
  assert.equal(w.wakes.length, 1, "no clock woke it");
  assert.equal(w.sleeps.length, 1, "one long sleep after a day with a wake, none after days without");
  w.clock.advance(18 * HOUR); // 02:00
  await w.step();
  w.brain.receive("find me a train");
  await w.step();
  assert.equal(w.wakes.length, 2);
  assert.equal(w.wakes[1]!.reason, "message");
  assert.match(w.wakes[1]!.prompt, /You are on call/);
  assert.doesNotMatch(w.wakes[1]!.system, /Nobody gives you tasks/);
  // its hours come back when it is not on call any more
  w.set({ ...PLAN, onCall: false });
  await w.run(24 * HOUR);
  assert.ok(w.wakes.length > 5);
  assert.ok(w.wakes.slice(2).every((x) => hour(x.at) >= 7 && hour(x.at) < 23));
});

test("on call it goes on with a wake that was cut off, and sleeps once that is done", async () => {
  const w = world({ onCall: true }, { how: (_r, n) => (n === 2 ? CUT : null) });
  await w.step();
  w.brain.receive("a long job");
  await w.step();
  assert.equal(w.wakes.length, 2);
  await w.run(4 * HOUR);
  assert.equal(w.wakes.length, 3);
  await w.run(12 * HOUR);
  assert.equal(w.wakes.length, 3);
});

test("one that lives on its own is never on call: nobody could wake it", () => {
  const w = world({ ...PLAN, onCall: true }, { life: { mode: "alone" } });
  const c = loadConfig(w.dir, {});
  assert.equal(c.onCall, false);
  assert.equal(c.schedule.length, 24);
});

test("on call, a wake lasts as long as its own day allows", () => {
  const p = (maxWakeMinutes: number | null) => ({ onCall: true, profiles: { p1: { maxWakeMinutes, maxRestMinutes: 5 } }, schedule: [{ start: "00:00", end: "06:00", profile: "asleep" }, { start: "06:00", end: "00:00", profile: "p1" }] });
  assert.equal(loadConfig(world(p(20)).dir, {}).schedule[0]!.maxWakeMinutes, 20);
  assert.equal(loadConfig(world(p(null)).dir, {}).schedule[0]!.maxWakeMinutes, 60);
  assert.equal(loadConfig(world({ onCall: true, schedule: [{ start: "00:00", end: "00:00", profile: "asleep" }] }).dir, {}).schedule[0]!.maxWakeMinutes, 60);
});

test("a first task becomes a goal once, is told at birth, and comes first in the hours for work", async () => {
  const w = world(PLAN, { life: { task: "Answer my mail" }, how: (_r, n) => (n === 1 ? [{ type: "end", reason: "error", costUsd: 0 }] : null) });
  await w.step();
  assert.match(w.wakes[0]!.prompt, /You have no name yet\. You run on/);
  assert.match(w.wakes[0]!.prompt, /has something for you to do, kept in your goals: \[1\] "Answer my mail"/);
  assert.doesNotMatch(w.wakes[0]!.system, /Nobody gives you tasks/);
  await w.run(5 * HOUR);
  assert.equal(w.brain.goals("active").length, 1, "a birth that is given again does not take it twice");
  assert.match(w.wakes.at(-1)!.prompt, /time for work.*Your person gave you this to do, kept in your goals: \[1\] "Answer my mail"/);
  w.brain.updateGoal(1, { status: "done" }, 1);
  await w.run(HOUR);
  assert.match(w.wakes.at(-1)!.prompt, /If there is nothing to do, do what you like/);
});

test("a goal its person asked for is work; its own is not; and rest on call promises no time", async () => {
  const w = world({ onCall: true });
  const id = w.brain.startWake("message", "m").id;
  const client = new Client({ name: "t", version: "0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([selfTools(w.brain, loadConfig(w.dir, {}), w.clock, id).connect(a), client.connect(b)]);
  await client.callTool({ name: "set_goal", arguments: { text: "paint", reason: "joy" } });
  await client.callTool({ name: "set_goal", arguments: { text: "book a train", reason: "they asked", asked: true } });
  assert.deepEqual(workNow(w.brain).map((g) => g.text), ["book a train"]);
  markWork(w.brain, 1);
  assert.equal(workNow(w.brain).length, 2);
  const r = (await client.callTool({ name: "rest", arguments: { note: "done", minutes: 30 } })) as { content: { text: string }[] };
  assert.match(r.content[0]!.text, /You are on call: you sleep until your person writes/);
});

test("days on pause are not days of its life", () => {
  const DAY = 24 * HOUR;
  const w = world({}, { life: { lifespanDays: 10, diesAt: START + 13 * DAY, pausedMs: 3 * DAY } });
  const text = lifeLines(readLife(w.dir)!, START + 4.5 * DAY, "UTC");
  assert.match(text, /today is day 2 of 10\. You were on pause for 3 days in all, which are not counted\./);
});
