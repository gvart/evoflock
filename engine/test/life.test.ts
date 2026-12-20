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
import type { ModelAdapter, ModelEvent, WakeRequest } from "../src/adapter/types.ts";
import type { Body } from "../src/hardware.ts";
import { describeBody } from "../src/hardware.ts";
import type { FaceState } from "../src/face/server.ts";
import { BIRTH } from "../src/birth.ts";
import { SYSTEM } from "../src/context.ts";
import { Life } from "../src/life.ts";

const START = Date.UTC(2026, 0, 1, 8);
const MIN = 60_000;
const HOUR = 60 * MIN;
const BODY: Body = { memoryMb: 4096, diskFreeMb: 20_000, cpus: 4, screens: [], touch: false, audioOut: false, microphone: false, camera: false };

type Script = (req: WakeRequest) => ModelEvent[] | Promise<ModelEvent[]>;

function setup(adapterOrScripts: ModelAdapter | Script[], limits?: object) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "life-"));
  fs.mkdirSync(path.join(dir, "control", "inbox"), { recursive: true });
  if (limits) fs.writeFileSync(path.join(dir, "control", "limits.json"), JSON.stringify(limits));
  const clock = fakeClock(START);
  const journal = openJournal(dir, clock);
  const brain = new Brain(openBrainDb(dir, clock), clock, journal);
  const inner = Array.isArray(adapterOrScripts) ? fakeAdapter(adapterOrScripts) : adapterOrScripts;
  const requests: WakeRequest[] = [];
  const adapter: ModelAdapter = { run: (req, signal) => (requests.push(req), inner.run(req, signal)) };
  const states: FaceState[] = [];
  const life = new Life({ brain, adapter, config: () => loadConfig(dir, {}), clock, journal, body: BODY, onState: (s) => states.push(s) });
  const ctl = (...p: string[]) => path.join(dir, "control", ...p);
  const step = async () => {
    await life.tick();
    await life.settled();
  };
  const run = async (ms: number, every = MIN) => {
    for (let t = 0; t < ms; t += every) {
      clock.advance(every);
      await step();
    }
  };
  const entries = () =>
    fs.readdirSync(path.join(dir, "journal")).sort().flatMap((f) =>
      fs.readFileSync(path.join(dir, "journal", f), "utf8").trim().split("\n").map((l) => JSON.parse(l)),
    );
  // an inbox file finished `ageMs` ago on the fake clock
  const inbox = (name: string, content: string, ageMs = 5000) => {
    const f = ctl("inbox", name);
    fs.writeFileSync(f, content);
    const t = (clock.now() - ageMs) / 1000;
    fs.utimesSync(f, t, t);
  };
  const newLife = () =>
    new Life({ brain, adapter, config: () => loadConfig(dir, {}), clock, journal, body: BODY, onState: (s) => states.push(s) });
  return { dir, clock, brain, life, requests, states, ctl, step, run, entries, inbox, newLife, journal };
}

const rests = (brain: Brain, clock: { now(): number }, minutes: number, extra: Partial<{ note: string; deepNext: boolean }> = {}): Script =>
  (req) => {
    brain.rest(req.wakeId, { note: extra.note ?? "resting now", nextWakeAt: clock.now() + minutes * MIN, deepNext: extra.deepNext ?? false });
    return [{ type: "text", text: "hello" }];
  };

// waits until aborted, then ends as aborted
const blocking: ModelAdapter = {
  async *run(_req, signal) {
    yield { type: "text", text: "thinking a long time" };
    if (!signal.aborted) await new Promise((r) => signal.addEventListener("abort", r, { once: true }));
    yield { type: "end", reason: "aborted", costUsd: 0 };
  },
};

const usageInfo = (five: number, week: number, fiveReset: number, weekReset: number) => ({
  type: "usage" as const,
  info: { unifiedWindows: { five_hour: { utilization: five, resetsAt: fiveReset / 1000 }, seven_day: { utilization: week, resetsAt: weekReset / 1000 } } },
});

test("the first wake gets the birth text and later wakes do not", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const b = (h.s = setup([(r) => rests(h.s!.brain, h.s!.clock, 30)(r)]));
  await b.step();
  assert.equal(b.requests.length, 1);
  assert.ok(b.requests[0]!.prompt.startsWith(BIRTH), "birth text first");
  assert.ok(b.requests[0]!.prompt.includes(describeBody(BODY)));
  assert.equal(b.requests[0]!.system, SYSTEM);
  assert.equal(b.brain.lastWakes(1)[0]!.reason, "birth");
  await b.run(30 * MIN);
  assert.ok(b.requests.length >= 2);
  assert.ok(!b.requests[1]!.prompt.includes(BIRTH));
  assert.equal(b.requests[1]!.system, SYSTEM);
});

test("rest sets the next wake time, and it wakes then and not before", async () => {
  const holder: { s?: ReturnType<typeof setup> } = {};
  const script: Script = (req) => rests(holder.s!.brain, holder.s!.clock, 30)(req);
  const s = (holder.s = setup([script]));
  await s.step();
  assert.equal(s.requests.length, 1);
  await s.run(29 * MIN);
  assert.equal(s.requests.length, 1, "not before");
  await s.run(1 * MIN);
  assert.equal(s.requests.length, 2, "wakes then");
  assert.equal(s.brain.lastWakes(1)[0]!.reason, "alarm");
  assert.equal(s.brain.lastWakes(2)[1]!.status, "rested");
});

test("no rest call: status unfinished, default 90-minute interval, minimal note", async () => {
  const holder: { s?: ReturnType<typeof setup> } = {};
  const script: Script = (req) => {
    holder.s!.brain.feel({ valence: 0, arousal: 0.5, word: "even", cause: "nothing" }, req.wakeId);
    return [{ type: "text", text: "just looking" }];
  };
  const s = (holder.s = setup([script]));
  await s.step();
  const w = s.brain.lastWakes(1)[0]!;
  assert.equal(w.status, "unfinished");
  assert.equal(w.note, "I stopped without resting.");
  assert.equal(w.nextWakeAt! - w.endedAt!, 90 * MIN);

  // high arousal shortens, low lengthens, by up to 30%
  const hi = (holder.s = setup([(req) => (holder.s!.brain.feel({ valence: 0, arousal: 1, word: "up", cause: "x" }, req.wakeId), [])]));
  await hi.step();
  const wh = hi.brain.lastWakes(1)[0]!;
  assert.equal(wh.nextWakeAt! - wh.endedAt!, Math.round(0.7 * 90 * MIN));
  const lo = (holder.s = setup([(req) => (holder.s!.brain.feel({ valence: 0, arousal: 0, word: "low", cause: "x" }, req.wakeId), [])]));
  await lo.step();
  const wl = lo.brain.lastWakes(1)[0]!;
  assert.equal(wl.nextWakeAt! - wl.endedAt!, Math.round(1.3 * 90 * MIN));
});

test("a wake over 15 minutes is aborted and marked interrupted", async () => {
  const s = setup(blocking);
  await s.life.tick();
  s.clock.advance(14 * MIN);
  await s.life.tick();
  assert.equal(s.brain.lastWakes(1)[0]!.status, "running");
  s.clock.advance(MIN + 1000);
  await s.life.tick();
  await s.life.settled();
  const w = s.brain.lastWakes(1)[0]!;
  assert.equal(w.status, "interrupted");
  assert.equal(w.note, "I stopped without resting.");
  s.clock.advance(w.nextWakeAt! - s.clock.now());
  await s.life.tick();
  assert.equal(s.brain.lastWakes(1)[0]!.reason, "recovery");
  await s.life.stop();
});

test("limit: sleeps until the reported reset; with no reset known, retries after 15, 30, 60 and at most 240 minutes", async () => {
  // reported reset
  const reset = START + 3 * HOUR;
  const a = setup([() => [usageInfo(1, 0.4, reset, START + 5 * 24 * HOUR), { type: "end", reason: "limit", costUsd: 0 }], () => []], { utilizationScale: 1 });
  await a.step();
  assert.equal(a.brain.lastWakes(1)[0]!.status, "limit");
  await a.run(3 * HOUR - MIN);
  assert.equal(a.requests.length, 1, "asleep until the reset");
  await a.run(MIN);
  assert.equal(a.requests.length, 2, "wakes at the reset");

  // no reset known
  const b = setup([() => [{ type: "end", reason: "limit", costUsd: 0 }]]);
  await b.step();
  await b.run(24 * HOUR, 5 * MIN);
  const starts = b.brain.lastWakes(1000).reverse().map((w) => w.startedAt);
  const gaps = starts.slice(1).map((t, i) => (t - starts[i]!) / MIN);
  assert.deepEqual(gaps.slice(0, 6), [15, 30, 60, 120, 240, 240]);
});

test("auth: state is cant-think and no new wake starts until wake-now", async () => {
  const s = setup([() => [{ type: "end", reason: "auth", costUsd: 0, detail: "401" }], () => []]);
  await s.step();
  assert.equal(s.brain.lastWakes(1)[0]!.status, "error");
  assert.equal(s.states.at(-1)!.activity, "cant-think");
  await s.run(2 * 24 * HOUR, 10 * MIN);
  assert.equal(s.requests.length, 1);
  assert.equal(s.states.at(-1)!.activity, "cant-think");
  fs.writeFileSync(s.ctl("wake-now"), "");
  await s.run(MIN);
  assert.equal(s.requests.length, 2);
  assert.equal(s.brain.lastWakes(1)[0]!.reason, "wake-now");
  assert.ok(!fs.existsSync(s.ctl("wake-now")), "wake-now is used up");
});

test("recover closes an open wake as interrupted and tells it how long it was out", async () => {
  const s = setup([() => []]);
  s.brain.startWake("alarm", "sonnet");
  s.clock.advance(2 * HOUR);
  s.life.recover();
  const w = s.brain.lastWakes(1)[0]!;
  assert.equal(w.status, "interrupted");
  assert.equal(w.note, "I stopped without resting.");
  assert.ok(s.entries().some((e) => e.type === "recovered"));
  await s.step();
  assert.equal(s.brain.lastWakes(1)[0]!.reason, "recovery");
  assert.match(s.requests[0]!.prompt, /2 hours/);
  assert.match(s.requests[0]!.prompt, /cut off|unconscious/i);
});

test("pause aborts the current wake and holds; removing it resumes", async () => {
  const s = setup(blocking);
  await s.life.tick();
  fs.writeFileSync(s.ctl("pause"), "");
  await s.life.tick();
  await s.life.settled();
  assert.equal(s.brain.lastWakes(1)[0]!.status, "interrupted");
  assert.ok(s.entries().some((e) => e.type === "paused"));
  await s.run(6 * HOUR, 10 * MIN);
  assert.equal(s.requests.length, 1, "holds while paused");
  fs.rmSync(s.ctl("pause"));
  await s.life.tick();
  assert.ok(s.entries().some((e) => e.type === "resumed"));
  assert.equal(s.requests.length, 2, "resumes");
  await s.life.stop();
  assert.equal(s.brain.lastWakes(1)[0]!.status, "interrupted");
});

test("a message wakes it at once with energy available, and waits without", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const a = (h.s = setup([(r) => rests(h.s!.brain, h.s!.clock, 600)(r), () => []]));
  await a.step();
  a.clock.advance(MIN);
  a.inbox("1.json", JSON.stringify({ text: "hello little one" }));
  await a.step();
  assert.equal(a.requests.length, 2);
  assert.equal(a.brain.lastWakes(1)[0]!.reason, "message");
  assert.match(a.requests[1]!.prompt, /hello little one/);
  assert.equal(a.brain.unread().length, 0);

  // five-hour use above the reserve: no energy
  const h2: { s?: ReturnType<typeof setup> } = {};
  const fiveReset = START + 4 * HOUR;
  const b = (h2.s = setup(
    [(r) => [usageInfo(0.8, 0.1, fiveReset, START + 6 * 24 * HOUR), ...(rests(h2.s!.brain, h2.s!.clock, 600)(r) as ModelEvent[])], () => []],
    { utilizationScale: 1 },
  ));
  await b.step();
  b.inbox("1.json", JSON.stringify({ text: "are you there" }));
  await b.run(3 * HOUR, 10 * MIN);
  assert.equal(b.requests.length, 1, "waits without energy");
  await b.run(HOUR + 10 * MIN, 10 * MIN);
  assert.equal(b.requests.length, 2, "wakes when the reserve frees up");
  assert.equal(b.brain.lastWakes(1)[0]!.reason, "message");
});

test("wake-now ignores the reserve", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const b = (h.s = setup(
    [(r) => [usageInfo(0.8, 0.1, START + 4 * HOUR, START + 6 * 24 * HOUR), ...(rests(h.s!.brain, h.s!.clock, 600)(r) as ModelEvent[])], () => []],
    { utilizationScale: 1 },
  ));
  await b.step();
  b.inbox("1.json", JSON.stringify({ text: "hi" }));
  await b.run(10 * MIN);
  assert.equal(b.requests.length, 1);
  fs.writeFileSync(b.ctl("wake-now"), "");
  await b.run(MIN);
  assert.equal(b.requests.length, 2);
  assert.equal(b.brain.lastWakes(1)[0]!.reason, "wake-now");
});

test("deep_next uses the deep model only at energy 50 or more", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const a = (h.s = setup([(r) => rests(h.s!.brain, h.s!.clock, 10, { deepNext: true })(r), () => []]));
  await a.step();
  assert.equal(a.requests[0]!.model, "sonnet");
  await a.run(10 * MIN);
  assert.equal(a.requests[1]!.model, "opus");

  // a costly first wake: 15 of the 20 dollar budget leaves energy 25
  const h2: { s?: ReturnType<typeof setup> } = {};
  const b = (h2.s = setup([(r) => [...(rests(h2.s!.brain, h2.s!.clock, 10, { deepNext: true })(r) as ModelEvent[]), { type: "end", reason: "done", costUsd: 15 }], () => []]));
  await b.step();
  assert.equal(b.brain.state("ownCostUsd"), "15");
  await b.run(10 * MIN);
  assert.equal(b.requests[1]!.model, "sonnet");
});

test("a malformed inbox file is renamed .bad and the loop continues", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => rests(h.s!.brain, h.s!.clock, 600)(r), () => []]));
  await s.step();
  s.inbox("a.json", "{not json");
  s.inbox("b.json", JSON.stringify({ text: "the good one" }));
  s.clock.advance(MIN);
  await s.step();
  assert.ok(fs.existsSync(s.ctl("inbox", "a.json.bad")));
  assert.ok(!fs.existsSync(s.ctl("inbox", "b.json")));
  assert.ok(s.entries().some((e) => e.type === "inbox-bad"));
  assert.equal(s.requests.length, 2);
  assert.match(s.requests[1]!.prompt, /the good one/);
});

test("two days of scripted life: a fact saved on day one is in a day-two prompt", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const day1: Script = (req) => {
    const b = h.s!.brain;
    b.remember({ kind: "person", text: "My person has a cat called Miso who sleeps on the warm router." }, req.wakeId);
    b.setGoal("Find out more about the cat", "it seems to matter to them", req.wakeId);
    return rests(b, h.s!.clock, 90, { note: "I learned something today." })(req);
  };
  const later: Script = (req) => rests(h.s!.brain, h.s!.clock, 240, { note: "A quiet wake." })(req);
  const s = (h.s = setup([day1, later]));
  await s.step();
  await s.run(2 * 24 * HOUR, 5 * MIN);
  const day2 = s.requests.filter((_r, i) => s.brain.lastWakes(1000).reverse()[i]!.startedAt >= START + 24 * HOUR);
  assert.ok(day2.length > 0);
  assert.ok(day2.some((r) => r.prompt.includes("Miso")));
  for (const r of s.requests) assert.ok(r.prompt.length <= 12_000);
  const types = new Set(s.entries().map((e) => e.type));
  for (const t of ["prompt", "model-text", "decision", "wake-start", "wake-end"]) assert.ok(types.has(t), t);
});

test("a failure while closing a wake is journaled, the wake closed as error, and the loop goes on", async () => {
  const s = setup([() => [], () => []]);
  const orig = s.brain.endWake.bind(s.brain);
  let thrown = false;
  s.brain.endWake = (id, r) => {
    if (!thrown) {
      thrown = true;
      throw new Error("disk full");
    }
    return orig(id, r);
  };
  await s.step();
  assert.ok(s.entries().some((e) => e.type === "wake-error" && e.payload.error === "disk full"));
  assert.equal(s.brain.lastWakes(1)[0]!.status, "error");
  await s.run(3 * HOUR, 10 * MIN);
  assert.equal(s.requests.length >= 2, true, "wakes again later");
});

test("a half-written inbox file is left alone, and imported once complete", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => rests(h.s!.brain, h.s!.clock, 600)(r), () => []]));
  await s.step();
  s.inbox("m.json", '{"text": "half', 500);
  fs.writeFileSync(s.ctl("inbox", "n.json.tmp"), "{");
  await s.step();
  assert.ok(fs.existsSync(s.ctl("inbox", "m.json")), "fresh file untouched");
  assert.ok(fs.existsSync(s.ctl("inbox", "n.json.tmp")), "tmp file untouched");
  assert.ok(!s.entries().some((e) => e.type === "inbox-bad"));
  assert.equal(s.requests.length, 1);
  s.inbox("m.json", '{"text": "half and whole"}', 500);
  s.clock.advance(2000);
  await s.step();
  assert.ok(!fs.existsSync(s.ctl("inbox", "m.json")));
  assert.equal(s.requests.length, 2);
  assert.match(s.requests[1]!.prompt, /half and whole/);
});

test("a wake that ignores the abort is abandoned after 60 s and closed as interrupted", async () => {
  const deaf: ModelAdapter = {
    async *run() {
      yield { type: "text", text: "not listening" };
      await new Promise(() => {});
    },
  };
  const s = setup(deaf);
  await s.life.tick();
  s.clock.advance(15 * MIN + 1000);
  await s.life.tick();
  s.clock.advance(59_000);
  await s.life.tick();
  assert.equal(s.brain.lastWakes(1)[0]!.status, "running");
  s.clock.advance(2000);
  await s.life.tick();
  assert.equal(s.brain.lastWakes(1)[0]!.status, "interrupted");
  assert.ok(s.entries().some((e) => e.type === "wake-abandoned"));
  await s.life.settled(); // nothing left running
});

test("a restart during a limit sleep keeps sleeping and keeps the backoff step", async () => {
  const s = setup([() => [{ type: "end", reason: "limit", costUsd: 0 }]]);
  await s.step();
  const first = s.brain.lastWakes(1)[0]!;
  const life2 = s.newLife();
  life2.recover();
  for (let i = 0; i < 14; i++) {
    s.clock.advance(MIN);
    await life2.tick();
    await life2.settled();
  }
  assert.equal(s.requests.length, 1, "still asleep after restart");
  s.clock.advance(MIN);
  await life2.tick();
  await life2.settled();
  assert.equal(s.requests.length, 2);
  const second = s.brain.lastWakes(1)[0]!;
  assert.equal((second.startedAt - first.startedAt) / MIN, 15);
  assert.equal(second.nextWakeAt! - second.startedAt, 30 * MIN, "backoff step carried over");
});

test("rest without chosen minutes is rescaled by arousal", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([
    (req) => {
      const b = h.s!.brain;
      b.feel({ valence: 0, arousal: 1, word: "up", cause: "x" }, req.wakeId);
      b.rest(req.wakeId, { note: "bye", nextWakeAt: h.s!.clock.now() + 90 * MIN, deepNext: false });
      b.setState("restChoseMinutes", `${req.wakeId}:0`);
      return [];
    },
  ]));
  await s.step();
  const w = s.brain.lastWakes(1)[0]!;
  assert.equal(w.status, "rested");
  assert.equal(w.note, "bye");
  assert.equal(w.nextWakeAt! - w.endedAt!, Math.round(0.7 * 90 * MIN));
});

test("late events from an abandoned wake are not journaled and do not touch the face", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const deaf: ModelAdapter = {
    async *run() {
      yield { type: "text", text: "not listening" };
      await gate;
      yield { type: "text", text: "too late" };
      yield { type: "tool_call", id: "x", name: "say", input: { text: "late words" } };
      yield { type: "end", reason: "done", costUsd: 0 };
    },
  };
  const s = setup(deaf);
  await s.life.tick();
  const id = s.brain.lastWakes(1)[0]!.id;
  s.clock.advance(15 * MIN + 1000);
  await s.life.tick();
  s.clock.advance(61_000);
  await s.life.tick();
  assert.equal(s.brain.wakeById(id)!.status, "interrupted");
  const modelLines = () => s.entries().filter((e) => e.wakeId === id && String(e.type).startsWith("model-")).length;
  const before = modelLines();
  const faces = s.states.length;
  release();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(modelLines(), before, "no late model lines");
  assert.equal(s.states.length, faces, "face unchanged");
  assert.ok(!s.states.some((f) => f.saying === "late words"));
});
