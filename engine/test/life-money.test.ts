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
import type { ModelAdapter, ModelEvent, WakeRequest } from "../src/adapter/types.ts";
import type { Body } from "../src/hardware.ts";
import type { FaceState } from "../src/face/server.ts";
import { Life } from "../src/life.ts";
import type { Mind } from "../src/mind.ts";
import { nudge } from "../src/nudge.ts";
import type { Left } from "../src/purse.ts";

// A creature whose model has a limit in money, and an answer to "what is left" that each test sets.
const START = Date.UTC(2026, 0, 1, 8);
const MIDNIGHT = Date.UTC(2026, 0, 2);
const MIN = 60_000;
const HOUR = 60 * MIN;
const BODY: Body = { memoryMb: 4096, diskFreeMb: 20_000, cpus: 4, screens: [], touch: false, audioOut: false, microphone: false, camera: false, desktop: null };
const MONEY: Mind = { via: "relay", name: "z/plain", model: "z-plain", deep: null, contextWindow: 64_000, limit: { kind: "money" } };
const HOURS: Mind = { ...MONEY, limit: { kind: "time", minutesPerDay: 1440 } };
const OPUS: Mind = { via: "claude", name: "Claude Opus", model: "opus", deep: null, contextWindow: null, limit: { kind: "usage" } };
const LEFT: Left = { share: 0.8, opens: true, ending: false, more: null, say: null, spent: 0 };
const NONE: Left = { ...LEFT, share: 0, opens: false, ending: true, more: MIDNIGHT };
const text = (t = "hm"): ModelEvent => ({ type: "text", text: t });
const did = (name = "Bash"): ModelEvent[] => [{ type: "tool_call", id: "1", name, input: {} }, { type: "tool_result", id: "1", output: "ok", isError: false }];

type World = ReturnType<typeof world>;
type Run = (req: WakeRequest, w: World, signal: AbortSignal) => AsyncIterable<ModelEvent>;
function world(run: Run, o: { mind?: Mind | null; limits?: object; diesAt?: number; purse?: false; secrets?: string[] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "life-money-"));
  const ctl = (f: string) => path.join(dir, "control", f);
  fs.mkdirSync(ctl("inbox"), { recursive: true });
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ homeDir: path.join(dir, "home"), timeZone: "UTC" }));
  fs.writeFileSync(ctl("limits.json"), JSON.stringify({ schedule: [{ start: "00:00", end: "00:00", share: 1, maxWakeMinutes: 480, maxRestMinutes: 1440 }], ...o.limits }));
  if (o.mind !== null) fs.writeFileSync(ctl("mind.json"), JSON.stringify(o.mind ?? MONEY));
  if (o.diesAt) fs.writeFileSync(path.join(dir, "life.json"), JSON.stringify({ lifeId: 1, bornAt: o.diesAt - 24 * HOUR, lifespanDays: 1, diesAt: o.diesAt, mode: "with" }));
  const clock = fakeClock(START);
  const journal = openJournal(dir, clock);
  const brain = new Brain(openBrainDb(dir, clock), clock, journal);
  const money: { left: Left | null; asked: { at: number; since?: number }[] } = { left: LEFT, asked: [] };
  let last: Left | null = null;
  const purse = {
    now: () => last,
    ask: async (since?: number) => {
      money.asked.push({ at: clock.now(), ...(since === undefined ? {} : { since }) });
      return (last = money.left && { ...money.left, spent: since === undefined ? 0 : money.left.spent });
    },
  };
  const requests: (WakeRequest & { at: number })[] = [];
  const adapter: ModelAdapter = { run: (req, signal) => (requests.push({ ...req, at: clock.now() }), run(req, w, signal)) };
  const states: FaceState[] = [];
  const life = new Life({ brain, adapter, config: () => loadConfig(dir, {}), clock, journal, body: BODY, onState: (s) => states.push(s), secrets: () => o.secrets ?? [], claudePays: "plan", ...(o.purse === false ? {} : { purse }) });
  // whoever waits for something gets its turn
  const turn = () => new Promise<void>((r) => setImmediate(r));
  const step = async () => {
    await life.tick();
    await turn();
  };
  const pass = async (ms: number, every = MIN) => {
    for (let t = 0; t < ms; t += every) {
      clock.advance(every);
      await step();
    }
  };
  const entries = (type?: string) =>
    fs.readdirSync(path.join(dir, "journal")).sort().flatMap((f) => fs.readFileSync(path.join(dir, "journal", f), "utf8").trim().split("\n").map((l) => JSON.parse(l))).filter((e) => !type || e.type === type);
  const rest = (id: number, minutes: number, note = "enough") => brain.rest(id, { note, nextWakeAt: clock.now() + minutes * MIN, deepNext: false });
  /** it has lived: the next wake is no birth, and comes in `minutes` */
  const lived = (minutes: number) => {
    const { id } = brain.startWake("alarm", "m");
    rest(id, minutes, "before");
    brain.endWake(id, { status: "rested", costUsd: 0, weekDelta: 0 });
    brain.setState("born", "1");
  };
  const wake = () => brain.lastWakes(1)[0]!;
  const w = { purse, adapter, dir, ctl, clock, brain, life, money, requests, states, step, pass, entries, rest, lived, wake, turn, notice: () => nudge(path.join(dir, "wake-end.json"), clock.now()), ended: () => { try { return JSON.parse(fs.readFileSync(path.join(dir, "ended.json"), "utf8")); } catch { return null; } } };
  return w;
}
const aborted = (signal: AbortSignal) => signal.aborted || new Promise((r) => signal.addEventListener("abort", r, { once: true }));
/** speaks, then goes on until it is stopped */
const blocks: Run = async function* (_req, _w, signal) {
  yield text();
  await aborted(signal);
  yield { type: "end", reason: "aborted", costUsd: 0 };
};
const rests = (minutes: number, long = 0): Run => async function* (req, w) {
  w.clock.advance(long);
  if (req.kind === "sleep") yield text("{}");
  else {
    yield text();
    w.rest(req.wakeId, minutes);
  }
  yield { type: "end", reason: "done", costUsd: 0 };
};
const decisions = (w: World) => w.entries("decision").map((e) => e.payload).filter((p) => p.decision === "waiting");

test("no money: an alarm, a message, wake-now and a due sleep all wait until more comes", async () => {
  const ways: [string, (w: World) => void][] = [
    ["alarm", (w) => w.lived(10)],
    ["message", (w) => (w.lived(5000), w.brain.receive("hello"))],
    ["wake-now", (w) => (w.lived(5000), fs.writeFileSync(w.ctl("wake-now"), ""))],
  ];
  for (const [reason, set] of ways) {
    const w = world(rests(5000));
    set(w);
    w.money.left = NONE;
    await w.pass(16 * HOUR - MIN);
    assert.equal(w.requests.length, 0, reason);
    assert.deepEqual(decisions(w)[0], { decision: "waiting", reason: `${reason}: money`, until: MIDNIGHT });
    assert.ok(decisions(w).every((d) => /: money$/.test(d.reason)));
    if (reason === "wake-now") assert.ok(fs.existsSync(w.ctl("wake-now")), "it is still asked for");
    w.money.left = LEFT;
    await w.pass(3 * MIN);
    assert.deepEqual(w.requests.map((r) => r.kind), ["wake"], reason);
    assert.equal(w.wake().reason, reason);
  }
  // awake 20 hours ago for the first time, and not asleep since: the sleep is due, then overdue
  const w = world(rests(5000));
  w.lived(5);
  w.money.left = NONE;
  await w.pass(47 * HOUR, 5 * MIN);
  assert.equal(w.requests.length, 0);
  assert.deepEqual(w.entries("sleep-end"), [], "it is not passed over either");
  assert.equal(decisions(w).at(-1)!.reason, "sleep: money");
  w.money.left = LEFT;
  await w.pass(5 * MIN);
  assert.deepEqual(w.requests.map((r) => r.kind), ["sleep"]);
});

for (const by of ["alarm", "wake-now"]) {
  test(`it hears "ending" (${by}): the notice comes after the next tool call, there is time for rest, and the wake ends as rested`, async () => {
    const h: { rest?: () => void } = {};
    const w = world(async function* (req, w) {
      yield text();
      await new Promise<void>((r) => (h.rest = r));
      w.rest(req.wakeId, 30, "more tomorrow");
      yield { type: "end", reason: "done", costUsd: 0 };
    });
    w.lived(by === "alarm" ? 1 : 5000);
    if (by === "wake-now") fs.writeFileSync(w.ctl("wake-now"), "");
    await w.pass(MIN);
    assert.equal(w.wake().reason, by);
    await w.pass(20 * MIN);
    assert.equal(w.notice(), null);
    w.money.left = { ...LEFT, share: 0.1, ending: true };
    await w.pass(10_000, 1000);
    const [ending, ...more] = w.entries("wake-ending");
    assert.equal(more.length, 0);
    assert.equal(ending.payload.why, "quota");
    assert.ok(ending.payload.endsAt <= w.clock.now() + 3 * MIN && ending.payload.endsAt > w.clock.now() + 2 * MIN);
    assert.match(w.notice()!, /^About 3 minutes of this wake are left .* because what is left for now is only enough to finish well; it refills over time\. Finish what you are doing, save what matters, and call rest/);
    w.money.left = NONE;
    await w.pass(MIN);
    assert.equal(w.entries("wake-abort").length, 0);
    h.rest!();
    await w.step();
    assert.deepEqual([w.wake().status, w.wake().note], ["rested", "more tomorrow"]);
    await w.pass(HOUR);
    assert.equal(w.requests.length, 1, "and the next one waits for money");
  });
}

test("one that does not rest after the notice is stopped 3 minutes later", async () => {
  const w = world(blocks);
  w.lived(1);
  await w.pass(MIN);
  w.money.left = { ...LEFT, ending: true };
  await w.pass(3 * MIN + 10_000, 5000);
  assert.deepEqual(w.entries("wake-abort").map((e) => e.payload), [{ why: "limit" }]);
  assert.equal(w.wake().status, "interrupted");
});

test("no answer about money: no wake starts, and a running one goes on", async () => {
  const w = world(blocks);
  w.lived(1);
  w.money.left = null;
  await w.pass(HOUR, 1000);
  assert.equal(w.requests.length, 0);
  assert.ok(w.money.asked.length >= 59 && w.money.asked.length <= 61, `once a minute: ${w.money.asked.length}`);
  assert.equal(decisions(w)[0]!.until, START + MIN + MIN);
  w.money.left = LEFT;
  await w.pass(MIN, 1000);
  assert.equal(w.requests.length, 1);
  w.money.left = null;
  await w.pass(HOUR);
  assert.deepEqual([w.wake().status, w.entries("wake-ending").length], ["running", 0]);
  await w.life.stop();
  const none = world(blocks, { purse: false });
  none.lived(1);
  await none.pass(HOUR);
  assert.equal(none.requests.length, 0, "nor without anybody to ask");
});

test("a time that has passed, or none, is asked about again a minute later, not each second", async () => {
  for (const more of [START - HOUR, null]) {
    const w = world(blocks);
    w.lived(1);
    w.money.left = { ...NONE, more };
    await w.pass(30 * MIN, 1000);
    assert.equal(w.requests.length, 0);
    assert.ok(w.money.asked.length <= 31, String(w.money.asked.length));
  }
});

test("it asks before and after a wake, every 5 seconds in it and once a minute otherwise; one without a limit in money never does", async () => {
  const w = world(blocks);
  w.lived(10);
  await w.pass(10 * MIN - 1000, 1000);
  assert.equal(w.money.asked.length, 10);
  w.money.asked.length = 0;
  await w.pass(1000, 1000);
  const woke = w.clock.now();
  assert.deepEqual(w.money.asked, [{ at: woke }], "right before it wakes");
  await w.pass(MIN, 1000);
  assert.deepEqual(w.money.asked.slice(1).map((a) => (a.at - woke) / 1000), [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60]);
  await w.life.stop();
  assert.deepEqual(w.money.asked.at(-1), { at: w.clock.now(), since: woke });
  for (const mind of [HOURS, OPUS, null]) {
    const o = world(rests(30), { mind });
    o.money.left = NONE;
    await o.step();
    await o.pass(26 * HOUR, 5 * MIN);
    assert.ok(o.requests.length > 10);
    assert.deepEqual(o.money.asked, []);
    assert.equal(o.brain.state("money"), null);
  }
});

test("a wake that was stopped, and one that ended by itself, both show what was counted; no answer is 0 and a line, never a guess", async () => {
  const w = world(rests(10));
  w.brain.startWake("alarm", "m");
  w.brain.endWake(1, { status: "rested", costUsd: 3, weekDelta: 0 }); // what a guess would go by
  w.brain.setState("born", "1");
  w.money.left = { ...LEFT, spent: 0.42 };
  fs.writeFileSync(w.ctl("wake-now"), "");
  await w.step();
  assert.deepEqual([w.wake().status, w.wake().costUsd], ["rested", 0.42]);
  const b = world(blocks);
  b.money.left = { ...LEFT, spent: 0.3 };
  await b.step();
  await b.pass(MIN);
  fs.writeFileSync(b.ctl("pause"), "");
  await b.step();
  assert.deepEqual([b.wake().status, b.wake().costUsd], ["interrupted", 0.3]);
  fs.rmSync(b.ctl("pause"));
  await b.pass(3 * HOUR);
  b.money.left = null;
  await b.life.stop();
  assert.deepEqual([b.brain.lastWakes(2)[0]!.costUsd, b.entries("cost-unknown").map((e) => e.wakeId)], [0, [2]]);
});

test("one that does not stop when told, and one the power cut off", async () => {
  const w = world(async function* () {
    yield text();
    await new Promise(() => {});
  });
  w.money.left = { ...LEFT, spent: 0.2 };
  await w.step();
  fs.writeFileSync(w.ctl("pause"), "");
  await w.step();
  await w.pass(2 * MIN);
  assert.deepEqual([w.wake().status, w.wake().costUsd], ["interrupted", 0.2]);
  const b = world(blocks);
  await b.step();
  await b.pass(MIN);
  b.brain.setState("mind", JSON.stringify(MONEY));
  const again = new Life({ brain: b.brain, adapter: { run: () => { throw new Error("no"); } }, config: () => loadConfig(b.dir, {}), clock: b.clock, journal: openJournal(b.dir, b.clock), body: BODY, onState: () => {} });
  again.recover();
  assert.deepEqual([b.wake().status, b.wake().costUsd, b.entries("cost-unknown").length], ["interrupted", 0, 1]);
});

const spent402: ModelEvent = { type: "end", reason: "limit", costUsd: 0, detail: "402 The money for today is used up." };
test("after an end by the limit the next wake is when more comes; without such a time it waits as after any limit", async () => {
  const w = world(async function* () {
    yield text();
    w.money.left = NONE;
    yield spent402;
  });
  await w.step();
  assert.deepEqual([w.wake().status, w.wake().nextWakeAt], ["limit", MIDNIGHT]);
  await w.pass(16 * HOUR - MIN);
  assert.equal(w.requests.length, 1);
  w.money.left = LEFT;
  await w.pass(2 * MIN);
  assert.equal(w.requests.length, 2);
  // it says that a wake could start, and refuses each call all the same: no credit, for one
  const b = world(async function* () { yield spent402; });
  await b.step();
  assert.equal(b.wake().nextWakeAt, START + 15 * MIN);
  await b.pass(14 * MIN);
  assert.equal(b.requests.length, 1);
  await b.pass(MIN);
  assert.equal(b.requests.length, 2);
  assert.equal(b.wake().nextWakeAt, b.clock.now() + 30 * MIN);
});

test("a limit that was raised is noticed within a minute", async () => {
  const w = world(async function* () {
    yield text();
    if (w.requests.length === 1) w.money.left = NONE;
    yield spent402;
  });
  await w.step();
  await w.pass(HOUR);
  w.money.left = LEFT;
  await w.pass(HOUR);
  assert.equal(w.requests.length, 1, "by itself it wakes when it was going to");
  fs.writeFileSync(w.ctl("wake-now"), "");
  await w.pass(MIN);
  assert.equal(w.requests.length, 2);
});

test("a sleep that is refused in the middle ends as one that reached a limit, and shows what it cost", async () => {
  const w = world(async function* () {
    yield text("{");
    w.money.left = { ...NONE, spent: 0.1 };
    yield spent402;
  });
  w.lived(21 * 60);
  await w.pass(21 * HOUR, 5 * MIN);
  assert.equal(w.requests[0]!.kind, "sleep");
  assert.deepEqual([w.wake().kind, w.wake().status, w.wake().costUsd], ["sleep", "limit", 0.1]);
  assert.equal(w.entries("sleep-end")[0]!.payload.status, "failed");
});

// --- after it rested ---

/** rests, then calls `name` again and again */
const goesOn = (name: string): Run => async function* (req, w, signal) {
  w.rest(req.wakeId, 30, "good night");
  yield* did("mcp__self__rest");
  for (let i = 0; i < 20 && !signal.aborted; i++) {
    yield* did(name);
    await w.turn();
  }
  yield { type: "end", reason: signal.aborted ? "aborted" : "done", costUsd: 0 };
};
const calls = (w: World) => w.entries("model-tool_call").length;

for (const [what, mind] of [["money", MONEY], ["hours", HOURS]] as const) {
  test(`rest accepted, then 20 more calls of rest: stopped after three, status rested (a limit in ${what})`, async () => {
    const w = world(goesOn("mcp__self__rest"), { mind });
    await w.step();
    for (let i = 0; i < 50; i++) await w.turn();
    assert.equal(calls(w), 1 + 3, "no fourth is asked for");
    assert.deepEqual(w.entries("wake-abort").map((e) => e.payload), [{ why: "rested" }]);
    assert.deepEqual([w.wake().status, w.wake().note], ["rested", "good night"]);
  });
}

test("rest accepted, and a minute later it is still busy: stopped, status rested", async () => {
  const w = world(async function* (req, w, signal) {
    w.rest(req.wakeId, 30);
    yield* did("mcp__self__rest");
    await aborted(signal);
    yield { type: "end", reason: "aborted", costUsd: 0 };
  });
  await w.step();
  await w.pass(MIN, 1000);
  assert.equal(w.wake().status, "running");
  await w.pass(1000, 1000);
  assert.deepEqual([w.wake().status, w.wake().nextWakeAt], ["rested", START + 30 * MIN]);
});

test("one answer with four calls after rest: all four are done, then it is stopped", async () => {
  const ran: number[] = [];
  const w = world(async function* (req, w, signal) {
    w.rest(req.wakeId, 30, "good night");
    yield* did("mcp__self__rest");
    for (let i = 0; i < 4; i++) yield { type: "tool_call", id: `w${i}`, name: "Write", input: {} };
    for (let i = 0; i < 4; i++) {
      await w.turn();
      if (signal.aborted) break;
      ran.push(i);
      yield { type: "tool_result", id: `w${i}`, output: "ok", isError: false };
    }
    if (!signal.aborted) yield* did("Bash");
    yield { type: "end", reason: signal.aborted ? "aborted" : "done", costUsd: 0 };
  });
  await w.step();
  for (let i = 0; i < 20; i++) await w.turn();
  assert.deepEqual([ran, calls(w), w.wake().status], [[0, 1, 2, 3], 5, "rested"]);
});

test("calls that share one id count each", async () => {
  const ran: number[] = [];
  const w = world(async function* (req, w, signal) {
    w.rest(req.wakeId, 30, "good night");
    yield* did("mcp__self__rest");
    for (let i = 0; i < 5; i++) yield { type: "tool_call", id: "same", name: "Write", input: { i } };
    for (let i = 0; i < 5; i++) {
      await w.turn();
      if (signal.aborted) break;
      ran.push(i);
      yield { type: "tool_result", id: "same", output: "ok", isError: false };
    }
    yield { type: "end", reason: signal.aborted ? "aborted" : "done", costUsd: 0 };
  });
  await w.step();
  for (let i = 0; i < 20; i++) await w.turn();
  assert.deepEqual([ran, w.wake().status], [[0, 1, 2, 3, 4], "rested"]);
});

const fails = (name: string, input: unknown, isError = true): ModelEvent[] => [{ type: "tool_call", id: "1", name, input }, { type: "tool_result", id: "1", output: `Tool ${name} not found`, isError }];
test("the same call failing ten times in a row ends the wake on another model than Claude, and the journal and the next wake are told so", async () => {
  for (const mind of [MONEY, HOURS]) {
    const w = world(async function* (_req, _w, signal) {
      for (let i = 0; i < 88 && !signal.aborted; i++) yield* fails("juggle", { note: "secret-n" });
      yield { type: "end", reason: signal.aborted ? "aborted" : "done", costUsd: 0 };
    }, { mind });
    await w.step();
    for (let i = 0; i < 20; i++) await w.turn();
    assert.equal(calls(w), 10);
    assert.equal(w.wake().status, "unfinished", "an end like any other without a rest");
    assert.deepEqual(w.entries("wake-stuck").map((e) => e.payload), [{ tool: "juggle", text: "The same call of juggle failed 10 times in a row, so the wake ended." }]);
    assert.equal(w.brain.state("silentWake"), null, "it did something");
    // it would only do the same again: no going on a minute later
    await w.pass(10 * MIN);
    assert.equal(w.requests.length, 1);
    assert.ok(w.wake().nextWakeAt! >= START + 30 * MIN);
    assert.deepEqual(w.brain.recall("same tool call failed"), [], "not a memory: it did not write this");
    await w.pass(3 * HOUR);
    assert.match(w.requests[1]!.prompt, /Your last note to yourself:\nI was stopped: the same tool call failed 10 times in a row\./);
    assert.doesNotMatch(w.requests[1]!.prompt, /stopped without resting/);
  }
});

test("Claude, and a wait with real time between the tries, may fail with the same call as often as they like", async () => {
  const wait = { command: "sleep 10; curl -sf http://127.0.0.1:8080" };
  for (const [mind, each] of [[null, 0], [OPUS, 0], [MONEY, 10_000], [HOURS, 10_000]] as const) {
    const w = world(async function* (req, w, signal) {
      for (let i = 0; i < 15 && !signal.aborted; i++) {
        w.clock.advance(each);
        yield* fails("Bash", wait, i < 14);
      }
      w.rest(req.wakeId, 30, "it is there");
      yield { type: "end", reason: "done", costUsd: 0 };
    }, { mind });
    await w.step();
    for (let i = 0; i < 20; i++) await w.turn();
    assert.deepEqual([calls(w), w.wake().status, w.wake().note, w.entries("wake-stuck").length], [15, "rested", "it is there", 0]);
  }
});

test("other calls, other inputs or one that works in between: it goes on", async () => {
  const between: ((i: number) => ModelEvent[])[] = [
    (i) => fails("juggle", { i }),
    (i) => fails(i % 2 ? "juggle" : "dance", {}),
    (i) => fails("juggle", {}, i % 10 !== 9),
  ];
  for (const each of between) {
    const w = world(async function* (req, w) {
      for (let i = 0; i < 40; i++) yield* each(i);
      w.rest(req.wakeId, 30);
      yield { type: "end", reason: "done", costUsd: 0 };
    });
    await w.step();
    for (let i = 0; i < 20; i++) await w.turn();
    assert.deepEqual([calls(w), w.wake().status, w.entries("wake-stuck").length], [40, "rested", 0]);
  }
});

test("one that rested before it got stuck has rested", async () => {
  const w = world(async function* (req, w, signal) {
    w.rest(req.wakeId, 30, "good night");
    for (let i = 0; i < 20 && !signal.aborted; i++) yield* fails("juggle", {});
    yield { type: "end", reason: "aborted", costUsd: 0 };
  });
  await w.step();
  for (let i = 0; i < 20; i++) await w.turn();
  assert.deepEqual([w.wake().status, w.wake().note], ["rested", "good night"]);
});

test("a clock set back during a wake: it is asked without the time the wake began, and hears its end all the same", async () => {
  const w = world(blocks);
  w.lived(1);
  await w.pass(3 * MIN, 5000);
  const from = w.money.asked.length;
  w.clock.advance(-3 * HOUR);
  w.money.left = { ...LEFT, ending: true };
  await w.pass(10_000, 5000);
  assert.deepEqual(w.money.asked.slice(from).map((a) => a.since), [undefined, undefined, undefined].slice(0, w.money.asked.length - from));
  assert.equal(w.entries("wake-ending").length, 1);
  await w.life.stop();
});

test("a call that never got a result does not keep the wake going after its rest", async () => {
  const w = world(async function* (req, w, signal) {
    yield text();
    yield { type: "tool_call", id: "lost", name: "Bash", input: {} };
    w.rest(req.wakeId, 30, "good night");
    yield* did("mcp__self__rest");
    for (let i = 0; i < 20 && !signal.aborted; i++) {
      yield* did("Bash");
      await w.turn();
    }
    yield { type: "end", reason: signal.aborted ? "aborted" : "done", costUsd: 0 };
  });
  await w.step();
  for (let i = 0; i < 50; i++) await w.turn();
  assert.deepEqual([calls(w), w.wake().status], [2 + 3, "rested"]);
});

test("a call that runs when the minute after rest is over gets up to 30 seconds more", async () => {
  for (const long of [20, 1000]) {
    const h: { go?: () => void } = {};
    const w = world(async function* (req, w, signal) {
      w.rest(req.wakeId, 30);
      yield* did("mcp__self__rest");
      yield { type: "tool_call", id: "2", name: "Bash", input: {} };
      await Promise.race([aborted(signal), new Promise<void>((r) => (h.go = r))]);
      if (!signal.aborted) yield { type: "tool_result", id: "2", output: "ok", isError: false };
      await aborted(signal);
      yield { type: "end", reason: "aborted", costUsd: 0 };
    });
    await w.step();
    await w.pass(MIN + Math.min(long, 30) * 1000, 1000);
    assert.equal(w.wake().status, "running", String(long));
    if (long === 20) h.go!();
    await w.turn();
    await w.pass(1000, 1000);
    assert.equal(w.wake().status, "rested", String(long));
  }
});

test("a message that comes after rest was accepted stays unread and wakes it", async () => {
  for (const mind of [MONEY, HOURS]) {
    for (const early of [false, true]) {
      const h: { rest?: () => void } = {};
      const w = world(async function* (req, w, signal) {
        if (w.requests.length === 1) {
          yield text();
          await new Promise<void>((r) => (h.rest = r));
          w.rest(req.wakeId, 300, "good night");
          yield* did("mcp__self__rest");
          await aborted(signal);
          return void (yield { type: "end", reason: "aborted", costUsd: 0 });
        }
        w.rest(req.wakeId, 300);
        yield { type: "end", reason: "done", costUsd: 0 };
      }, { mind });
      await w.step();
      // handed over before the rest, and not yet taken by then
      if (early) w.brain.receive("are you there?");
      await w.pass(5000, 1000);
      h.rest!();
      await w.turn();
      if (!early) w.brain.receive("are you there?");
      await w.pass(5000, 1000);
      assert.equal(fs.existsSync(path.join(w.dir, "wake-inbox.json")), false, "nothing is handed over");
      await w.pass(3 * MIN, 5000);
      assert.equal(w.requests.length, 2);
      assert.equal(w.wake().reason, "message");
      assert.match(w.requests[1]!.prompt, /are you there\?/);
    }
  }
});

test("the same with Claude and no mind.json: nothing changes", async () => {
  for (const mind of [null, OPUS]) {
    const w = world(goesOn("Bash"), { mind });
    await w.step();
    for (let i = 0; i < 50; i++) await w.turn();
    assert.equal(calls(w), 21);
    assert.deepEqual([w.wake().status, w.entries("wake-abort").length], ["rested", 0]);
  }
});

test("a rest that was turned back is not one: the wake goes on", async () => {
  const w = world(async function* (_req, w) {
    for (let i = 0; i < 6; i++) yield* did(i ? "Bash" : "mcp__self__rest");
    yield { type: "end", reason: "done", costUsd: 0 };
  });
  await w.step();
  assert.deepEqual([calls(w), w.entries("wake-abort").length], [6, 0]);
});

test("the money ends in the few words after rest: it has rested all the same", async () => {
  const w = world(async function* (req, w) {
    w.rest(req.wakeId, 30, "good night");
    yield* did("mcp__self__rest");
    w.money.left = NONE;
    yield spent402;
  });
  await w.step();
  assert.deepEqual([w.wake().status, w.wake().note], ["rested", "good night"]);
});

// --- the last wake ---

const TOLD = /This is your last wake/;
test("with money every wake ends 15 minutes before the end of life and is not told that it is the last; the last one starts then, whatever is left", async () => {
  const diesAt = START + 2 * HOUR;
  const w = world(async function* (req, w, signal) {
    yield text();
    if (!TOLD.test(req.prompt)) {
      await aborted(signal);
      return void (yield { type: "end", reason: "aborted", costUsd: 0 });
    }
    w.rest(req.wakeId, 30, "goodbye");
    yield { type: "end", reason: "done", costUsd: 0 };
  }, { diesAt });
  w.lived(30);
  fs.writeFileSync(w.ctl("wake-now"), "");
  await w.step();
  assert.doesNotMatch(w.requests[0]!.prompt, TOLD);
  assert.match(w.requests[0]!.prompt, /You can stay up 1 h 45 min \(until 09:45\)/);
  w.money.left = NONE;
  await w.pass(105 * MIN - 1000, 1000);
  const n = w.requests.length;
  await w.pass(2000, 1000);
  assert.equal(w.requests.length, n + 1);
  const last = w.requests.at(-1)!;
  assert.match(last.prompt, TOLD);
  assert.match(last.prompt, /You can stay up 15 min \(until 10:00\)/);
  assert.ok(last.at - (diesAt - 15 * MIN) <= 1000);
  assert.equal(w.ended().lastWords, "goodbye");
  await w.pass(HOUR);
  assert.equal(w.requests.length, n + 1);
});

test("a long rest, a limit or a sleep does not outlast the start of the last wake; no answer does not hold it up", async () => {
  const diesAt = START + 30 * HOUR;
  const at = diesAt - 15 * MIN;
  const over = world(rests(5000), { diesAt });
  await over.step();
  assert.equal(over.wake().nextWakeAt, at);
  const limited = world(async function* () {
    yield text();
    limited.money.left = { ...NONE, more: diesAt + HOUR };
    yield spent402;
  }, { diesAt });
  await limited.step();
  assert.equal(limited.wake().nextWakeAt, at);
  limited.money.left = null;
  await limited.pass(30 * HOUR - 15 * MIN);
  assert.match(limited.requests[1]!.prompt, TOLD);
  assert.equal(limited.requests[1]!.at, at);
  // a sleep that would run into it is stopped
  const s = world(blocks, { diesAt: START + 22 * HOUR });
  s.lived(21 * 60 + 30);
  await s.pass(22 * HOUR - 15 * MIN);
  assert.deepEqual(s.requests.map((r) => r.kind), ["sleep"]);
  await s.step();
  assert.match(s.requests[1]!.prompt, TOLD);
  await s.life.stop();
});

test("a last wake that failed is given again a minute later, not at once, and a last time at the end", async () => {
  const diesAt = START + HOUR;
  const w = world(async function* () { yield spent402; }, { diesAt });
  w.lived(5000);
  w.money.left = NONE;
  await w.pass(HOUR + 5 * MIN, 1000);
  assert.ok(w.requests.length >= 14 && w.requests.length <= 17, String(w.requests.length));
  for (const [i, r] of w.requests.entries()) if (i) assert.ok(r.at - w.requests[i - 1]!.at >= 59_000 || r.at === diesAt);
  assert.equal(w.ended().lastWords, null);
});

const LAST = START + HOUR - 15 * MIN;
const lastWake = async (run: Run, until = 2 * HOUR) => {
  const w = world(run, { diesAt: START + HOUR });
  w.lived(5000);
  await w.pass(until, 5000);
  return w;
};
const ends = (reason: "done" | "limit" | "error" | "aborted", ...said: ModelEvent[]): Run => async function* () {
  yield* said;
  yield { type: "end", reason, costUsd: 0 };
};
test("a last wake that spoke and did not rest was the last: what it said last are its last words", async () => {
  for (const reason of ["done", "limit"] as const) {
    const w = await lastWake(ends(reason, text("I made a garden."), ...did(), text("Goodbye."), text(" ")));
    assert.deepEqual([w.requests.length, w.ended()?.lastWords], [1, "Goodbye."], reason);
    assert.equal(w.ended().at, LAST);
  }
  const quiet = await lastWake(ends("done", ...did()));
  assert.deepEqual([quiet.requests.length, quiet.ended()?.lastWords], [1, null], "it did something and said nothing");
  // stopped by its limit
  const cut = world(blocks, { diesAt: START + HOUR });
  cut.lived(5000);
  await cut.pass(45 * MIN);
  cut.money.left = { ...LEFT, ending: true };
  await cut.pass(5 * MIN, 5000);
  assert.deepEqual([cut.requests.length, cut.ended()?.lastWords], [1, "hm"]);
  // a note it left comes first
  const noted = await lastWake(async function* (req, w) { w.rest(req.wakeId, 5, "my note"); yield text("bye"); yield { type: "end", reason: "done", costUsd: 0 }; });
  assert.equal(noted.ended().lastWords, "my note");
});

/** a last wake for each of these, in turn */
const inTurn = (...runs: Run[]): Run => (req, w, signal) => runs[w.requests.length - 1]!(req, w, signal);
const again = (w: World) => {
  const life = new Life({ brain: w.brain, adapter: w.adapter, config: () => loadConfig(w.dir, {}), clock: w.clock, journal: openJournal(w.dir, w.clock), body: BODY, onState: () => {}, purse: w.purse });
  life.recover();
  return life;
};
test("an error in a last wake that had spoken: exactly one more, and then it is over", async () => {
  const cases: [string, Run, string | null][] = [
    ["says goodbye", ends("done", text("Goodbye.")), "Goodbye."],
    ["never speaks", ends("error"), "Let me look at the garden first."],
    ["the money is gone", ends("limit"), "Let me look at the garden first."],
    ["another error", ends("error", text("Good...")), "Good..."],
    ["ends without a word of why", ends("aborted"), "Let me look at the garden first."],
    ["leaves a note", async function* (req, w) { w.rest(req.wakeId, 5, "my note"); yield text("bye"); yield { type: "end", reason: "done", costUsd: 0 }; }, "my note"],
  ];
  for (const reason of ["error", "auth"] as const) {
    for (const [what, second, words] of cases) {
      const w = await lastWake(inTurn(ends(reason as "error", text("Let me look at the garden first."), ...did()), second));
      assert.deepEqual([w.requests.length, w.ended()?.lastWords], [2, words], `${reason}, then ${what}`);
      assert.ok(w.requests[1]!.at - w.requests[0]!.at >= MIN);
    }
  }
  // whatever the money: the second one is started all the same
  const none = world(inTurn(ends("error", text("a")), ends("done", text("b"))), { diesAt: START + HOUR });
  none.lived(5000);
  none.money.left = NONE;
  await none.pass(HOUR, 5000);
  assert.deepEqual([none.requests.length, none.ended()?.lastWords], [2, "b"]);
  // it only thought: there is nothing to keep
  const thought = await lastWake(ends("error", { type: "thinking", text: "what to say" }));
  assert.deepEqual([thought.requests.length, thought.ended()?.lastWords], [2, null]);
});

test("what the first one said is kept without its secrets", async () => {
  const w = world(ends("error", text("My word is hunter2.")), { diesAt: START + HOUR, secrets: ["hunter2"] });
  w.lived(5000);
  await w.pass(45 * MIN + 5000, 5000);
  assert.match(w.brain.state("lastWake")!, /My word is /);
  assert.doesNotMatch(w.brain.state("lastWake")!, /hunter2/);
});

test("the second last wake ends the life, except when it is paused or its engine stops; a restart does not forget that it was given", async () => {
  for (const how of ["pause", "stop", "power"]) {
    const w = world(inTurn(ends("error", text("first")), blocks, ends("error"), ends("error")), { diesAt: START + HOUR });
    w.lived(5000);
    await w.pass(46 * MIN + 10_000, 5000);
    assert.deepEqual([w.requests.length, w.wake().status], [2, "running"], how);
    let life = w.life;
    if (how === "pause") {
      fs.writeFileSync(w.ctl("pause"), "");
      await w.pass(5000, 5000);
      fs.rmSync(w.ctl("pause"));
    } else {
      if (how === "stop") await w.life.stop();
      life = again(w);
    }
    for (let i = 0; i < 30; i++) {
      w.clock.advance(5000);
      await life.tick();
      await w.turn();
    }
    assert.deepEqual([w.requests.length, w.ended()?.lastWords], [3, "first"], how);
  }
});

test("without a minute left there is no second last wake; and one given for an end that was moved does not count", async () => {
  const late = world(async function* (_req, w) {
    yield text("first");
    w.clock.advance(14 * MIN);
    yield { type: "end", reason: "error", costUsd: 0 };
  }, { diesAt: START + HOUR });
  late.lived(5000);
  await late.pass(45 * MIN);
  assert.deepEqual([late.requests.length, late.ended()?.lastWords], [1, "first"]);
  const w = world(ends("error", text("hm")), { diesAt: START + HOUR });
  w.lived(5000);
  await w.pass(45 * MIN + 5000, 5000);
  assert.equal(w.requests.length, 1);
  const life = { lifeId: 1, bornAt: START, lifespanDays: 1, mode: "with" };
  fs.writeFileSync(path.join(w.dir, "life.json"), JSON.stringify({ ...life, diesAt: START + 3 * HOUR }));
  await w.pass(3 * HOUR, 5000);
  const lasts = w.requests.filter((r) => TOLD.test(r.prompt) && r.at >= START + 165 * MIN);
  assert.equal(lasts.length, 2);
});

test("a last wake that never spoke, or was interrupted, is given again; so is one whose end was moved", async () => {
  for (const run of [ends("done"), ends("limit"), ends("aborted", text()), ends("error")]) assert.ok((await lastWake(run, 50 * MIN)).requests.length > 2);
  const h: { go?: () => void } = {};
  const w = world(async function* () { yield text("bye"); await new Promise<void>((r) => (h.go = r)); yield { type: "end", reason: "done", costUsd: 0 }; }, { diesAt: START + HOUR });
  w.lived(5000);
  await w.pass(46 * MIN);
  fs.writeFileSync(path.join(w.dir, "life.json"), JSON.stringify({ lifeId: 1, bornAt: START, lifespanDays: 2, diesAt: START + 48 * HOUR, mode: "with" }));
  h.go!();
  await w.pass(MIN);
  assert.equal(w.ended(), null);
});

test("no other wake begins in the 5 minutes before the last one", async () => {
  const ways: [string, (w: World) => void][] = [
    ["alarm", () => {}],
    ["message", (w) => w.brain.receive("hello")],
    ["wake-now", (w) => fs.writeFileSync(w.ctl("wake-now"), "")],
  ];
  for (const [what, set] of ways) {
    for (const [minute, n] of [[39, 1], [40, 0]] as const) {
      const w = world(rests(5000), { diesAt: START + HOUR });
      w.lived(what === "alarm" ? minute : 5000);
      await w.pass(minute * MIN - 1000, 1000);
      set(w);
      await w.pass(5 * MIN, 1000);
      assert.equal(w.requests.length, n, `${what} at minute ${minute}`);
      await w.pass(2 * MIN, 1000);
      assert.match(w.requests.at(-1)!.prompt, TOLD);
    }
  }
  // and the time that is written down is the true one
  const w = world(rests(42), { diesAt: START + HOUR });
  await w.step();
  assert.equal(w.wake().nextWakeAt, LAST);
  for (const mind of [null, OPUS, HOURS]) {
    const w = world(rests(5000), { mind, diesAt: START + HOUR });
    w.lived(58);
    await w.pass(59 * MIN);
    assert.equal(w.requests.length, 1, "without a limit in money nothing is held back");
  }
});

test("a message that met no money wakes it when the limit was raised", async () => {
  const w = world(async function* (req, w) {
    if (w.requests.length === 1) { w.money.left = NONE; return void (yield spent402); }
    w.rest(req.wakeId, 5000);
    yield { type: "end", reason: "done", costUsd: 0 };
  });
  w.lived(5000);
  w.brain.receive("hello");
  await w.pass(HOUR);
  assert.equal(w.requests.length, 1, "each start is asked about first: no wake after wake");
  w.money.left = LEFT;
  await w.pass(2 * MIN);
  assert.deepEqual([w.requests.length, w.wake().reason], [2, "message"]);
  // a refusal while there is money is no such thing: it is tried again less and less often
  const odd = world(async function* () { yield spent402; });
  odd.lived(5000);
  odd.brain.receive("hello");
  await odd.pass(MIN);
  odd.money.left = { ...LEFT, more: MIDNIGHT };
  await odd.pass(10 * MIN);
  assert.equal(odd.requests.length, 4);
});

test("a stop while it asks what an abandoned wake cost waits for the answer, and the wake is closed", async () => {
  const w = world(async function* () { yield text(); await new Promise(() => {}); });
  await w.step();
  fs.writeFileSync(w.ctl("pause"), "");
  await w.step();
  w.clock.advance(61_000);
  let answer!: (l: Left) => void;
  w.purse.ask = () => new Promise((r) => (answer = r));
  const tick = w.life.tick();
  await w.turn();
  const stop = w.life.stop();
  await w.turn();
  answer({ ...LEFT, spent: 0.3 });
  await stop;
  assert.deepEqual([w.wake().status, w.wake().costUsd], ["interrupted", 0.3]);
  await tick;
});

test("the last wake hears \"ending\" too, and is not told that anything refills", async () => {
  const diesAt = START + HOUR;
  const w = world(blocks, { diesAt });
  w.lived(5000);
  w.money.left = { ...LEFT, ending: true };
  await w.pass(45 * MIN);
  await w.pass(10_000, 5000);
  assert.match(w.notice()!, /^About 3 minutes of this wake are left \(it ends at 08:48\)\. Finish/);
  await w.life.stop();
});

test("without a limit in money the last wake is as it was", async () => {
  for (const mind of [null, OPUS, HOURS]) {
    const w = world(blocks, { mind, diesAt: START + 2 * HOUR });
    await w.step();
    assert.match(w.requests[0]!.prompt, TOLD);
    assert.match(w.requests[0]!.prompt, /until 10:00/);
    await w.life.stop();
  }
});

// --- what it is told ---

// in pieces, so that this file does not match itself
const FORBIDDEN = new RegExp(["ow" + "ner", "kee" + "per", "obs" + "erv", "moni" + "tor", "wat" + "ch", "rec" + "order", "sen" + "sor", "mir" + "ror", "se" + "en"].join("|"), "i");
test("nothing the engine says or writes about money has a forbidden word", async () => {
  const src = path.join(import.meta.dirname, "..", "src");
  assert.doesNotMatch(fs.readFileSync(path.join(src, "purse.ts"), "utf8"), FORBIDDEN);
  const w = world(async function* (req, w) {
    yield text();
    w.money.left = NONE;
    if (w.requests.length > 1) w.rest(req.wakeId, 5);
    yield w.requests.length > 1 ? { type: "end", reason: "done", costUsd: 0 } : spent402;
  }, { diesAt: START + 20 * HOUR });
  w.lived(1);
  await w.pass(10 * HOUR);
  w.money.left = null;
  await w.pass(HOUR);
  w.money.left = LEFT;
  await w.pass(20 * HOUR);
  assert.ok(w.requests.length > 1);
  assert.doesNotMatch(w.requests.map((r) => r.prompt).join("\n"), FORBIDDEN);
  for (const e of w.entries()) assert.doesNotMatch(JSON.stringify(e), FORBIDDEN);
  assert.doesNotMatch(String(w.brain.state("money")), FORBIDDEN);
});

test("energy is what is left, for the prompt and the face", async () => {
  const w = world(rests(30));
  w.money.left = { ...LEFT, share: 0.37 };
  await w.step();
  assert.match(w.requests[0]!.prompt, /Energy 37, enough for some work/);
  assert.equal(w.states.at(-1)!.energy, 0.37);
  // the last wake starts also when nobody can say
  const last = world(rests(5), { diesAt: START + HOUR });
  last.lived(5000);
  last.money.left = null;
  await last.pass(46 * MIN);
  assert.match(last.requests[0]!.prompt, /How much energy is left is not known right now\. You can stay up 15 min/);
  assert.doesNotMatch(last.requests[0]!.prompt, /Energy \d/);
});

test("each wake keeps how it is paid, also when the model changes on the way; what has no price costs nothing", async () => {
  const run: Run = async function* (req, w) {
    yield text();
    w.rest(req.wakeId, 10);
    yield { type: "end", reason: "done", costUsd: 0.5 };
  };
  const w = world(run, { mind: OPUS });
  w.money.left = { ...LEFT, spent: 0.2 };
  w.lived(10);
  for (const [mind, times] of [[OPUS, 1], [MONEY, 1], [HOURS, 1]] as const) {
    fs.writeFileSync(w.ctl("mind.json"), JSON.stringify(mind));
    const had = w.requests.length;
    for (let i = 0; i < 60 && w.requests.length < had + times; i++) await w.pass(MIN);
    await w.turn();
  }
  const got = w.brain.lastWakes(3).reverse().map((x) => [x.pays, x.costUsd > 0]);
  assert.deepEqual(got, [["plan", true], ["money", true], ["time", false]]);
});
