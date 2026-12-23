import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { ModelAdapter } from "../src/adapter/types.ts";
import { Brain } from "../src/brain.ts";
import { fakeClock } from "../src/clock.ts";
import { loadConfig } from "../src/config.ts";
import { localStamp, span } from "../src/context.ts";
import { openBrainDb } from "../src/db.ts";
import { openJournal } from "../src/journal.ts";
import { Life } from "../src/life.ts";
import { selfTools } from "../src/selftools.ts";

// What rest tells, against when the real engine wakes it next: a real Life, whose model calls the real tool.
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const DAYTIME = {
  schedule: [{ start: "09:00", end: "21:00", profile: "p1" }, { start: "21:00", end: "09:00", profile: "asleep" }],
  profiles: { p1: { maxWakeMinutes: 60, maxRestMinutes: null } },
};
const QWEN = (minutesPerDay: number) => ({ via: "relay", name: "qwen3:8b", model: "qwen3:8b", deep: null, contextWindow: null, limit: { kind: "time", minutesPerDay } });
type World = { brain: Brain; clock: ReturnType<typeof fakeClock>; dir: string };

/** One wake at `at` that rests with `args`; then time passes until the next wake. */
async function restAndWake(o: { at: number; args?: object; limits?: object; zone?: string; mind?: object; now?: boolean; life?: object; before?: (w: World, id: number) => void; sleepDue?: boolean; money?: object }) {
  const zone = o.zone ?? "UTC";
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "told-"));
  const ctl = path.join(dir, "control");
  fs.mkdirSync(path.join(ctl, "inbox"), { recursive: true });
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ homeDir: path.join(dir, "home"), timeZone: zone }));
  if (o.limits) fs.writeFileSync(path.join(ctl, "limits.json"), JSON.stringify(o.limits));
  if (o.mind) fs.writeFileSync(path.join(ctl, "mind.json"), JSON.stringify(o.mind));
  if (o.life) fs.writeFileSync(path.join(dir, "life.json"), JSON.stringify(o.life));
  if (o.now) fs.writeFileSync(path.join(ctl, "wake-now"), "");
  const clock = fakeClock(o.at);
  const journal = openJournal(dir, clock);
  const brain = new Brain(openBrainDb(dir, clock), clock, journal);
  brain.setState("born", "1");
  if (o.sleepDue) {
    // it woke 21 hours ago for the first time and has not slept since
    clock.advance(-21 * HOUR);
    brain.rest(brain.startWake("birth", "m").id, { note: "first", nextWakeAt: o.at, deepNext: false });
    brain.endWake(1, { status: "rested", costUsd: 0, weekDelta: 0 });
    clock.advance(21 * HOUR);
  }
  const wakes: { kind: string; at: number }[] = [];
  let told = "";
  // the money it was given for its first wake is gone after it, until more comes
  const left = () => {
    const l = { share: 0.5, opens: true, ending: false, more: null as number | null, say: null, spent: 0 };
    return wakes.length ? { ...l, ...o.money, opens: clock.now() >= ((o.money as { more?: number }).more ?? 0) } : l;
  };
  const adapter: ModelAdapter = {
    async *run(req) {
      wakes.push({ kind: req.kind, at: clock.now() });
      if (told) return void (yield { type: "end" as const, reason: "done" as const, costUsd: 0 });
      o.before?.({ brain, clock, dir }, req.wakeId);
      if (o.money) brain.setState("money", JSON.stringify(left()));
      const [a, b] = InMemoryTransport.createLinkedPair();
      const client = new Client({ name: "t", version: "0" });
      await Promise.all([selfTools(brain, loadConfig(dir, {}), clock, req.wakeId).connect(a), client.connect(b)]);
      const rest = async () => ((await client.callTool({ name: "rest", arguments: { note: "enough", ...o.args } })) as { content: { text: string }[] }).content[0]!.text;
      told = await rest();
      if (/call rest again/.test(told)) told = await rest();
      yield { type: "text" as const, text: "resting" };
      yield { type: "end" as const, reason: "done" as const, costUsd: 0 };
    },
  };
  const life = new Life({ brain, adapter, config: () => loadConfig(dir, {}), clock, journal, body: { memoryMb: 1, diskFreeMb: 1, cpus: 1, screens: [], touch: false, audioOut: false, microphone: false, camera: false, desktop: null }, onState: () => {}, ...(o.money ? { purse: { now: left, ask: async () => left() } } : {}) });
  const step = async () => { await life.tick(); await life.settled(); };
  await step();
  const rested = clock.now();
  for (let i = 0; i < 3 * 24 * 60 && !wakes.slice(1).some((w) => w.kind === "wake"); i++) { clock.advance(MIN); await step(); }
  const next = wakes.slice(1).find((w) => w.kind === "wake")!.at;
  return { told, next, slept: wakes.slice(1).some((w) => w.kind === "sleep"), at: (t: number) => localStamp(t, zone).slice(11), in: (t: number) => span(t - rested) };
}
const LATER = " A long sleep or little energy can make it later";
const DONE = " Nothing more is needed: this wake can end now.";
const says = (r: Awaited<ReturnType<typeof restAndWake>>, more = `${LATER}, a message sooner.`) =>
  `Your note is kept. You will wake again at ${r.at(r.next)} at the earliest, in ${r.in(r.next)}.${more}${DONE}`;

test("the time told is the next wake: minutes it chose", async () => {
  const r = await restAndWake({ at: Date.UTC(2026, 0, 1, 10), args: { minutes: 45 }, limits: DAYTIME });
  assert.equal(r.next, Date.UTC(2026, 0, 1, 10, 45));
  assert.equal(r.told, says(r));
});

test("the time told is the next wake: a rest that ends in a part it sleeps through", async () => {
  const r = await restAndWake({ at: Date.UTC(2026, 0, 1, 20, 40), args: { minutes: 60 }, limits: DAYTIME });
  assert.equal(r.next, Date.UTC(2026, 0, 2, 9));
  assert.equal(r.told, says(r));
});

test("the time told is the next wake: two parts in a row that it sleeps through", async () => {
  const r = await restAndWake({
    at: Date.UTC(2026, 0, 1, 20, 40), args: { minutes: 60 },
    limits: { ...DAYTIME, schedule: [{ start: "09:00", end: "21:00", profile: "p1" }, { start: "21:00", end: "03:00", profile: "asleep" }, { start: "03:00", end: "09:00", profile: "asleep" }] },
  });
  assert.equal(r.next, Date.UTC(2026, 0, 2, 9));
  assert.equal(r.told, says(r));
});

test("the time told is the next wake: no minutes given, calm or stirred up", async () => {
  const waits = [];
  for (const arousal of [null, 0, 1]) {
    const at = Date.UTC(2026, 0, 1, 10);
    const r = await restAndWake({ at, limits: DAYTIME, before: (w, id) => { if (arousal !== null) w.brain.feel({ valence: 0, arousal, word: "x", cause: "y" }, id); } });
    // the engine looks every minute here
    assert.ok(r.told.startsWith(`Your note is kept. You will wake again at `), r.told);
    const told = /at (\d\d):(\d\d) at the earliest/.exec(r.told)!;
    const t = Date.UTC(2026, 0, 1, Number(told[1]), Number(told[2]));
    assert.ok(r.next >= t && r.next - t <= MIN, `${r.told} woke ${r.at(r.next)}`);
    waits.push(r.next - at);
  }
  assert.ok(waits[1]! > waits[0]! && waits[0]! > waits[2]!, String(waits));
});

test("the time told is never too late: a long sleep that is due comes first, and it says one can", async () => {
  const at = Date.UTC(2026, 0, 1, 23);
  const r = await restAndWake({ at, args: { minutes: 30 }, sleepDue: true, now: true });
  assert.ok(r.slept);
  assert.ok(r.next > at + 30 * MIN);
  assert.match(r.told, /You will wake again at 23:30 at the earliest, in 30 min\. A long sleep or little energy can make it later, a message sooner\./);
});

test("the time told is the next wake: the day's minutes used up, so at midnight; no message helps", async () => {
  // woken by hand, which goes over them
  const r = await restAndWake({ at: Date.UTC(2026, 0, 1, 15), args: { minutes: 30 }, mind: QWEN(60), now: true, before: (w) => w.clock.advance(61 * MIN) });
  assert.equal(r.next, Date.UTC(2026, 0, 2));
  assert.equal(r.told, says(r, `${LATER}.`));
});

test("the time told is the next wake: the day's minutes used up, and midnight is in a part it sleeps through", async () => {
  const r = await restAndWake({ at: Date.UTC(2026, 0, 1, 15), args: { minutes: 30 }, limits: DAYTIME, mind: QWEN(60), now: true, before: (w) => w.clock.advance(61 * MIN) });
  assert.equal(r.next, Date.UTC(2026, 0, 2, 9));
  assert.equal(r.told, says(r, `${LATER}.`));
});

test("the time told is the next wake: the last one, at the end of its life, which nothing makes later", async () => {
  const at = Date.UTC(2026, 0, 1, 20, 40), diesAt = Date.UTC(2026, 0, 1, 22);
  const life = { lifeId: 1, bornAt: diesAt - DAY, lifespanDays: 1, diesAt, mode: "with", inheritedNote: null };
  const r = await restAndWake({ at, args: { minutes: 60 }, limits: DAYTIME, life });
  assert.equal(r.next, diesAt);
  assert.equal(r.told, `Your note is kept. You will wake again at 22:00, in 1 h 20 min. A message can make it sooner.${DONE}`);
  const alone = await restAndWake({ at, args: { minutes: 60 }, limits: DAYTIME, life: { ...life, mode: "alone" } });
  assert.equal(alone.told, `Your note is kept. You will wake again at 22:00, in 1 h 20 min.${DONE}`);
});

test("the time told is the next wake: in its own zone, where the parts of the day are too", async () => {
  // 20:40 in Tokyo is 11:40 UTC
  const r = await restAndWake({ at: Date.UTC(2026, 0, 1, 11, 40), args: { minutes: 60 }, limits: DAYTIME, zone: "Asia/Tokyo" });
  assert.equal(r.next, Date.UTC(2026, 0, 2));
  assert.match(r.told, /at 09:00 at the earliest, in 12 h 20 min\./);
  assert.equal(r.told, says(r));
});

test("one that lives on its own is not told that a message may come", async () => {
  const at = Date.UTC(2026, 0, 1, 10);
  const r = await restAndWake({ at, args: { minutes: 45 }, life: { lifeId: 1, bornAt: at - HOUR, lifespanDays: null, diesAt: null, mode: "alone", inheritedNote: null } });
  assert.equal(r.told, says(r, `${LATER}.`));
});

test("a rest without minutes never ends before the time told, also when it gets stirred up after it", async () => {
  const at = Date.UTC(2026, 0, 1, 10);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "told-"));
  const clock = fakeClock(at);
  const journal = openJournal(dir, clock);
  const brain = new Brain(openBrainDb(dir, clock), clock, journal);
  let stored = 0;
  const adapter: ModelAdapter = {
    async *run(req) {
      const [a, b] = InMemoryTransport.createLinkedPair();
      const client = new Client({ name: "t", version: "0" });
      await Promise.all([selfTools(brain, loadConfig(dir, {}), clock, req.wakeId).connect(a), client.connect(b)]);
      for (let i = 0; i < 2; i++) await client.callTool({ name: "rest", arguments: { note: "enough" } });
      stored = brain.wakeById(req.wakeId)!.nextWakeAt!;
      brain.feel({ valence: 0, arousal: 1, word: "awake again", cause: "an idea" }, req.wakeId);
      yield { type: "end" as const, reason: "done" as const, costUsd: 0 };
    },
  };
  const life = new Life({ brain, adapter, config: () => ({ ...loadConfig(dir, {}), homeDir: path.join(dir, "home") }), clock, journal, body: { memoryMb: 1, diskFreeMb: 1, cpus: 1, screens: [], touch: false, audioOut: false, microphone: false, camera: false, desktop: null }, onState: () => {} });
  await life.tick();
  await life.settled();
  assert.ok(stored > at + 90 * MIN);
  assert.equal(brain.lastWakes(1)[0]!.nextWakeAt, stored);
});

const PAID = { ...QWEN(1), limit: { kind: "money" } };
test("the time told is the next wake: the money is used up, so when more comes; no message helps", async () => {
  const more = Date.UTC(2026, 0, 2);
  const r = await restAndWake({ at: Date.UTC(2026, 0, 1, 15), args: { minutes: 30 }, mind: PAID, money: { more } });
  assert.equal(r.next, more);
  assert.equal(r.told, says(r, `${LATER}.`));
});

test("the time told is the next wake: the last one, which with a limit in money comes 15 minutes before the end", async () => {
  const at = Date.UTC(2026, 0, 1, 20, 40), diesAt = Date.UTC(2026, 0, 1, 22);
  const life = { lifeId: 1, bornAt: diesAt - DAY, lifespanDays: 1, diesAt, mode: "with", inheritedNote: null };
  const r = await restAndWake({ at, args: { minutes: 300 }, mind: PAID, money: { more: diesAt + HOUR }, life });
  assert.equal(r.next, diesAt - 15 * MIN);
  assert.equal(r.told, `Your note is kept. You will wake again at 21:45, in 1 h 5 min.${DONE}`);
});
