import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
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
import { MAX_CHARS, SYSTEM } from "../src/context.ts";
import { Life, WAKE_INBOX_FILE } from "../src/life.ts";
import { SLEEP_SYSTEM } from "../src/sleep.ts";
import { piAdapter } from "../src/adapter/pi.ts";
import { claudeAdapter } from "../src/adapter/claude.ts";
import type { Mind } from "../src/mind.ts";

const START = Date.UTC(2026, 0, 1, 8);
const MIN = 60_000;
const HOUR = 60 * MIN;
const BODY: Body = { memoryMb: 4096, diskFreeMb: 20_000, cpus: 4, screens: [{ name: "card1-HDMI-A-1", width: 800, height: 480 }], touch: false, audioOut: false, microphone: false, camera: false, desktop: null };

type Script = (req: WakeRequest) => ModelEvent[] | Promise<ModelEvent[]>;

// every life test runs on UTC, whatever the machine's zone
function setup(adapterOrScripts: ModelAdapter | Script[], limits?: object, onWakeEnd?: (w: import("../src/brain.ts").Wake) => void, onRestart?: () => void, secrets?: () => string[]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "life-"));
  fs.mkdirSync(path.join(dir, "control", "inbox"), { recursive: true });
  // the working folder is kept out of the real home during tests
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ homeDir: fs.mkdtempSync(path.join(os.tmpdir(), "life-home-")), timeZone: "UTC" }));
  // tests written before rests between wakes were capped keep long rests: a window without its own
  // maxRestMinutes gets 1440 here (5 is what such a window means without it)
  const l = { ...(limits ?? {}) } as { schedule?: { maxRestMinutes?: number }[] };
  l.schedule = (l.schedule ?? [{ start: "00:00", end: "00:00", share: 1, maxWakeMinutes: 60 }] as never).map((w) => ({ maxRestMinutes: 1440, ...w }));
  fs.writeFileSync(path.join(dir, "control", "limits.json"), JSON.stringify(l));
  const clock = fakeClock(START);
  const journal = openJournal(dir, clock, secrets);
  const brain = new Brain(openBrainDb(dir, clock), clock, journal);
  const inner = Array.isArray(adapterOrScripts) ? fakeAdapter(adapterOrScripts) : adapterOrScripts;
  const requests: WakeRequest[] = [];
  const adapter: ModelAdapter = { run: (req, signal) => (requests.push(req), inner.run(req, signal)) };
  const states: FaceState[] = [];
  const life = new Life({ brain, adapter, config: () => loadConfig(dir, {}), clock, journal, body: BODY, onState: (s) => states.push(s), onWakeEnd, onRestart, secrets });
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
  const newLife = (engine?: { version: string | null; startedAt: number }) =>
    new Life({ brain, adapter, config: () => loadConfig(dir, {}), clock, journal, body: BODY, onState: (s) => states.push(s), engine });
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
    return []; // did nothing: a wake that did something goes on sooner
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

test("a wake over the 60 minute fallback is aborted and marked interrupted", async () => {
  const s = setup(blocking, { schedule: [{ start: "00:00", end: "00:00", share: 1 }] });
  await s.life.tick();
  s.clock.advance(59 * MIN);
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
  s.brain.setState("born", "1");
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

test("a wake that was cut off hears what it did last in it, and what it cannot know of; one that only looked hears nothing", async () => {
  const s = setup([() => []]);
  s.brain.setState("born", "1");
  const call = (w: number, id: string, name: string, input: object, result?: { isError: boolean }) => { s.journal.write("model-tool_call", w, { type: "tool_call", id, name, input }); if (result) s.journal.write("model-tool_result", w, { type: "tool_result", id, output: "a long answer", ...result }); };
  const before = s.brain.startWake("alarm", "sonnet").id;
  call(before, "1", "mcp__self__say", { text: "of another wake" }, { isError: false });
  s.brain.endWake(before, { status: "rested", costUsd: 0, weekDelta: 0 });
  const w = s.brain.startWake("alarm", "sonnet").id;
  call(w, "1", "Read", { file_path: "a.md" }, { isError: false });
  call(w, "2", "mcp__self__connection_tool", { tool: "send_mail", inputs: { to: "ann@example.org", text: "x".repeat(900) } }, { isError: false });
  call(w, "3", "Bash", { command: "git push" }, { isError: true });
  call(w, "4", "mcp__self__connection_tool", { tool: "start_workflow" });
  s.clock.advance(HOUR);
  s.life.recover();
  await s.step();
  const p = s.requests[0]!.prompt;
  assert.match(p, /What you did last in it[^\n]*\n- connection_tool \{"tool":"send_mail","inputs":\{"to":"ann@example\.org","text":"x{50,200}…: answered\n- Bash \{"command":"git push"\}: went wrong\n- connection_tool \{"tool":"start_workflow"\}: no answer came: it may have been done, or not/);
  assert.doesNotMatch(p, /of another wake|a\.md|a long answer/);
  // the next one was not cut off
  s.clock.advance(12 * HOUR);
  await s.step();
  assert.doesNotMatch(s.requests.at(-1)!.prompt, /What you did last in it/);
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

test("a message wakes it at once, for a short wake when a reserve refuses any other, and waits only when all is used up", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const a = (h.s = setup([(r) => rests(h.s!.brain, h.s!.clock, 600)(r), (r) => rests(h.s!.brain, h.s!.clock, 600)(r)]));
  await a.step();
  a.clock.advance(MIN);
  a.inbox("1.json", JSON.stringify({ text: "hello little one" }));
  await a.step();
  assert.equal(a.requests.length, 2);
  assert.equal(a.brain.lastWakes(1)[0]!.reason, "message");
  assert.match(a.requests[1]!.prompt, /hello little one/);
  assert.equal(a.brain.unread().length, 0);

  // five-hour use above the reserve: a short wake for its person's words, and no other
  const r = setup([(q) => [usageInfo(0.8, 0.1, START + 4 * HOUR, START + 6 * 24 * HOUR), ...(rests(r.brain, r.clock, 60)(q) as ModelEvent[])], (q) => rests(r.brain, r.clock, 60)(q)], { utilizationScale: 1 });
  await r.step();
  r.inbox("1.json", JSON.stringify({ text: "are you there" }));
  await r.run(3 * HOUR, 10 * MIN);
  assert.equal(r.requests.length, 2, "it answers, and then waits");
  assert.equal(r.brain.lastWakes(1)[0]!.reason, "message");
  assert.match(r.requests[1]!.prompt, /You can stay up 10 min .*\n\nYou were woken only because your person wrote to you, although your energy/);

  // nothing left at all
  const h2: { s?: ReturnType<typeof setup> } = {};
  const fiveReset = START + 4 * HOUR;
  const b = (h2.s = setup(
    [(r) => [usageInfo(1, 0.1, fiveReset, START + 6 * 24 * HOUR), ...(rests(h2.s!.brain, h2.s!.clock, 600)(r) as ModelEvent[])], (r) => rests(h2.s!.brain, h2.s!.clock, 600)(r)],
    { utilizationScale: 1 },
  ));
  await b.step();
  b.inbox("1.json", JSON.stringify({ text: "are you there" }));
  await b.run(3 * HOUR, 10 * MIN);
  assert.equal(b.requests.length, 1, "waits when nothing is left");
  assert.deepEqual(JSON.parse(b.brain.state("holds")!), { why: "usage", until: fiveReset });
  await b.run(HOUR + 10 * MIN, 10 * MIN);
  assert.equal(b.requests.length, 2, "wakes when it is there again");
  assert.equal(b.brain.state("holds"), "");
  assert.equal(b.brain.lastWakes(1)[0]!.reason, "message");
});

test("wake-now ignores the reserve", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const b = (h.s = setup(
    [(r) => [usageInfo(0.8, 0.1, START + 4 * HOUR, START + 6 * 24 * HOUR), ...(rests(h.s!.brain, h.s!.clock, 600)(r) as ModelEvent[])], () => []],
    { utilizationScale: 1 },
  ));
  await b.step();
  await b.run(10 * MIN);
  assert.equal(b.requests.length, 1);
  fs.writeFileSync(b.ctl("wake-now"), "");
  await b.run(MIN);
  assert.equal(b.requests.length, 2);
  assert.equal(b.brain.lastWakes(1)[0]!.reason, "wake-now");
});

test("deep_next uses the deep model only at energy 50 or more", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  // the routine model set apart from the deep one, so the switch shows
  const a = (h.s = setup([(r) => rests(h.s!.brain, h.s!.clock, 10, { deepNext: true })(r), () => []], { models: { routine: "sonnet" } }));
  await a.step();
  assert.equal(a.requests[0]!.model, "sonnet");
  await a.run(10 * MIN);
  assert.equal(a.requests[1]!.model, "opus");

  // five-hour use at 0.5 of the 0.7 reserve leaves energy 29
  const h2: { s?: ReturnType<typeof setup> } = {};
  const b = (h2.s = setup([(r) => rests(h2.s!.brain, h2.s!.clock, 10, { deepNext: true })(r), () => []], { utilizationScale: 1, models: { routine: "sonnet" } }));
  known(b, 0.5, 0.1);
  await b.step();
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
  for (const r of s.requests) assert.ok(r.prompt.length <= MAX_CHARS);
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
  s.clock.advance(60 * MIN + 1000);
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

test("rest without chosen minutes counts from the end of the wake, scaled by arousal", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([
    (req) => {
      const b = h.s!.brain;
      b.feel({ valence: 0, arousal: 1, word: "up", cause: "x" }, req.wakeId);
      b.rest(req.wakeId, { note: "bye", nextWakeAt: h.s!.clock.now() + 0.7 * 90 * MIN, deepNext: false });
      h.s!.clock.advance(2 * MIN);
      b.setState("restChoseMinutes", `${req.wakeId}:0`);
      return [];
    },
  ]));
  await s.step();
  const w = s.brain.lastWakes(1)[0]!;
  assert.equal(w.status, "rested");
  assert.equal(w.note, "bye");
  const rest = (w.nextWakeAt! - w.endedAt!) / MIN;
  assert.ok(rest >= 63 && rest < 63.2, String(rest)); // it has calmed down a little since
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
  s.clock.advance(60 * MIN + 1000);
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

test("birth text stays until a wake has really happened: errors with no cost and no output do not count", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([
    () => [{ type: "end", reason: "error", costUsd: 0, detail: "spawn failed" }],
    () => [{ type: "end", reason: "auth", costUsd: 0, detail: "401" }],
    (r) => rests(h.s!.brain, h.s!.clock, 30)(r),
    () => [],
  ]));
  await s.step();
  assert.equal(s.brain.lastWakes(1)[0]!.status, "error");
  await s.run(3 * HOUR, 10 * MIN);
  assert.equal(s.requests.length, 2);
  assert.ok(s.requests[1]!.prompt.startsWith(BIRTH), "second wake still gets the birth text");
  fs.writeFileSync(s.ctl("wake-now"), "");
  await s.run(MIN);
  assert.equal(s.requests.length, 3);
  assert.ok(s.requests[2]!.prompt.startsWith(BIRTH), "after an auth failure too");
  await s.run(30 * MIN);
  assert.equal(s.requests.length, 4);
  assert.ok(!s.requests[3]!.prompt.includes(BIRTH), "not after a rested wake");
});

test("a wake that ends without a cost is charged the recent average, at least $0.05", async () => {
  const s = setup([
    () => [{ type: "other", raw: "a" }, { type: "end", reason: "done", costUsd: 0.4 }],
    () => [{ type: "other", raw: "b" }, { type: "end", reason: "done", costUsd: 0.2 }],
    () => [{ type: "text", text: "c" }, { type: "end", reason: "error", costUsd: 0, detail: "crash" }],
  ]);
  await s.run(5 * HOUR, 10 * MIN);
  const ws = s.brain.lastWakes(3).reverse();
  assert.deepEqual(ws.map((w) => w.status), ["unfinished", "unfinished", "error"]);
  assert.ok(Math.abs(ws[2]!.costUsd - 0.3) < 1e-9, `charged ${ws[2]!.costUsd}`);

  // with no history the minimum is charged; an aborted wake counts too
  const a = setup(blocking);
  await a.life.tick();
  a.clock.advance(61 * MIN);
  await a.life.tick();
  await a.life.settled();
  const w = a.brain.lastWakes(1)[0]!;
  assert.equal(w.status, "interrupted");
  assert.equal(w.costUsd, 0.05);
  assert.equal(a.brain.state("ownCostUsd"), "0.05");
  await a.life.stop();
});

test("the engine's minimal note is kept on the wake but never becomes a memory or a recall cue", async () => {
  const s = setup([() => [{ type: "text", text: "x" }]]);
  await s.run(6 * HOUR, 10 * MIN);
  const ws = s.brain.lastWakes(1000);
  assert.ok(ws.length >= 3);
  assert.ok(ws.every((w) => w.status !== "unfinished" || w.note === "I stopped without resting."));
  assert.deepEqual(s.brain.recall("stopped without resting"), []);
  const cues = s.entries().filter((e) => e.type === "memory-recalled").map((e) => e.payload.cue as string);
  assert.ok(!cues.some((c) => c.includes("stopped without resting")));
});

test("an inbox message is never received twice, even if removing it fails", async (t) => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => rests(h.s!.brain, h.s!.clock, 600)(r)]));
  await s.step();
  const rm = fs.rmSync;
  const mock = t.mock.method(fs, "rmSync", (p: fs.PathLike, o?: fs.RmOptions) => {
    if (String(p).endsWith(".taking")) throw new Error("EIO");
    return rm(p, o);
  });
  s.inbox("m.json", JSON.stringify({ text: "only once" }));
  await s.step();
  await s.step();
  mock.mock.restore();
  const count = () => s.entries().filter((e) => e.type === "message-received").length;
  assert.equal(count(), 1);
  assert.ok(fs.existsSync(s.ctl("inbox", "m.json.taking")));
  // a restart takes the leftover once: already received, so only removed
  s.newLife().recover();
  assert.equal(count(), 1);
  assert.ok(!fs.existsSync(s.ctl("inbox", "m.json.taking")));
  // a leftover never received is received once
  fs.writeFileSync(s.ctl("inbox", "n.json.taking"), JSON.stringify({ text: "left behind" }));
  s.newLife().recover();
  s.newLife().recover();
  assert.equal(count(), 2);
});

test("a huge self-description does not cut off a message", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => rests(h.s!.brain, h.s!.clock, 600)(r), () => []]));
  await s.step();
  s.brain.updateSelf("me ".repeat(20_000), 1);
  for (let i = 0; i < 30; i++) s.brain.setGoal(`goal ${i} ${"g".repeat(200)}`, "why not", 1);
  s.inbox("m.json", JSON.stringify({ text: "the message at the end" }));
  s.clock.advance(MIN);
  await s.step();
  assert.equal(s.requests.length, 2);
  const p = s.requests[1]!.prompt;
  assert.match(p, /the message at the end/);
  assert.ok(p.length <= MAX_CHARS);
  assert.ok(p.indexOf("the message at the end") < p.indexOf("Who you are"));
});

test("the prompt's recall counts as use in the new wake", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => rests(h.s!.brain, h.s!.clock, 30, { note: "polishing the lantern" })(r)]));
  await s.step();
  const noteNode = (new DatabaseSync(path.join(s.dir, "brain.db")).prepare("SELECT id FROM nodes WHERE text = ?").get("polishing the lantern") as { id: number }).id;
  await s.run(31 * MIN);
  const second = s.brain.lastWakes(5).find((w) => w.id !== 1)!;
  const db = new DatabaseSync(path.join(s.dir, "brain.db"));
  const rows = db.prepare("SELECT node_id FROM wake_uses WHERE wake_id = ?").all(second.id) as { node_id: number }[];
  assert.ok(rows.some((r) => r.node_id === noteNode));
  db.close();
});

test("an earlier note still reaches the prompt when the wake before had none", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => rests(h.s!.brain, h.s!.clock, 30, { note: "polishing the lantern" })(r)]));
  await s.step();
  const cut = s.brain.startWake("test", "m");
  s.brain.endWake(cut.id, { status: "interrupted", costUsd: 0, weekDelta: 0 });
  await s.run(100 * MIN);
  const prompt = s.requests[s.requests.length - 1]!.prompt;
  assert.ok(prompt.includes("Your last note to yourself:\npolishing the lantern"));
});

// ---- sleep ----

const UTC = { timeZone: "UTC" };
type Sleeper = (req: WakeRequest) => ModelEvent[] | Promise<ModelEvent[]>;
const reply = (o: object, costUsd = 0.1): ModelEvent[] => [{ type: "text", text: JSON.stringify(o) }, { type: "end", reason: "done", costUsd }];

// rests 90 minutes with a note each wake; a sleep is answered by `sleeper`
function day(limits: object = UTC, sleeper: Sleeper = () => reply({})) {
  const h: { s?: ReturnType<typeof setup> } = {};
  let n = 0;
  const s = (h.s = setup(
    [(req) => (req.kind === "sleep" ? sleeper(req) : rests(h.s!.brain, h.s!.clock, 90, { note: `wake ${++n} went fine` })(req))],
    limits,
  ));
  return s;
}
const sleepsRow = (s: ReturnType<typeof setup>, wakeId: number) =>
  new DatabaseSync(path.join(s.dir, "brain.db")).prepare("SELECT * FROM sleeps WHERE wake_id = ?").get(wakeId) as Record<string, any>;
const sleeps = (s: ReturnType<typeof setup>) => s.brain.lastWakes(1000).filter((w) => w.kind === "sleep").reverse();
const setUsage = (s: ReturnType<typeof setup>, week: number) =>
  s.brain.setState("usage", JSON.stringify({ fiveHour: { used: 0, resetsAt: START + 30 * 24 * HOUR }, week: { used: week, resetsAt: START + 30 * 24 * HOUR }, at: s.clock.now() }));

test("after a rested day it sleeps at night instead of the next alarm, then stays asleep 6 hours", async () => {
  const s = day();
  await s.step();
  await s.run(28 * HOUR, 5 * MIN);
  const sl = sleeps(s);
  assert.equal(sl.length, 1);
  // 20 h after 08:00 is 04:00; the next alarm is 05:00, inside the night
  assert.equal(sl[0]!.startedAt, START + 21 * HOUR);
  assert.equal(sl[0]!.status, "rested");
  assert.equal(sl[0]!.note, "I slept.");
  assert.equal(sl[0]!.nextWakeAt, START + 27 * HOUR);
  const after = s.brain.lastWakes(1000).reverse().filter((w) => w.startedAt > sl[0]!.startedAt);
  assert.equal(after[0]!.startedAt, START + 27 * HOUR);
  assert.equal(after[0]!.reason, "after sleep");
  assert.equal(sleepsRow(s, sl[0]!.id).status, "applied");
});

test("low energy: it sleeps after 14 hours and for 9", async () => {
  const s = day();
  setUsage(s, 0.7); // energy 18 of 100
  await s.step();
  await s.run(26 * HOUR, 5 * MIN);
  const sl = sleeps(s);
  assert.equal(sl.length, 1);
  assert.equal(sl[0]!.startedAt, START + 15 * HOUR); // first alarm at or after 22:00
  assert.equal(sl[0]!.nextWakeAt, START + 24 * HOUR);
});

test("a sleep runs with tools off and the sleep prompt, and counts its cost like a wake", async () => {
  const s = day(UTC, () => reply({}, 0.12));
  await s.step();
  await s.run(22 * HOUR, 5 * MIN);
  const i = s.requests.findIndex((r) => r.kind === "sleep");
  assert.ok(i > 0);
  assert.equal(s.requests[i]!.system, SLEEP_SYSTEM);
  assert.match(s.requests[i]!.prompt, /^Here is what happened since you last slept/);
  assert.match(s.requests[i]!.prompt, /wake 3 went fine/);
  assert.ok(s.requests.filter((r) => r.kind !== "sleep").every((r) => r.kind === "wake"));
  const w = sleeps(s)[0]!;
  assert.equal(w.costUsd, 0.12);
  assert.equal(w.model, "opus");
  assert.equal(w.reason, "sleep");
});

test("an invalid sleep reply changes nothing, is recorded, and is not retried that night", async () => {
  const s = day(UTC, () => [{ type: "text", text: "I dreamt of " }, { type: "text", text: "nothing in particular" }, { type: "end", reason: "done", costUsd: 0.05 }]);
  await s.step();
  await s.run(21 * HOUR, 5 * MIN);
  await s.run(19 * HOUR, 5 * MIN); // to 23:00 the next night
  const sl = sleeps(s);
  assert.equal(sl.length, 1);
  const row = sleepsRow(s, sl[0]!.id);
  assert.equal(row.status, "invalid");
  assert.match(row.error, /JSON/);
  assert.equal(row.output, "I dreamt of nothing in particular");
  assert.equal(row.applied, null);
  const db = new DatabaseSync(path.join(s.dir, "brain.db"));
  const nodes = db.prepare("SELECT COUNT(*) AS n FROM changes WHERE wake_id = ? AND action != 'archived'").get(sl[0]!.id) as { n: number };
  assert.equal(nodes.n, 0);
  assert.equal(sl[0]!.status, "rested");
  assert.ok(s.entries().some((e) => e.type === "sleep-end" && e.wakeId === sl[0]!.id && e.payload.status === "invalid"));
});

test("a sleep with some wrong items is applied, and what was dropped is kept with what was applied", async () => {
  const s = day(UTC, (req) => {
    const ids = [...req.prompt.matchAll(/\[(\d+), episode\]/g)].map((m) => Number(m[1]));
    return [{ type: "text", text: JSON.stringify({ beliefs: [{ text: "Days pass.", from: [`${ids[0]}`] }], links: [{ from: ids[0], to: 9999, kind: "caused" }] }) }, { type: "end", reason: "done", costUsd: 0.05 }];
  });
  await s.step();
  await s.run(21 * HOUR, 5 * MIN);
  const id = sleeps(s)[0]!.id;
  const row = sleepsRow(s, id);
  assert.equal(row.status, "applied");
  assert.equal(row.error, null);
  const applied = JSON.parse(row.applied);
  assert.equal(applied.beliefs, 1);
  assert.equal(applied.links, 0);
  assert.deepEqual(applied.dropped, ["link 0: memory 9999 is not one of the memories shown"]);
  const end = s.entries().find((e) => e.type === "sleep-end" && e.wakeId === id)!;
  assert.equal(end.payload.status, "applied");
  assert.equal(end.payload.error, null);
  assert.deepEqual(end.payload.applied, applied);
});

test("energy refused: decay only, sleeps status skipped, no model call", async () => {
  const s = day();
  await s.step();
  await s.run(19 * HOUR, 5 * MIN);
  setUsage(s, 0.9); // above the weekly reserve
  const asked = s.requests.length;
  await s.run(3 * HOUR, 5 * MIN);
  assert.equal(s.requests.length, asked);
  const sl = sleeps(s);
  assert.equal(sl.length, 1);
  assert.equal(sleepsRow(s, sl[0]!.id).status, "skipped");
  assert.ok(s.entries().some((e) => e.type === "memory-faded" && e.wakeId === sl[0]!.id));
  assert.equal(sl[0]!.costUsd, 0);
  assert.equal(sl[0]!.nextWakeAt, sl[0]!.startedAt + 9 * HOUR); // energy 0 is low
});

test("a message during the rest after sleep wakes it; the sleep itself is not cut short", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = day(UTC, async () => {
    h.s!.inbox("1.json", JSON.stringify({ text: "goodnight" }));
    return reply({});
  }));
  await s.step();
  await s.run(21 * HOUR, 5 * MIN);
  const sl = sleeps(s)[0]!;
  assert.equal(sleepsRow(s, sl.id).status, "applied");
  await s.run(5 * MIN, 5 * MIN);
  const w = s.brain.lastWakes(1)[0]!;
  assert.equal(w.kind, "wake");
  assert.equal(w.reason, "message");
  assert.equal(w.startedAt, sl.startedAt + 5 * MIN);
  assert.match(s.requests.at(-1)!.prompt, /goodnight/);
});

test("the next wake after a sleep says what settled and shows the last real note, never \"I slept.\"", async () => {
  const s = day(UTC, (req) => {
    const ep = Number(/\[(\d+), episode\]/.exec(req.prompt)![1]);
    return reply({ beliefs: [{ text: "Quiet days are good days.", from: [ep] }] });
  });
  await s.step();
  await s.run(27 * HOUR, 5 * MIN);
  const sl = sleeps(s)[0]!;
  const i = s.brain.lastWakes(1000).reverse().findIndex((w) => w.startedAt > sl.startedAt);
  const p = s.requests[i]!.prompt;
  assert.match(p, /While you slept, things settled\. 1 new belief\(s\), 0 changed, 0 memories folded together, 0 unused memories faded and were put away\./);
  assert.match(p, /- \[\d+\] Quiet days are good days\./);
  assert.match(p, /Your last note to yourself:\nwake 14 went fine/);
  assert.ok(!p.includes("I slept."));
  assert.ok(p.indexOf("While you slept") > p.indexOf("Mood:"));
});

test("a notice waiting during a sleep is given to the next wake", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = day(UTC, () => {
    fs.writeFileSync(h.s!.ctl("notice.json"), JSON.stringify({ text: "You were updated." }));
    return reply({});
  }));
  await s.step();
  await s.run(21 * HOUR, 5 * MIN);
  assert.ok(fs.existsSync(s.ctl("notice.json")), "the sleep leaves it");
  await s.run(6 * HOUR, 5 * MIN);
  assert.match(s.requests.at(-1)!.prompt, /Notice: You were updated\./);
  assert.ok(!fs.existsSync(s.ctl("notice.json")));
});

test("a notice stays until a wake in which the model really spoke", async () => {
  let up = false;
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => (up ? rests(h.s!.brain, h.s!.clock, 600)(r) : DOWN)]));
  lived(s);
  const file = s.ctl("notice.json");
  fs.writeFileSync(file, JSON.stringify({ text: "You were updated." }));
  fs.writeFileSync(s.ctl("wake-now"), "");
  await s.run(6 * HOUR, 5 * MIN);
  assert.ok(s.requests.length >= 2);
  assert.ok(s.requests.every((r) => r.prompt.includes("Notice: You were updated.")));
  assert.ok(fs.existsSync(file));
  up = true;
  const n = s.requests.length;
  await s.run(6 * HOUR, 5 * MIN);
  assert.match(s.requests[n]!.prompt, /Notice: You were updated\./);
  assert.ok(!fs.existsSync(file));
  fs.writeFileSync(s.ctl("wake-now"), "");
  await s.run(MIN);
  assert.ok(!s.requests.at(-1)!.prompt.includes("Notice:"), "told once");
});

test("a newer notice that comes before the model speaks is kept for the next wake", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => {
    if (h.s!.requests.length === 1) fs.writeFileSync(h.s!.ctl("notice.json"), JSON.stringify({ text: "Updated again." }));
    return rests(h.s!.brain, h.s!.clock, 60)(r);
  }]));
  lived(s);
  fs.writeFileSync(s.ctl("notice.json"), JSON.stringify({ text: "You were updated." }));
  fs.writeFileSync(s.ctl("wake-now"), "");
  await s.step();
  assert.match(s.requests[0]!.prompt, /Notice: You were updated\./);
  assert.ok(fs.existsSync(s.ctl("notice.json")));
  await s.run(2 * HOUR);
  assert.match(s.requests[1]!.prompt, /Notice: Updated again\./);
  assert.ok(!fs.existsSync(s.ctl("notice.json")));
});

test("no sleep starts while a notice is waiting, even when sleep is overdue", async () => {
  const s = day();
  await s.step();
  await s.run(20 * HOUR + 30 * MIN, 5 * MIN); // 04:30, sleep due from 04:00
  fs.writeFileSync(s.ctl("notice.json"), JSON.stringify({ text: "You were updated." }));
  await s.run(30 * MIN, 5 * MIN);
  const w = s.brain.lastWakes(1)[0]!;
  assert.equal(w.kind, "wake");
  assert.equal(w.startedAt, START + 21 * HOUR);
  assert.match(s.requests.at(-1)!.prompt, /Notice: You were updated\./);
  assert.equal(sleeps(s).length, 0);
  await s.run(8 * HOUR, 5 * MIN);
  assert.equal(sleeps(s).length, 1);
});

for (const [name, sleeper, wakeStatus] of [
  ["ends in error", (): ModelEvent[] => [{ type: "end", reason: "error", costUsd: 0, detail: "boom" }], "error"],
  ["throws", (): ModelEvent[] => { throw new Error("adapter broke"); }, "error"],
] as const) {
  test(`a sleep that ${name} is recorded as failed, not retried that night, and wakes go on`, async () => {
    const s = day(UTC, sleeper);
    await s.step();
    await s.run(40 * HOUR, 5 * MIN); // to 00:00 two nights on; the next sleep is due at 01:00
    const sl = sleeps(s);
    assert.equal(sl.length, 1);
    assert.equal(sl[0]!.status, wakeStatus);
    const row = sleepsRow(s, sl[0]!.id);
    assert.equal(row.status, "failed");
    assert.ok(row.error);
    assert.equal(sl[0]!.nextWakeAt, sl[0]!.startedAt + 6 * HOUR);
    assert.ok(s.brain.lastWakes(1000).some((w) => w.kind === "wake" && w.startedAt > sl[0]!.startedAt));
  });
}

test("a sleep that hits the limit rests until the limit lifts when that is later", async () => {
  const lifts = START + 30 * HOUR; // 9 h after the sleep starts, later than 6 h of sleep
  const s = day({ ...UTC, utilizationScale: 1 }, () => [usageInfo(1, 0.4, lifts, START + 5 * 24 * HOUR), { type: "end", reason: "limit", costUsd: 0 }]);
  await s.step();
  await s.run(21 * HOUR, 5 * MIN);
  const sl = sleeps(s);
  assert.equal(sl.length, 1);
  assert.equal(sl[0]!.startedAt, START + 21 * HOUR);
  assert.equal(sl[0]!.status, "limit");
  assert.equal(sleepsRow(s, sl[0]!.id).status, "failed");
  assert.equal(sl[0]!.nextWakeAt, lifts);
});

test("a restart during a sleep closes it as failed; the next wake has reason recovery and is not told it was cut off", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  let n = 0;
  const s = (h.s = setup(
    {
      run: (req, signal) =>
        req.kind === "sleep" ? blocking.run(req, signal) : fakeAdapter([rests(h.s!.brain, h.s!.clock, 90, { note: `wake ${++n} went fine` })]).run(req, signal),
    },
    UTC,
  ));
  await s.step();
  await s.run(21 * HOUR - 5 * MIN, 5 * MIN);
  s.clock.advance(5 * MIN);
  await s.life.tick(); // the sleep starts and never ends: the engine stops here
  const sl = s.brain.lastSleep()!;
  assert.equal(sl.status, "running");
  const life2 = s.newLife();
  life2.recover();
  assert.equal(sleepsRow(s, sl.id).status, "failed");
  assert.equal(s.brain.wakeById(sl.id)!.status, "interrupted");
  s.clock.advance(5 * MIN);
  await life2.tick();
  await life2.settled();
  const w = s.brain.lastWakes(1)[0]!;
  assert.equal(w.kind, "wake");
  assert.equal(w.reason, "recovery");
  assert.ok(!s.requests.at(-1)!.prompt.includes("cut off"));
  assert.equal(sleeps(s).length, 1);
});

test("recover fails every sleep still running, not only the one of the open wake", () => {
  const s = setup([() => []]);
  s.brain.setState("born", "1");
  const old = s.brain.startWake("sleep", "sonnet", "sleep");
  s.brain.insertSleep(old.id, s.clock.now());
  s.brain.endWake(old.id, { status: "rested", costUsd: 0, weekDelta: 0 });
  s.brain.startWake("alarm", "sonnet");
  s.clock.advance(HOUR);
  s.life.recover();
  assert.equal(sleepsRow(s, old.id).status, "failed");
  assert.equal(sleepsRow(s, old.id).error, "interrupted");
});

test("a deep next wake asked for before a sleep is kept after it", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  let n = 0;
  const s = (h.s = setup(
    [(req) => (req.kind === "sleep" ? reply({}) : rests(h.s!.brain, h.s!.clock, 90, { note: `wake ${++n}`, deepNext: n === 14 })(req))],
    UTC,
  ));
  await s.step();
  await s.run(27 * HOUR, 5 * MIN);
  const sl = sleeps(s)[0]!;
  assert.equal(sl.startedAt, START + 21 * HOUR);
  const after = s.brain.lastWakes(1)[0]!;
  assert.equal(after.kind, "wake");
  assert.ok(after.startedAt > sl.startedAt);
  assert.equal(after.model, "opus");
});

test("onWakeEnd is called for wakes only, never for a sleep", async () => {
  const ended: string[] = [];
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup(
    [(req) => (req.kind === "sleep" ? reply({}) : rests(h.s!.brain, h.s!.clock, 90)(req))],
    UTC,
    (w) => ended.push(w.kind),
  ));
  await s.step();
  await s.run(28 * HOUR, 5 * MIN);
  assert.equal(sleeps(s).length, 1);
  assert.ok(ended.length > 10);
  assert.ok(ended.every((k) => k === "wake"));
});

const CLOSED_DAY = { schedule: [{ start: "00:00", end: "09:00", share: 1 }, { start: "09:00", end: "18:00", share: 0 }, { start: "18:00", end: "00:00", share: 1 }] };
const at = (h: number, m = 0) => Date.UTC(2026, 0, 1, h, m);

test("in a share-0 window it neither wakes nor sleeps, but for a short wake to answer its person", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => rests(h.s!.brain, h.s!.clock, 60)(r), (r) => rests(h.s!.brain, h.s!.clock, 60)(r)], CLOSED_DAY));
  await s.step();
  assert.equal(s.requests.length, 1);
  while (s.clock.now() < at(10)) s.clock.advance(MIN);
  await s.step();
  assert.equal(s.requests.length, 1, "no wake of its own");
  s.inbox("1.json", JSON.stringify({ text: "are you there" }));
  await s.step();
  assert.equal(s.requests.length, 2, "its person's words come first");
  assert.equal(s.brain.lastWakes(1)[0]!.reason, "message");
  assert.match(s.requests[1]!.prompt, /You can stay up 10 min .*\n\nYou were woken only because your person wrote to you, in your hours for sleep/);
  assert.deepEqual(s.brain.unread(), []);
  await s.step();
  const d = s.entries().filter((e) => e.type === "decision").at(-1);
  assert.deepEqual(d.payload, { decision: "waiting", reason: "window", until: at(18) });
  await s.run(8 * HOUR - 10 * MIN, 10 * MIN);
  assert.equal(s.requests.length, 2, "nothing else before 18:00");
  assert.ok(!s.entries().some((e) => e.type === "sleep-start" || (e.type === "decision" && e.payload.decision === "sleeping")));
  while (s.clock.now() < at(18)) s.clock.advance(MIN);
  await s.step();
  assert.equal(s.requests.length, 3);
});

test("a schedule change in limits.json applies on the next tick without a restart", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => rests(h.s!.brain, h.s!.clock, 90)(r), (r) => rests(h.s!.brain, h.s!.clock, 30)(r)], CLOSED_DAY));
  await s.step(); // 08:00, open
  assert.equal(s.requests.length, 1);
  await s.run(HOUR + 30 * MIN, 10 * MIN); // 09:30, closed
  assert.equal(s.requests.length, 1);
  fs.writeFileSync(s.ctl("limits.json"), JSON.stringify({ schedule: [{ start: "00:00", end: "00:00", share: 1 }] }));
  await s.run(MIN);
  assert.equal(s.requests.length, 2);
});

test("a wake running when its window ends is stopped at the end, even with a whole-window run time", async () => {
  const sched = [{ start: "00:00", end: "09:00", share: 1, maxWakeMinutes: 540 }, { start: "09:00", end: "00:00", share: 1, maxWakeMinutes: 900 }];
  const s = setup(blocking, { schedule: sched });
  await s.life.tick(); // 08:00
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(s.dir, "wake-end.json"), "utf8")), { wakeId: 1, endsAt: at(9), why: null, zone: "UTC" });
  while (s.clock.now() < at(9) - MIN) {
    s.clock.advance(MIN);
    await s.life.tick();
  }
  assert.ok(!s.entries().some((e) => e.type === "wake-abort"), "not before the window ends");
  s.clock.advance(MIN);
  await s.life.tick();
  await s.life.settled();
  const ab = s.entries().filter((e) => e.type === "wake-abort");
  assert.equal(ab.length, 1);
  assert.equal(ab[0].at, at(9));
  assert.ok(!fs.existsSync(path.join(s.dir, "wake-end.json")), "the end file goes with the wake");
});

test("wake-now overrides a share-0 window", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => rests(h.s!.brain, h.s!.clock, 90)(r), (r) => rests(h.s!.brain, h.s!.clock, 600)(r)], CLOSED_DAY));
  await s.step();
  await s.run(2 * HOUR, 10 * MIN);
  assert.equal(s.requests.length, 1);
  fs.writeFileSync(s.ctl("wake-now"), "");
  await s.run(MIN);
  assert.equal(s.requests.length, 2);
  assert.equal(s.brain.lastWakes(1)[0]!.reason, "wake-now");
});

const capFive = (s: ReturnType<typeof setup>, fiveResetsAt = START + 30 * 24 * HOUR) => {
  s.brain.setState("usage", JSON.stringify({ fiveHour: { used: 0.3, resetsAt: fiveResetsAt }, week: { used: 0.1, resetsAt: START + 30 * 24 * HOUR }, at: s.clock.now() }));
  s.brain.setState("ownFive", "0.2");
};

test("a due sleep waits while its quota refuses, and runs once it allows", async () => {
  const s = day({ ...UTC, nightEndHour: 8, quota: { fiveHour: 0.2 } });
  await s.step();
  await s.run(19 * HOUR, 5 * MIN); // 03:00
  // its five-hour quota is spent until the allowance resets at 06:00
  capFive(s, START + 22 * HOUR);
  await s.run(3 * HOUR - 5 * MIN, 5 * MIN);
  assert.equal(sleeps(s).length, 0, "no sleep while its quota refuses");
  await s.run(HOUR, 5 * MIN);
  const sl = sleeps(s);
  assert.equal(sl.length, 1);
  assert.equal(sl[0]!.startedAt, START + 22 * HOUR);
  assert.equal(sleepsRow(s, sl[0]!.id).status, "applied");
});

test("sleepLatest still applies while its quota refuses", async () => {
  const s = day({ ...UTC, quota: { fiveHour: 0.2 } });
  await s.step();
  capFive(s);
  await s.run(29 * HOUR, 5 * MIN);
  const sl = sleeps(s);
  assert.equal(sl.length, 1);
  assert.equal(sl[0]!.startedAt, START + 28 * HOUR);
  assert.equal(sleepsRow(s, sl[0]!.id).status, "skipped");
});

const asksRestart = (brain: Brain, clock: { now(): number }): Script =>
  (req) => {
    brain.setState("restartAsked", String(req.wakeId));
    return rests(brain, clock, 30)(req);
  };

test("a rested wake that asked for restart calls onRestart after onWakeEnd", async () => {
  const order: string[] = [];
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => asksRestart(h.s!.brain, h.s!.clock)(r)], undefined, () => order.push("wakeEnd"), () => order.push("restart")));
  await s.step();
  assert.equal(s.brain.lastWakes(1)[0]!.status, "rested");
  assert.deepEqual(order, ["wakeEnd", "restart"]);
  assert.equal(s.brain.state("restartAsked"), "");
});

test("a restart that stops the engine writes no wake-abort line for the wake that ended", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const stopped: Promise<void>[] = [];
  const s = (h.s = setup([(r) => asksRestart(h.s!.brain, h.s!.clock)(r)], undefined, undefined, () => void stopped.push(h.s!.life.stop())));
  await s.step();
  await Promise.all(stopped);
  assert.equal(stopped.length, 1);
  assert.equal(s.brain.lastWakes(1)[0]!.status, "rested");
  assert.deepEqual(s.entries().filter((e) => e.type === "wake-abort"), []);
});

test("a rollback after the restart mark means the start was not the one asked for", async () => {
  const s = setup([]);
  s.brain.setState("restarting", String(START - 2 * MIN));
  fs.mkdirSync(s.ctl(), { recursive: true });
  fs.writeFileSync(s.ctl("rollback.json"), JSON.stringify({ at: START - MIN, branch: "broken-x" }));
  const a = s.newLife({ version: "abc1234", startedAt: START });
  a.recover();
  assert.equal(a.engineStart().cause, "other");
  assert.equal(s.brain.state("restarting"), "");
});

test("restart is ignored unless the wake that asked ends rested", async () => {
  let restarts = 0;
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup(
    [
      (r) => {
        h.s!.brain.setState("restartAsked", String(r.wakeId));
        return [{ type: "end", reason: "limit", costUsd: 0 }];
      },
      (r) => rests(h.s!.brain, h.s!.clock, 30)(r),
    ],
    undefined,
    undefined,
    () => restarts++,
  ));
  await s.step();
  assert.equal(s.brain.lastWakes(1)[0]!.status, "limit");
  assert.equal(restarts, 0);
  assert.equal(s.brain.state("restartAsked"), "", "the request is used up");
  s.brain.setState("limitUntil", "0");
  // a rested wake that did not ask does not restart, even with a stale request from another wake
  s.brain.setState("restartAsked", "999");
  await s.run(5 * HOUR);
  assert.ok(s.brain.lastWakes(5).some((w) => w.status === "rested"));
  assert.equal(restarts, 0);
});

test("a start just after an asked restart has cause asked, and the next start has cause other", async () => {
  const s = setup([]);
  s.brain.setState("restarting", String(START - MIN));
  const a = s.newLife({ version: "abc1234", startedAt: START });
  a.recover();
  assert.deepEqual(a.engineStart(), { version: "abc1234", startedAt: START, cause: "asked" });
  assert.equal(s.brain.state("restarting"), "");
  const b = s.newLife({ version: "abc1234", startedAt: START + MIN });
  b.recover();
  assert.equal(b.engineStart().cause, "other");
  const starts = s.entries().filter((e) => e.type === "engine-start");
  assert.deepEqual(starts.map((e) => e.payload.cause), ["asked", "other"]);
});

test("a secret in a tool result is written as [secret], including its JSON-escaped form", async () => {
  const secret = 'pa"ss\\word';
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([
    (r) => [
      { type: "tool_result", id: "1", output: `x`.repeat(50_000) + secret + " and " + JSON.stringify({ k: secret }), isError: false },
      ...(rests(h.s!.brain, h.s!.clock, 30)(r) as ModelEvent[]),
    ],
  ], undefined, undefined, undefined, () => [secret]));
  await s.step();
  const raw = fs.readdirSync(path.join(s.dir, "journal")).map((f) => fs.readFileSync(path.join(s.dir, "journal", f), "utf8")).join("");
  assert.ok(raw.includes("[secret]"));
  assert.ok(!raw.includes(secret));
  assert.ok(!raw.includes(JSON.stringify(secret).slice(1, -1)));
  assert.ok(!raw.includes(JSON.stringify(JSON.stringify(secret)).slice(1, -1)));
});

test("after an asked restart the next prompt says it started again because you asked", async () => {
  let restarted = false;
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => asksRestart(h.s!.brain, h.s!.clock)(r)], undefined, undefined, () => (restarted = true)));
  await s.step();
  assert.ok(restarted);
  const next = s.newLife({ version: "abc1234", startedAt: s.clock.now() });
  next.recover();
  s.clock.advance(31 * MIN);
  await next.tick();
  await next.settled();
  const prompts = s.entries().filter((e) => e.type === "prompt");
  assert.ok(prompts.at(-1)!.payload.prompt.includes("Your engine: version abc1234, running since"));
  assert.ok(prompts.at(-1)!.payload.prompt.includes("It started again because you asked."));
});

test("a wake that asked for restart and then crashed starts again with cause other", async () => {
  const s = setup([]);
  s.brain.setState("restartAsked", "7");
  const a = s.newLife({ version: "abc1234", startedAt: START });
  a.recover();
  assert.equal(a.engineStart().cause, "other");
  assert.equal(s.brain.state("restartAsked"), "", "a leftover request is cleared");
});

test("a restart mark older than five minutes gives cause other", async () => {
  const s = setup([]);
  s.brain.setState("restarting", String(START));
  s.clock.advance(HOUR);
  const a = s.newLife({ version: "abc1234", startedAt: s.clock.now() });
  a.recover();
  assert.equal(a.engineStart().cause, "other");
  assert.equal(s.brain.state("restarting"), "");
});

test("without a way to restart, no restart mark is left", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => asksRestart(h.s!.brain, h.s!.clock)(r)]));
  await s.step();
  assert.equal(s.brain.lastWakes(1)[0]!.status, "rested");
  assert.ok(!s.brain.state("restarting"));
});

test("a secret in an invalid sleep reply is kept out of the stored output, even past the cut", async () => {
  const secret = "dream-secret-1";
  const h: { s?: ReturnType<typeof setup> } = {};
  let n = 0;
  const text = "y".repeat(20_000 - 15) + secret + " " + secret;
  const s = (h.s = setup(
    [(req) => (req.kind === "sleep" ? [{ type: "text", text }, { type: "end", reason: "done", costUsd: 0.05 }] : rests(h.s!.brain, h.s!.clock, 90, { note: `wake ${++n} went fine` })(req))],
    UTC, undefined, undefined, () => [secret],
  ));
  await s.step();
  await s.run(21 * HOUR, 5 * MIN);
  const sl = sleeps(s);
  assert.equal(sl.length, 1);
  const row = sleepsRow(s, sl[0]!.id);
  assert.equal(row.status, "invalid");
  assert.ok(!row.output.includes(secret.slice(0, 5)), "no piece of it is left at the cut");
  assert.ok(row.output.includes("[secret]"));
});

test("the prompt never contains a secret from the accounts file", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => rests(h.s!.brain, h.s!.clock, 30)(r)]));
  const file = path.join(s.dir, "accounts.json");
  fs.writeFileSync(file, JSON.stringify([{ service: "mail", username: "wren@example.org", secret: "hunter2-xyz", note: "the note" }]));
  const cfg = JSON.parse(fs.readFileSync(path.join(s.dir, "config.json"), "utf8"));
  fs.writeFileSync(path.join(s.dir, "config.json"), JSON.stringify({ ...cfg, accountsFile: file }));
  await s.step();
  s.clock.advance(31 * MIN);
  await s.step();
  const prompt = s.requests.at(-1)!.prompt;
  assert.ok(prompt.includes('- "mail": "wren@example.org"'));
  assert.ok(!prompt.includes("hunter2-xyz"));
  assert.ok(!prompt.includes("the note"));
});

const runFor = async (s: ReturnType<typeof setup>, ms: number) => {
  const until = s.clock.now() + ms;
  while (s.clock.now() < until) {
    s.clock.advance(MIN);
    await s.life.tick();
  }
};

test("a window's run time per wake lets one wake run for hours, and stops it there", async () => {
  const s = setup(blocking, { schedule: [{ start: "00:00", end: "00:00", share: 1, maxWakeMinutes: 480 }] });
  await s.life.tick();
  assert.match(s.requests[0]!.prompt, /stay up 8 h \(until 16:00\)/);
  await runFor(s, 8 * HOUR - MIN);
  assert.ok(!s.entries().some((e) => e.type === "wake-abort"), "still awake after 7 h 59 min");
  await runFor(s, MIN);
  await s.life.settled();
  assert.equal(s.entries().filter((e) => e.type === "wake-abort").length, 1);
});

test("a window without its own run time per wake uses the 60 minute fallback", async () => {
  const s = setup(blocking, { schedule: [{ start: "00:00", end: "12:00", share: 1 }, { start: "12:00", end: "00:00", share: 1 }] });
  await s.life.tick();
  await runFor(s, 59 * MIN);
  assert.ok(!s.entries().some((e) => e.type === "wake-abort"));
  await runFor(s, MIN);
  await s.life.settled();
  assert.equal(s.entries().filter((e) => e.type === "wake-abort").length, 1);
});

test("the prompt tells the wake how long it may stay, that energy refills, and that it need not rest after each step", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => rests(h.s!.brain, h.s!.clock, 10)(r), () => []], { schedule: [{ start: "00:00", end: "00:00", share: 1, maxWakeMinutes: 45 }] }));
  await s.step();
  assert.match(s.requests[0]!.prompt, /You can stay up 45 min \(until 08:45\)/, "the birth wake too");
  await s.run(10 * MIN);
  const p = s.requests[1]!.prompt;
  assert.match(p, /You can stay up 45 min \(until 08:55\)/);
  assert.match(p, /Energy \d+, plenty: a long wake is fine\. You can stay up/);
  assert.match(p, /not after every small step/);
  assert.doesNotMatch(SYSTEM, /When you are done for now/);
});

// yields the readings, then waits until aborted; rests first if asked
const usesThenBlocks = (evs: ModelEvent[], rest?: (wakeId: number) => void): ModelAdapter => ({
  async *run(req, signal) {
    for (const e of evs) yield e;
    rest?.(req.wakeId);
    if (!signal.aborted) await new Promise((r) => signal.addEventListener("abort", r, { once: true }));
    yield { type: "end", reason: "aborted", costUsd: 0 };
  },
});
// does what it is told while it runs
const driven = () => {
  let next: (e: ModelEvent) => void = () => {};
  const adapter: ModelAdapter = {
    async *run(_req, signal) {
      signal.addEventListener("abort", () => next({ type: "end", reason: "aborted", costUsd: 0 }), { once: true });
      for (;;) {
        const e = await new Promise<ModelEvent>((r) => (next = r));
        yield e;
        if (e.type === "end") return;
      }
    },
  };
  const now = () => new Promise((r) => setImmediate(r));
  return { adapter, does: async (e: ModelEvent) => { await now(); next(e); await now(); } };
};
const RESULT: ModelEvent = { type: "tool_result", id: "1", output: "", isError: false }, TEXT: ModelEvent = { type: "text", text: "on it" };
const FAR_RESET = START + 30 * 24 * HOUR;
const known = (s: ReturnType<typeof setup>, five: number, week: number) =>
  s.brain.setState("usage", JSON.stringify({ fiveHour: { used: five, resetsAt: FAR_RESET }, week: { used: week, resetsAt: FAR_RESET }, at: s.clock.now() }));

test("asked to rest from outside: the wake that runs gets 3 minutes; one asked before it began, or while it sleeps, comes to nothing", async () => {
  const s = setup(usesThenBlocks([]));
  const ask = (at: number) => fs.writeFileSync(s.ctl("rest-now"), JSON.stringify({ at }));
  ask(START - MIN);
  await s.life.tick();
  assert.ok(!fs.existsSync(s.ctl("rest-now")));
  ask(START - MIN);
  s.clock.advance(MIN);
  await s.life.tick();
  assert.ok(!s.entries().some((e) => e.type === "wake-ending"));
  for (const text of ["", "{}", '{"at":"x"}']) {
    fs.writeFileSync(s.ctl("rest-now"), text);
    await s.life.tick();
    assert.ok(!fs.existsSync(s.ctl("rest-now")));
  }
  ask(s.clock.now());
  await s.life.tick();
  assert.deepEqual(s.entries().find((e) => e.type === "wake-ending")?.payload, { why: "asked", endsAt: START + 4 * MIN });
  assert.equal(JSON.parse(fs.readFileSync(path.join(s.dir, "wake-end.json"), "utf8")).why, "asked");
  await runFor(s, 3 * MIN);
  await s.life.settled();
  assert.equal(s.entries().filter((e) => e.type === "wake-abort").length, 1);
});

test("stopped from outside: the wake that runs ends at once, and it sleeps as long as it would have", async () => {
  const s = setup(usesThenBlocks([]));
  await s.life.tick();
  s.clock.advance(MIN);
  fs.writeFileSync(s.ctl("rest-now"), JSON.stringify({ at: s.clock.now(), now: true }));
  await s.life.tick();
  await s.life.settled();
  assert.deepEqual(s.entries().find((e) => e.type === "wake-abort")?.payload, { why: "asked" });
  assert.ok(!s.entries().some((e) => e.type === "wake-ending"));
  const w = s.brain.lastWakes(1)[0]!;
  assert.equal(w.status, "interrupted");
  assert.ok(w.nextWakeAt! > s.clock.now() + MIN);
  await s.life.tick();
  assert.equal(s.brain.lastWakes(5).length, 1, "it does not begin again at once");
});

test("a reserve crossed mid-wake tells the wake to end, gives it 3 minutes, then stops it", async () => {
  const s = setup(usesThenBlocks([usageInfo(0.1, 0.1, FAR_RESET, FAR_RESET), usageInfo(0.75, 0.1, FAR_RESET, FAR_RESET)]), { utilizationScale: 1, schedule: [{ start: "00:00", end: "00:00", share: 1, maxWakeMinutes: 480 }] });
  known(s, 0.1, 0.1);
  await s.life.tick();
  await new Promise((r) => setImmediate(r));
  s.clock.advance(MIN);
  await s.life.tick();
  const ending = s.entries().find((e) => e.type === "wake-ending");
  assert.deepEqual(ending?.payload, { why: "reserve", endsAt: START + 4 * MIN });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(s.dir, "wake-end.json"), "utf8")), { wakeId: 1, endsAt: START + 4 * MIN, why: "reserve", zone: "UTC" });
  await runFor(s, 2 * MIN);
  assert.ok(!s.entries().some((e) => e.type === "wake-abort"), "time to rest first");
  await runFor(s, MIN);
  await s.life.settled();
  assert.equal(s.entries().filter((e) => e.type === "wake-abort").length, 1);
});

test("its five-hour quota used up mid-wake ends the wake; one that rested in time ends as rested", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup(
    usesThenBlocks([usageInfo(0.1, 0.1, FAR_RESET, FAR_RESET), usageInfo(0.35, 0.12, FAR_RESET, FAR_RESET)], (id) =>
      h.s!.brain.rest(id, { note: "the share is spent, more later", nextWakeAt: h.s!.clock.now() + HOUR, deepNext: false })),
    { utilizationScale: 1, quota: { fiveHour: 0.2 }, schedule: [{ start: "00:00", end: "00:00", share: 1, maxWakeMinutes: 720 }] },
  ));
  known(s, 0.1, 0.1);
  await s.life.tick();
  await new Promise((r) => setImmediate(r));
  s.clock.advance(MIN);
  await s.life.tick();
  assert.equal(s.entries().find((e) => e.type === "wake-ending")?.payload.why, "quota");
  await runFor(s, 3 * MIN);
  await s.life.settled();
  const w = s.brain.lastWakes(1)[0]!;
  assert.equal(w.status, "rested");
  assert.equal(w.note, "the share is spent, more later");
});

// a wake already lived, resting until tomorrow, so the next start is not a birth
const lived = (s: ReturnType<typeof setup>) => {
  const w = s.brain.startWake("alarm", "sonnet");
  s.brain.rest(w.id, { note: "until tomorrow", nextWakeAt: START + 24 * HOUR, deepNext: false });
  s.brain.endWake(w.id, { status: "rested", costUsd: 0, weekDelta: 0 });
  s.brain.setState("born", "1");
};

test("wake-now is not ended by the reserve it overrode, and gets the 60 minute fallback, not the window's run time", async () => {
  const s = setup(usesThenBlocks([usageInfo(0.75, 0.1, FAR_RESET, FAR_RESET)]), { utilizationScale: 1, schedule: [{ start: "00:00", end: "00:00", share: 1, maxWakeMinutes: 480 }] });
  known(s, 0.75, 0.1);
  lived(s);
  fs.writeFileSync(s.ctl("wake-now"), "");
  await s.life.tick();
  await runFor(s, 59 * MIN);
  assert.ok(!s.entries().some((e) => e.type === "wake-ending" || e.type === "wake-abort"));
  await runFor(s, MIN);
  await s.life.settled();
  assert.equal(s.entries().filter((e) => e.type === "wake-abort").length, 1);
});

test("a wake-now that energy allowed anyway is an ordinary wake: a reserve crossed mid-wake ends it", async () => {
  const s = setup(usesThenBlocks([usageInfo(0.1, 0.1, FAR_RESET, FAR_RESET), usageInfo(0.75, 0.1, FAR_RESET, FAR_RESET)]), { utilizationScale: 1, schedule: [{ start: "00:00", end: "00:00", share: 1, maxWakeMinutes: 480 }] });
  known(s, 0.1, 0.1);
  lived(s);
  fs.writeFileSync(s.ctl("wake-now"), "");
  await s.life.tick();
  await new Promise((r) => setImmediate(r));
  await runFor(s, MIN);
  assert.equal(s.entries().find((e) => e.type === "wake-ending")?.payload.why, "reserve");
  await s.life.stop();
});

test("a running wake follows a shorter run time saved while it runs, never a longer one", async () => {
  const s = setup(blocking, { schedule: [{ start: "00:00", end: "00:00", share: 1, maxWakeMinutes: 480 }] });
  await s.life.tick();
  await runFor(s, 10 * MIN);
  fs.writeFileSync(s.ctl("limits.json"), JSON.stringify({ schedule: [{ start: "00:00", end: "00:00", share: 1, maxWakeMinutes: 30 }] }));
  await runFor(s, MIN);
  assert.equal(JSON.parse(fs.readFileSync(path.join(s.dir, "wake-end.json"), "utf8")).endsAt, START + 30 * MIN);
  await runFor(s, 19 * MIN);
  await s.life.settled();
  const ab = s.entries().filter((e) => e.type === "wake-abort");
  assert.equal(ab.length, 1);
  assert.equal(ab[0].at, START + 30 * MIN);
  // a limit already passed still gives time to rest
  const t = setup(blocking, { schedule: [{ start: "00:00", end: "00:00", share: 1, maxWakeMinutes: 480 }] });
  await t.life.tick();
  await runFor(t, 60 * MIN);
  fs.writeFileSync(t.ctl("limits.json"), JSON.stringify({ schedule: [{ start: "00:00", end: "00:00", share: 1, maxWakeMinutes: 30 }] }));
  await runFor(t, MIN);
  assert.equal(JSON.parse(fs.readFileSync(path.join(t.dir, "wake-end.json"), "utf8")).endsAt, START + 64 * MIN);
  await t.life.stop();
});

test("unknown usage: a wake stops once its wake time uses up its five-hour quota of five hours", async () => {
  const s = setup(blocking, { schedule: [{ start: "00:00", end: "00:00", profile: "restless" }], quota: { fiveHour: 0.2 } });
  await s.life.tick(); // a quota of 0.2: one hour of wakes in five
  await runFor(s, 58 * MIN);
  assert.ok(!s.entries().some((e) => e.type === "wake-ending"));
  await runFor(s, 2 * MIN);
  assert.equal(s.entries().find((e) => e.type === "wake-ending")?.payload.why, "quota");
  await runFor(s, 3 * MIN);
  await s.life.settled();
  assert.equal(s.entries().filter((e) => e.type === "wake-abort").length, 1);
});

test("a wake that ended by itself after doing something goes on a minute later, inside the same time", async () => {
  const s = setup([() => [{ type: "text", text: "looking around" }], () => [{ type: "text", text: "more" }], () => []], { schedule: [{ start: "00:00", end: "00:00", share: 1, maxWakeMinutes: 60 }] });
  // a first wake that rests, so the birth is over
  s.brain.setState("born", "1");
  await s.step();
  const first = s.brain.lastWakes(1)[0]!;
  assert.equal(first.status, "unfinished");
  assert.equal(first.nextWakeAt, START + MIN);
  s.clock.advance(MIN);
  await s.step();
  assert.equal(s.requests.length, 2);
  assert.match(s.requests[1]!.prompt, /59 min \(until 09:00\)/, "keeps the first wake's end");
});

test("a wake that ended by itself having done nothing waits the usual interval", async () => {
  const s = setup([() => [], () => []]);
  await s.step();
  const w = s.brain.lastWakes(1)[0]!;
  assert.equal(w.status, "unfinished");
  assert.ok(w.nextWakeAt! - START >= 5 * MIN);
});

test("known usage that never updates: a wake at a five-hour quota of 0.5 stops after 2.5 h of wake time", async () => {
  const s = setup(blocking, {
    utilizationScale: 1, quota: { fiveHour: 0.5 },
    schedule: [{ start: "08:00", end: "16:00", profile: "p1" }, { start: "16:00", end: "08:00", profile: "asleep" }],
    profiles: { p1: { maxWakeMinutes: 480, maxRestMinutes: null } },
  });
  known(s, 0.1, 0.1);
  await s.life.tick(); // 08:00
  await runFor(s, 2.5 * HOUR - 2 * MIN);
  assert.ok(!s.entries().some((e) => e.type === "wake-ending"));
  await runFor(s, 2 * MIN);
  assert.deepEqual(s.entries().find((e) => e.type === "wake-ending")?.payload, { why: "quota", endsAt: START + 2.5 * HOUR + 3 * MIN });
  await runFor(s, 3 * MIN);
  await s.life.settled();
  assert.equal(s.entries().filter((e) => e.type === "wake-abort").length, 1);
});

test("the Pi's all-day 00:15 window without a run time: the wake gets the 60 minute fallback, and the prompt says so", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  let enforced = 0;
  const s = (h.s = setup([(r) => rests(h.s!.brain, h.s!.clock, 20)(r), () => ((enforced = JSON.parse(fs.readFileSync(path.join(h.s!.dir, "wake-end.json"), "utf8")).endsAt), [])], { schedule: [{ start: "00:15", end: "00:15", share: 1 }], defaultIntervalMs: 1_200_000 }));
  await s.step();
  await s.run(20 * MIN);
  const p = s.requests[1]!.prompt;
  assert.match(p, /stay up 1 h \(until 09:20\)/);
  assert.match(p, /It is 2026-01-01 08:20 \(UTC\)\./);
  assert.equal(enforced, START + 80 * MIN, "the end enforced is the end told");
});

const restsFor = (s: { brain: Brain; clock: { now(): number } }, minutes: number): Script => (req) => {
  s.brain.rest(req.wakeId, { note: "resting", nextWakeAt: s.clock.now() + minutes * MIN, deepNext: false });
  s.brain.setState("restChoseMinutes", `${req.wakeId}:1`);
  return [{ type: "text", text: "done for now" }];
};

test("max rest: a rest Wren chose longer than its window allows ends at the window's cap, and the prompt says so", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => restsFor(h.s!, 600)(r), (r) => restsFor(h.s!, 600)(r)], { schedule: [{ start: "00:00", end: "00:00", share: 1, maxRestMinutes: 30 }] }));
  s.brain.setState("born", "1");
  await s.step();
  assert.equal(s.brain.lastWakes(1)[0]!.nextWakeAt, START + 30 * MIN);
  await s.run(30 * MIN);
  assert.equal(s.requests.length, 2);
  assert.match(s.requests[1]!.prompt, /In this part of the day you rest at most 30 min between wakes\./);
});

test("max rest 0: the next wake comes about a minute later", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => restsFor(h.s!, 90)(r)], { schedule: [{ start: "00:00", end: "00:00", share: 1, maxRestMinutes: 0 }] }));
  await s.step();
  assert.equal(s.brain.lastWakes(1)[0]!.nextWakeAt, START + MIN);
});

test("max rest across a window boundary: the next window's start plus its rest", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => restsFor(h.s!, 600)(r)], { schedule: [{ start: "08:00", end: "08:30", share: 1, maxRestMinutes: 120 }, { start: "08:30", end: "08:00", share: 1, maxRestMinutes: 10 }] }));
  await s.step(); // 08:00
  assert.equal(s.brain.lastWakes(1)[0]!.nextWakeAt, START + 40 * MIN);
});

test("max rest does not override energy: a capped rest still waits while a reserve refuses", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => restsFor(h.s!, 600)(r), (r) => restsFor(h.s!, 600)(r)], { utilizationScale: 1, schedule: [{ start: "00:00", end: "00:00", share: 1, maxRestMinutes: 5 }] }));
  await s.step();
  known(s, 0.75, 0.1);
  await s.run(60 * MIN);
  assert.equal(s.requests.length, 1, "no wake while the five-hour reserve refuses");
  assert.ok(s.entries().some((e) => e.type === "decision" && /reserve/.test(e.payload.reason)));
});

test("the long sleep is not capped by max rest", async () => {
  // with a 5 minute cap in force everywhere, the sleep still keeps its 6 hours
  const t = day({ ...UTC, schedule: [{ start: "00:00", end: "00:00", share: 1, maxRestMinutes: 5 }] });
  await t.step();
  await t.run(30 * HOUR, 5 * MIN);
  const ts = sleeps(t);
  assert.ok(ts.length >= 1);
  assert.equal(ts[0]!.nextWakeAt! - ts[0]!.endedAt!, 6 * HOUR);
});

test("a message that arrives mid-wake is handed to the running wake, then marked read with a message-read event", async () => {
  const { ANSWER_NOW, deliver } = await import("../src/nudge.ts");
  const m8 = driven(), s = setup(m8.adapter);
  s.brain.setState("born", "1");
  await s.life.tick(); // the wake is running
  const pendingFile = path.join(s.dir, WAKE_INBOX_FILE);
  assert.equal(deliver(pendingFile), null, "nothing to hand over yet");
  s.clock.advance(MIN);
  s.inbox("1.json", JSON.stringify({ text: "there is no speaker" }));
  await s.life.tick();
  const [m] = s.brain.unread();
  assert.ok(m, "received, not yet read");
  assert.equal(s.brain.lastWakes(1)[0]!.status, "running");
  // the hook, after Wren's next tool call
  assert.equal(deliver(pendingFile), `A message from the person who made you: there is no speaker\n\n${ANSWER_NOW}`);
  assert.equal(deliver(pendingFile), null, "handed over once");
  s.clock.advance(5_000);
  await s.life.tick();
  await m8.does(RESULT);
  await m8.does({ ...TEXT, helper: true });
  assert.equal(s.brain.unread().length, 1, "a helper going on says nothing about the one who started it");
  await m8.does(TEXT);
  assert.deepEqual(s.brain.unread(), []);
  const read = s.entries().filter((e) => e.type === "message-read");
  assert.deepEqual(read.map((e) => e.payload.id), [m.id]);
  assert.equal(read[0].at, START + MIN + 5_000);
  await s.life.stop();
});

test("words that were taken with a tool call, and that its model never came to, are given again in the next wake", async () => {
  const { deliver } = await import("../src/nudge.ts");
  const m = driven(), s = setup(m.adapter);
  s.brain.setState("born", "1");
  await s.life.tick();
  await m.does(TEXT);
  s.brain.receive("are you there?");
  await s.life.tick();
  assert.ok(deliver(path.join(s.dir, WAKE_INBOX_FILE)));
  await m.does(RESULT);
  await m.does({ type: "end", reason: "error", costUsd: 0 });
  await s.life.settled();
  assert.equal(s.brain.unread().length, 1);
  await s.life.tick();
  assert.match(s.requests[1]!.prompt, /are you there\?/);
  await s.life.stop();
});

test("a message not handed over before the wake ends stays unread for the next wake", async () => {
  const s = setup(blocking);
  s.brain.setState("born", "1");
  await s.life.tick();
  s.clock.advance(MIN);
  s.inbox("1.json", JSON.stringify({ text: "later then" }));
  await s.life.tick();
  assert.ok(fs.existsSync(path.join(s.dir, WAKE_INBOX_FILE)));
  s.clock.advance(2 * HOUR); // past the wake's end
  await s.step();
  assert.ok(!fs.existsSync(path.join(s.dir, WAKE_INBOX_FILE)), "nothing left to hand over between wakes");
  assert.deepEqual(s.brain.unread().map((m) => m.text), ["later then"]);
});

test("messages read at the start of a wake each get a message-read event", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const a = (h.s = setup([(r) => rests(h.s!.brain, h.s!.clock, 600)(r), () => [{ type: "text", text: "I read them" }]]));
  await a.step();
  a.clock.advance(MIN);
  a.inbox("1.json", JSON.stringify({ text: "one" }));
  a.inbox("2.json", JSON.stringify({ text: "two" }));
  await a.step();
  assert.equal(a.entries().filter((e) => e.type === "message-read").length, 2);
});

test("a secret saved mid-wake is scrubbed from a later tool result in the same wake, and from the call itself", async () => {
  const { saveAccount, accountSecrets } = await import("../src/accounts.ts");
  const h: { file?: string } = {};
  const adapter: ModelAdapter = {
    async *run() {
      yield { type: "tool_call", id: "1", name: "mcp__self__save_account", input: { service: "forum", username: "wren_", secret: "zq-secret-77" } };
      saveAccount(h.file!, { service: "forum", username: "wren_", secret: "zq-secret-77" });
      yield { type: "tool_result", id: "1", output: "saved", isError: false };
      yield { type: "tool_call", id: "2", name: "Bash", input: { command: "cat ~/accounts.json" } };
      yield { type: "tool_result", id: "2", output: '[{"secret": "zq-secret-77"}]', isError: false };
      yield { type: "end", reason: "done", costUsd: 0 };
    },
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "acct-"));
  h.file = path.join(dir, "accounts.json");
  const s = setup(adapter, undefined, undefined, undefined, accountSecrets(h.file));
  s.brain.setState("born", "1");
  await s.step();
  const all = s.entries();
  assert.ok(all.some((e) => e.type === "model-tool_result" && /\[secret\]/.test(e.payload.output)));
  assert.doesNotMatch(JSON.stringify(all), /zq-secret-77/);
});

test("a wake that fails with an error keeps its own interval, not the max rest", async () => {
  const s = setup([() => [{ type: "end", reason: "error", costUsd: 0, detail: "broken" }]], { schedule: [{ start: "00:00", end: "00:00", share: 1, maxRestMinutes: 5 }] });
  s.brain.setState("born", "1");
  await s.step();
  const w = s.brain.lastWakes(1)[0]!;
  assert.equal(w.status, "error");
  assert.ok(w.nextWakeAt! - s.clock.now() > 5 * MIN, `next in ${(w.nextWakeAt! - s.clock.now()) / MIN} min`);
});

test("a rest stored before the max rest came is held to it, counted from when that wake ended", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => rests(h.s!.brain, h.s!.clock, 120)(r), () => []], { schedule: [{ start: "00:00", end: "00:00", share: 1, maxRestMinutes: 1440 }] }));
  s.brain.setState("born", "1");
  await s.step(); // rests 2 hours, stored as is
  assert.equal(s.brain.lastWakes(1)[0]!.nextWakeAt, START + 120 * MIN);
  const ended = s.brain.lastWakes(1)[0]!.endedAt!;
  // now the cap is 5 minutes
  fs.writeFileSync(s.ctl("limits.json"), JSON.stringify({ timeZone: "UTC", schedule: [{ start: "00:00", end: "00:00", share: 1, maxRestMinutes: 5 }] }));
  s.clock.advance(4 * MIN);
  await s.step();
  assert.equal(s.requests.length, 1, "not before the cap");
  s.clock.advance(ended + 5 * MIN - s.clock.now());
  await s.step();
  assert.equal(s.requests.length, 2, "woken at the cap");
});

test("a failed wake's wait is not held to the max rest while asleep", async () => {
  const s = setup([() => [{ type: "end", reason: "error", costUsd: 0, detail: "broken" }], () => []], { schedule: [{ start: "00:00", end: "00:00", share: 1, maxRestMinutes: 5 }] });
  s.brain.setState("born", "1");
  await s.step();
  const next = s.brain.lastWakes(1)[0]!.nextWakeAt!;
  assert.ok(next - s.clock.now() > 5 * MIN);
  s.clock.advance(6 * MIN);
  await s.step();
  assert.equal(s.requests.length, 1);
});

test("unread messages already in the brain wake it early while asleep", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => rests(h.s!.brain, h.s!.clock, 600)(r), () => []]));
  s.brain.setState("born", "1");
  await s.step();
  s.brain.receive("are you there?"); // taken in during an earlier wake and never handed over
  s.clock.advance(MIN);
  await s.step();
  assert.equal(s.requests.length, 2);
  assert.equal(s.brain.lastWakes(1)[0]!.reason, "message");
});

test("on its own, unread messages do not wake it early", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => rests(h.s!.brain, h.s!.clock, 600)(r), () => []]));
  fs.writeFileSync(path.join(s.dir, "life.json"), JSON.stringify({ lifeId: 1, bornAt: START, lifespanDays: null, diesAt: null, mode: "alone" }));
  s.brain.setState("born", "1");
  await s.step();
  s.brain.receive("are you there?");
  s.clock.advance(MIN);
  await s.step();
  assert.equal(s.requests.length, 1);
});

test("a message wakes it in a part that is closed all day", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => rests(h.s!.brain, h.s!.clock, 600)(r), () => []], { schedule: [{ start: "00:00", end: "00:00", share: 1, maxRestMinutes: 1440 }] }));
  s.brain.setState("born", "1");
  await s.step();
  fs.writeFileSync(s.ctl("limits.json"), JSON.stringify({ timeZone: "UTC", schedule: [{ start: "00:00", end: "00:00", share: 0, maxRestMinutes: 1440 }] }));
  s.brain.receive("are you there?");
  s.clock.advance(MIN);
  await s.step();
  assert.equal(s.requests.length, 2);
});

test("a message taken in during a wake and never handed over wakes it right after that wake rests", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([
    (r) => {
      h.s!.brain.receive("are you there?"); // taken in while it ran; the hook never gave it
      return rests(h.s!.brain, h.s!.clock, 600)(r);
    },
    () => [],
  ]));
  s.brain.setState("born", "1");
  await s.step();
  assert.equal(s.brain.unread().length, 1);
  s.clock.advance(MIN);
  await s.step();
  assert.equal(s.requests.length, 2);
  assert.equal(s.brain.lastWakes(1)[0]!.reason, "message");
});

test("after a restart, unread messages wake it even with a hand-over file left from the last wake", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => rests(h.s!.brain, h.s!.clock, 120)(r), () => [], () => []], { schedule: [{ start: "00:00", end: "00:00", share: 1, maxRestMinutes: 1440 }] }));
  s.brain.setState("born", "1");
  await s.step();
  const ids = ["one", "two", "three", "four"].map((t) => s.brain.receive(t));
  fs.writeFileSync(path.join(s.dir, WAKE_INBOX_FILE), JSON.stringify(s.brain.unread().map((m) => ({ id: m.id, text: m.text }))));
  fs.writeFileSync(path.join(s.dir, `${WAKE_INBOX_FILE}.given`), "[]");
  assert.equal(ids.length, 4);
  const life2 = s.newLife();
  s.clock.advance(14 * MIN);
  await life2.tick();
  await life2.settled();
  assert.equal(s.requests.length, 2, "woken by the four unread messages");
  assert.equal(s.brain.lastWakes(1)[0]!.reason, "message");
});

test("a part with no session limit runs to its end; one with no rest limit tells none and caps none", async () => {
  // START is 08:00 UTC; the part ends at 11:00
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => restsFor(h.s!, 600)(r), (r) => restsFor(h.s!, 600)(r)], {
    schedule: [{ start: "08:00", end: "11:00", profile: "p1" }, { start: "11:00", end: "08:00", profile: "p1" }],
    profiles: { p1: { maxWakeMinutes: null, maxRestMinutes: null } },
  }));
  s.brain.setState("born", "1");
  await s.step();
  assert.match(s.requests[0]!.prompt, /stay up 3 h \(until 11:00\)/);
  // it chose ten hours, and nothing shortens them
  assert.equal(s.brain.lastWakes(1)[0]!.nextWakeAt, START + 600 * MIN);
  await s.run(600 * MIN);
  assert.equal(s.requests.length, 2);
  assert.doesNotMatch(s.requests[1]!.prompt, /rest at most/);
});

test("a built-in profile's numbers reach the wake", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const s = (h.s = setup([(r) => restsFor(h.s!, 600)(r), (r) => restsFor(h.s!, 600)(r)], { schedule: [{ start: "00:00", end: "00:00", profile: "dozing" }] }));
  s.brain.setState("born", "1");
  await s.step();
  assert.match(s.requests[0]!.prompt, /stay up 20 min/);
  assert.equal(s.brain.lastWakes(1)[0]!.nextWakeAt, START + 180 * MIN);
  await s.run(180 * MIN);
  assert.match(s.requests[1]!.prompt, /In this part of the day you rest at most 180 min between wakes\./);
});

// --- which model it thinks with ---

const minutes = (minutesPerDay: number) => ({ limit: { kind: "time" as const, minutesPerDay } });
const QWEN: Mind = { via: "relay", name: "qwen3:8b", model: "qwen3-8b", deep: null, contextWindow: null, ...minutes(60) };
const OPUS: Mind = { via: "claude", name: "Claude Opus", model: "opus", deep: null, contextWindow: null, limit: { kind: "usage" } };
const ONE_PART = [{ start: "00:00", end: "00:00", share: 1, maxWakeMinutes: 480 }];
type S = ReturnType<typeof setup>;
const think = (s: S, m: Mind | string | null) => {
  if (m === null) fs.rmSync(s.ctl("mind.json"), { force: true });
  else fs.writeFileSync(s.ctl("mind.json"), typeof m === "string" ? m : JSON.stringify(m));
};
const states = (s: S) => Object.fromEntries((new DatabaseSync(path.join(s.dir, "brain.db")).prepare("SELECT key, value FROM state").all() as { key: string; value: string }[]).map((r) => [r.key, r.value]));
// each wake lasts `long` minutes of the clock, then rests for `rest`
const lasting = (long: number, rest: number, limits: object = {}) => {
  const h: { s?: S } = {};
  return (h.s = setup([(req) => {
    h.s!.clock.advance(long * MIN);
    if (req.kind === "sleep") return [{ type: "text", text: "{}" }];
    return rests(h.s!.brain, h.s!.clock, rest)(req);
  }], { schedule: ONE_PART, ...limits }));
};
const ofType = (s: S, type: string) => s.entries().filter((e) => e.type === type);
const wakesOf = (s: S) => s.brain.lastWakes(1000).reverse();

test("no mind.json: same adapter, models, limits and prompt as before", async () => {
  const h: { s?: S } = {};
  const s = (h.s = setup([(r) => rests(h.s!.brain, h.s!.clock, 10, { deepNext: true })(r)], { utilizationScale: 1, models: { routine: "sonnet", deep: "opus" } }));
  known(s, 0.1, 0.1);
  await s.step();
  await s.run(10 * MIN);
  assert.deepEqual(s.requests.map((r) => r.model), ["sonnet", "opus"]);
  for (const r of s.requests) {
    assert.deepEqual(Object.keys(r).sort(), ["cwd", "kind", "model", "prompt", "system", "wakeId", "words"], "nothing new for the adapter");
    assert.doesNotMatch(r.prompt, /You (now )?think with/);
  }
  assert.deepEqual(Object.keys(states(s)).filter((k) => /mind/i.test(k)), []);
  assert.equal(states(s).ownWeek, "0", "Claude's use is counted");
  assert.deepEqual(s.entries().filter((e) => /mind/i.test(e.type)), []);
  // the reserve still holds it
  known(s, 0.75, 0.1);
  await s.run(HOUR);
  assert.equal(s.requests.length, 2);
});

test("a new mind.json is used by the next wake, not the running one", async () => {
  const s = setup(usesThenBlocks([{ type: "text", text: "hm" }]), { schedule: ONE_PART });
  think(s, { ...OPUS, model: "sonnet" });
  await s.life.tick();
  think(s, { ...QWEN, ...minutes(1) });
  s.clock.advance(5 * MIN);
  await s.life.tick();
  assert.deepEqual(ofType(s, "wake-ending"), [], "the running wake keeps its own limit");
  fs.writeFileSync(s.ctl("pause"), "");
  await s.step();
  fs.rmSync(s.ctl("pause"));
  think(s, QWEN);
  s.clock.advance(3 * HOUR);
  await s.life.tick();
  assert.deepEqual(s.requests.map((r) => [r.model, r.mind?.name]), [["sonnet", "Claude Opus"], ["qwen3-8b", "qwen3:8b"]]);
  await s.life.stop();
});

test("a mind's deep model is used when the wake asks for it; without one it is the same model, for sleeps too", async () => {
  for (const [deep, second] of [["qwen3-32b", "qwen3-32b"], [null, "qwen3-8b"]] as const) {
    const h: { s?: S } = {};
    const s: S = (h.s = setup([(r) => (r.kind === "sleep" ? [{ type: "text", text: "{}" }] : rests(h.s!.brain, h.s!.clock, 60, { deepNext: h.s!.requests.length === 1 })(r))]));
    think(s, { ...QWEN, deep });
    await s.step();
    await s.run(24 * HOUR, 5 * MIN);
    assert.equal(s.requests[1]!.model, second);
    const sleep = s.requests.find((r) => r.kind === "sleep")!;
    assert.equal(sleep.model, "qwen3-8b");
    assert.equal(sleep.mind?.name, "qwen3:8b");
    assert.doesNotMatch(sleep.prompt, /think with/);
  }
});

test("time limit: 60 of 60 minutes used today refuses with why 'quota' until local midnight", async () => {
  const s = lasting(30, 10);
  fs.writeFileSync(path.join(s.dir, "config.json"), JSON.stringify({ homeDir: s.dir, timeZone: "Europe/Berlin" }));
  think(s, QWEN);
  await s.step();
  await s.run(13 * HOUR);
  assert.equal(s.requests.length, 2);
  const waiting = ofType(s, "decision").find((e) => e.payload.decision === "waiting")!.payload;
  assert.deepEqual(waiting, { decision: "waiting", reason: "alarm: quota", until: Date.UTC(2026, 0, 1, 23) });
  await s.run(2 * HOUR);
  assert.ok(s.requests.length > 2, "a new day");
  assert.ok(wakesOf(s)[2]!.startedAt >= Date.UTC(2026, 0, 1, 23));
});

test("time limit: the day's minutes hold on a day of 25 hours, and a wake from before midnight counts from midnight", async () => {
  const s = lasting(0, 10);
  fs.writeFileSync(path.join(s.dir, "config.json"), JSON.stringify({ homeDir: s.dir, timeZone: "Europe/Berlin" }));
  s.clock.advance(Date.UTC(2026, 9, 24, 21, 30) - START); // 23:30 the evening before
  const w = s.brain.startWake("alarm", "m");
  s.clock.advance(HOUR); // 30 minutes on each side of midnight
  s.brain.rest(w.id, { note: "n", nextWakeAt: s.clock.now(), deepNext: false });
  s.brain.endWake(w.id, { status: "rested", costUsd: 0, weekDelta: 0 });
  s.brain.setState("born", "1");
  think(s, { ...QWEN, ...minutes(30) });
  await s.step();
  assert.equal(s.requests.length, 0);
  assert.deepEqual(ofType(s, "decision").at(-1)!.payload, { decision: "waiting", reason: "alarm: quota", until: Date.UTC(2026, 9, 25, 23) });
  think(s, { ...QWEN, ...minutes(31) });
  await s.step();
  assert.equal(s.requests.length, 1);
});

test("time limit: sleeps count too", async () => {
  const s = lasting(0, 10);
  const w = s.brain.startWake("sleep", "m", "sleep");
  s.clock.advance(HOUR);
  s.brain.rest(w.id, { note: "I slept.", nextWakeAt: s.clock.now(), deepNext: false });
  s.brain.endWake(w.id, { status: "rested", costUsd: 0, weekDelta: 0 });
  think(s, QWEN);
  await s.step();
  assert.equal(s.requests.length, 0);
});

test("time limit: reached during a wake, the wake is told it is ending, then ends", async () => {
  const { nudge } = await import("../src/nudge.ts");
  const s = setup(usesThenBlocks([{ type: "text", text: "busy" }]), { schedule: ONE_PART });
  think(s, { ...QWEN, ...minutes(20) });
  await s.life.tick();
  const file = path.join(s.dir, "wake-end.json");
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { wakeId: 1, endsAt: START + 20 * MIN, why: "quota", zone: "UTC" });
  await runFor(s, 14 * MIN);
  assert.equal(nudge(file, s.clock.now()), null);
  await runFor(s, MIN);
  assert.match(nudge(file, s.clock.now())!, /About 5 minutes .* because your energy for now is used up/);
  await runFor(s, 4 * MIN);
  assert.deepEqual(ofType(s, "wake-abort"), [], "time to rest first");
  await runFor(s, MIN);
  await s.life.settled();
  assert.equal(ofType(s, "wake-abort").length, 1);
});

test("time limit: wake-now and the last wake of a life still run", async () => {
  const s = lasting(60, 10);
  think(s, QWEN);
  await s.step();
  await s.run(HOUR);
  assert.equal(s.requests.length, 1);
  fs.writeFileSync(s.ctl("wake-now"), "");
  await s.step();
  assert.equal(s.requests.length, 2);
  assert.deepEqual(ofType(s, "wake-ending"), []);
  await s.run(HOUR);
  assert.equal(s.requests.length, 2);
  fs.writeFileSync(path.join(s.dir, "life.json"), JSON.stringify({ lifeId: 1, bornAt: START, lifespanDays: 1, diesAt: s.clock.now() + MIN, mode: "with" }));
  await s.run(2 * MIN);
  assert.equal(s.requests.length, 3);
  assert.match(s.requests[2]!.prompt, /This is your last wake/);
});

test("a used-up Claude week does not stop a creature on a time limit", async () => {
  const s = lasting(0, 10, { utilizationScale: 1 });
  known(s, 0.9, 1);
  s.brain.setState("ownWeek", "0.6");
  s.brain.setState("ownFive", "0.4");
  const usage = s.brain.state("usage");
  await s.run(HOUR);
  assert.equal(s.requests.length, 0, "Claude is used up");
  think(s, QWEN);
  await s.run(HOUR);
  assert.ok(s.requests.length >= 5);
  assert.match(s.requests[0]!.prompt, /Energy 100/);
  assert.deepEqual([s.brain.state("usage"), s.brain.state("ownWeek"), s.brain.state("ownFive")], [usage, "0.6", "0.4"]);
  const n = s.requests.length;
  think(s, OPUS);
  await s.run(2 * HOUR);
  assert.equal(s.requests.length, n, "back on Claude, its week is still used up");
});

test("Claude's own numbers, read on a time limit, are not kept and do not end the wake", async () => {
  const s = setup(usesThenBlocks([usageInfo(0.1, 0.1, FAR_RESET, FAR_RESET), usageInfo(0.99, 0.99, FAR_RESET, FAR_RESET)]), { utilizationScale: 1, schedule: ONE_PART });
  think(s, QWEN);
  await s.life.tick();
  await new Promise((r) => setImmediate(r));
  await runFor(s, 5 * MIN);
  assert.deepEqual(ofType(s, "wake-ending"), []);
  await s.life.stop();
  assert.equal(s.brain.state("usage"), null);
  assert.equal(s.brain.state("ownWeek"), null);
});

test("a time limit written beside Claude does not take its own limits away", async () => {
  const s = setup([], { utilizationScale: 1, schedule: ONE_PART });
  lived(s);
  s.brain.setState("usage", JSON.stringify({ fiveHour: { used: 0.4, resetsAt: FAR_RESET }, week: { used: 0.6, resetsAt: FAR_RESET }, at: START }));
  s.brain.setState("ownWeek", "0.6");
  think(s, { ...OPUS, ...minutes(1440) });
  await s.run(26 * HOUR, 5 * MIN);
  assert.equal(s.requests.length, 0, "its week is used up");
  assert.deepEqual(ofType(s, "mind-invalid").map((e) => e.payload), [{ problem: "limit" }]);
});

test("a limit in force from the earlier mind ends when the mind changes", async () => {
  const reset = START + 5 * 24 * HOUR;
  const script: Script = (r) => (r.mind ? rests(h.s!.brain, h.s!.clock, 10)(r) : [usageInfo(1, 1, reset, reset), { type: "end", reason: "limit", costUsd: 0 }]);
  const h: { s?: S } = {};
  const s = (h.s = setup([script], { utilizationScale: 1 }));
  await s.step();
  await s.run(HOUR);
  assert.equal(s.requests.length, 1);
  think(s, QWEN);
  await s.run(MIN);
  assert.equal(s.requests.length, 2, "it need not wait for Claude's reset");
  assert.equal(s.brain.state("limitUntil"), "0");
});

test("a limit from the earlier mind does not end for a new time limit on the same mind, nor after a restart", async () => {
  const s = setup([() => [{ type: "end", reason: "limit", costUsd: 0 }]]);
  think(s, QWEN);
  await s.step();
  think(s, { ...QWEN, ...minutes(120) });
  const again = s.newLife();
  again.recover();
  s.clock.advance(14 * MIN);
  await again.tick();
  await again.settled();
  assert.equal(s.requests.length, 1);
  s.clock.advance(MIN);
  await again.tick();
  await again.settled();
  assert.equal(s.requests.length, 2);
});

test("a note and a time it chose itself stay when the mind changes after a limit", async () => {
  const h: { s?: S } = {};
  const s = (h.s = setup([(r) => (r.mind ? [] : (h.s!.brain.rest(r.wakeId, { note: "back tonight", nextWakeAt: START + 6 * HOUR, deepNext: false }), [{ type: "end", reason: "limit", costUsd: 0 }]))]));
  await s.step();
  think(s, QWEN);
  await s.run(6 * HOUR - MIN);
  assert.equal(s.requests.length, 1);
  await s.run(MIN);
  assert.equal(s.requests.length, 2);
});

test("a sleep that met a limit does not keep the new mind asleep past the usual length", async () => {
  const h: { s?: S } = {};
  const s = (h.s = setup([(r) => (r.kind === "sleep" ? [{ type: "end", reason: "limit", costUsd: 0 }] : rests(h.s!.brain, h.s!.clock, 60)(r))], { utilizationScale: 1 }));
  s.brain.setState("usage", JSON.stringify({ fiveHour: { used: 0, resetsAt: 0 }, week: { used: 0, resetsAt: 0 }, at: 0 }));
  await s.step();
  while (wakesOf(s).at(-1)!.kind !== "sleep") await s.run(5 * MIN);
  const sleep = wakesOf(s).at(-1)!;
  s.brain.rest(sleep.id, { note: "I slept.", nextWakeAt: sleep.startedAt + 90 * HOUR, deepNext: false });
  think(s, QWEN);
  await s.run(6 * HOUR + 5 * MIN, 5 * MIN);
  const next = wakesOf(s).find((w) => w.id === sleep.id + 1);
  assert.equal(next?.startedAt, sleep.startedAt + 6 * HOUR);
});

test("a mind that cannot sign in does not hold up the next one", async () => {
  const s = setup([() => [{ type: "end", reason: "auth", costUsd: 0, detail: "401" }], () => []]);
  await s.step();
  await s.run(5 * HOUR, 5 * MIN);
  assert.equal(s.requests.length, 1);
  think(s, QWEN);
  await s.run(MIN);
  assert.equal(s.requests.length, 2);
  assert.equal(s.brain.state("cantThink"), "0");
});

test("the first wake names the mind; later wakes do not repeat it", async () => {
  const s = lasting(0, 10);
  think(s, QWEN);
  await s.step();
  await s.run(HOUR);
  assert.ok(s.requests.length > 3);
  assert.ok(s.requests[0]!.prompt.startsWith(BIRTH));
  assert.match(s.requests[0]!.prompt, /\n\nYou think with qwen3:8b\.\n\n/);
  for (const r of s.requests.slice(1)) assert.doesNotMatch(r.prompt, /think with/);
});

test("after a change: 'You now think with qwen3:8b. Before, it was Claude Opus.'", async () => {
  const s = lasting(0, 10);
  think(s, OPUS);
  await s.step();
  think(s, QWEN);
  await s.run(30 * MIN);
  assert.match(s.requests[1]!.prompt, /\n\nYou now think with qwen3:8b\. Before, it was Claude Opus\.\n\n/);
  assert.doesNotMatch(s.requests[2]!.prompt, /think with/);
});

test("a creature that had no mind.json is told only the new one, also after a time without one", async () => {
  const s = lasting(0, 10);
  await s.step();
  think(s, QWEN);
  await s.run(20 * MIN);
  assert.match(s.requests[1]!.prompt, /\n\nYou now think with qwen3:8b\.\n\n/);
  think(s, null);
  await s.run(20 * MIN);
  const n = s.requests.length;
  assert.equal(s.requests[n - 1]!.mind, undefined);
  assert.doesNotMatch(s.requests[n - 1]!.prompt, /think with/);
  think(s, OPUS);
  await s.run(10 * MIN);
  assert.match(s.requests[n]!.prompt, /\n\nYou now think with Claude Opus\.\n\n/);
});

test("the mind counts as told only once a wake has really happened", async () => {
  let up = false;
  const h: { s?: S } = {};
  const s = (h.s = setup([(r) => (up ? rests(h.s!.brain, h.s!.clock, 10)(r) : [{ type: "end", reason: "error", costUsd: 0, detail: "down" }])]));
  think(s, OPUS);
  await s.step();
  await s.run(2 * HOUR);
  up = true;
  await s.run(2 * HOUR);
  const said = s.requests.map((r) => /You (now )?think with/.test(r.prompt));
  const first = wakesOf(s).findIndex((w) => w.status === "rested");
  assert.ok(first > 0 && s.requests.length > first + 1);
  assert.deepEqual(said, said.map((_, i) => i <= first));
});

test("a mind.json it cannot read: it keeps the last one, and before its first wake it asks nobody", async () => {
  const s = lasting(0, 10);
  think(s, '{"via":"relay"');
  await s.step();
  fs.writeFileSync(s.ctl("wake-now"), "");
  await s.run(HOUR);
  assert.equal(s.requests.length, 0, "also not by hand");
  assert.deepEqual(ofType(s, "mind-invalid").map((e) => e.payload), [{ problem: "not JSON" }], "it says why, once");
  assert.deepEqual(ofType(s, "decision").map((e) => e.payload), [{ decision: "no-mind", reason: "not JSON", until: null }]);
  think(s, QWEN);
  await s.run(10 * MIN);
  const n = s.requests.length;
  assert.ok(n > 0);
  think(s, { ...QWEN, limit: { kind: "hours" } } as never);
  await s.run(30 * MIN);
  assert.ok(s.requests.length > n);
  assert.deepEqual([...new Set(s.requests.map((r) => r.mind?.name))], ["qwen3:8b"]);
  assert.equal(ofType(s, "mind-invalid").length, 2);
  // also after a restart, and with a mind that an engine before this one kept
  s.brain.setState("mind", JSON.stringify(QWEN));
  const again = s.newLife();
  again.recover();
  s.clock.advance(10 * MIN);
  await again.tick();
  await again.settled();
  assert.equal(s.requests.at(-1)!.mind?.name, "qwen3:8b");
  // only a missing file means Claude
  think(s, null);
  await s.run(20 * MIN);
  assert.equal(s.requests.at(-1)!.mind, undefined);
  const m = s.requests.length;
  think(s, "{");
  await s.run(HOUR);
  assert.ok(s.requests.length > m, "and Claude is the last one it could read");
  assert.equal(s.requests.at(-1)!.mind, undefined);
});

test("one that has lived on Claude and gets a mind.json it cannot read goes on with Claude, and says so once", async () => {
  const s = lasting(0, 10);
  await s.step();
  await s.run(HOUR);
  const n = s.requests.length;
  think(s, '{"via":"relay"');
  await s.run(HOUR);
  assert.ok(s.requests.length >= n + 5);
  assert.ok(s.requests.every((r) => r.mind === undefined));
  assert.deepEqual(ofType(s, "mind-invalid").map((e) => e.payload), [{ problem: "not JSON" }]);
  assert.equal(ofType(s, "decision").some((e) => e.payload.decision === "no-mind"), false);
});

test("an end of life that comes while its mind cannot be read asks nobody", async () => {
  const s = lasting(0, 10);
  think(s, "{");
  fs.writeFileSync(path.join(s.dir, "life.json"), JSON.stringify({ lifeId: 1, bornAt: START, lifespanDays: 1, diesAt: START, mode: "with" }));
  await s.run(10 * MIN);
  assert.equal(s.requests.length, 0);
});

test("a server that is down: the wake ends as error, and a later wake succeeds", async () => {
  const fixture = (name: string) => path.join(import.meta.dirname, "fixtures", "pi", `${name}.jsonl`);
  let out = fixture("error-refused");
  const s = setup({
    run: (req, signal) => piAdapter({ bin: path.join(import.meta.dirname, "fixtures", "fake-pi.mjs"), url: "http://127.0.0.1:9/v1", token: "tok-5f0c9a", contextWindow: () => 32_000, mcpServers: () => ({}), wakeEndFile: "/nonexistent", env: { ...process.env, FAKE_PI_OUT: out } }).run(req, signal),
  });
  s.brain.feel({ valence: 0, arousal: 0.5, word: "even", cause: "nothing" }, null as never);
  think(s, QWEN);
  await s.step();
  const w = s.brain.lastWakes(1)[0]!;
  assert.equal(w.status, "error");
  assert.equal(w.nextWakeAt! - w.endedAt!, 90 * MIN);
  assert.equal(w.costUsd, 0);
  assert.equal(s.states.at(-1)!.activity, "asleep");
  out = fixture("text");
  await s.run(90 * MIN);
  assert.equal(s.requests.length, 2);
  assert.notEqual(s.brain.lastWakes(1)[0]!.status, "error");
});

test("on a time limit a wake that was cut off is given no made-up cost, and time with the power off is not time awake", async () => {
  const s = setup(blocking, { schedule: ONE_PART });
  lived(s);
  fs.writeFileSync(s.ctl("wake-now"), "");
  think(s, QWEN);
  await s.life.tick();
  await runFor(s, 10 * MIN);
  // the power goes; five hours later it is back
  s.clock.advance(5 * HOUR);
  const again = s.newLife();
  again.recover();
  const w = s.brain.lastWakes(1)[0]!;
  assert.equal(w.status, "interrupted");
  assert.equal(w.costUsd, 0);
  assert.equal(w.endedAt, START + 10 * MIN);
  await again.tick();
  assert.equal(s.requests.length, 2);
  assert.match(s.requests[1]!.prompt, /unconscious for about 5 hours/);
  await again.stop();
});

// --- a message, or a change of mind, in a wake that never happened ---

const DOWN: ModelEvent[] = [{ type: "end", reason: "error", costUsd: 0, detail: "Connection error" }];
const givenIn = (s: S, text: string) => s.requests.map((r, i) => (r.prompt.includes(text) ? i : -1)).filter((i) => i >= 0);
const seconds = async (s: S, n: number) => {
  for (let i = 0; i < n; i++) {
    s.clock.advance(1000);
    await s.step();
  }
};

for (const born of [false, true]) {
  test(`${born ? "later in life" : "newborn"}: a message is tried again soon after a wake that failed, less and less often, and is given once, in the wake that works`, async () => {
    let up = false;
    const h: { s?: S } = {};
    const s = (h.s = setup([(r) => (up ? rests(h.s!.brain, h.s!.clock, 600)(r) : DOWN)]));
    if (born) lived(s);
    s.inbox("1.json", JSON.stringify({ text: "are you there?" }));
    await s.step();
    assert.equal(s.requests.length, 1);
    const from = s.clock.now();
    await seconds(s, 59);
    assert.equal(s.requests.length, 1, "no wake each second");
    assert.equal(s.brain.unread().length, 1, "a wake that never happened read nothing");
    assert.deepEqual(JSON.parse(s.brain.state("holds")!), { why: "busy", until: from + MIN });
    fs.writeFileSync(s.ctl("wake-now"), "");
    await s.step();
    assert.equal(s.requests.length, 2, "wake-now is at once");
    up = true;
    await seconds(s, 119);
    assert.equal(s.requests.length, 2, "two minutes after the second");
    await seconds(s, 2);
    assert.equal(s.requests.length, 3);
    assert.equal(s.brain.lastWakes(1)[0]!.reason, "message");
    assert.deepEqual(s.brain.unread(), []);
    await s.run(11 * HOUR);
    assert.ok(s.requests.length > 3);
    assert.deepEqual(givenIn(s, "are you there?"), [0, 1, 2]);
    assert.equal(ofType(s, "message-read").length, 1);
  });
}

test("a wake that ends well without a word does not start again at once for the same message", async () => {
  const s = setup([() => []]);
  s.inbox("1.json", JSON.stringify({ text: "are you there?" }));
  await s.step();
  await seconds(s, 59);
  assert.equal(s.requests.length, 1);
  await s.run(HOUR);
  assert.equal(s.requests.length, 8, "after 1, 2, 4, 8 and then each 15 minutes");
});

test("a message is given again when the power goes before it was answered, whether the wake had begun to speak or not", async () => {
  for (const spoke of [true, false]) {
    const s = setup(usesThenBlocks(spoke ? [{ type: "text", text: "I read it" }] : [{ type: "other", raw: {} }]));
    lived(s);
    s.inbox("1.json", JSON.stringify({ text: "are you there?" }));
    await s.life.tick();
    await new Promise((r) => setImmediate(r));
    s.clock.advance(MIN);
    await s.life.tick();
    assert.ok(!fs.existsSync(path.join(s.dir, WAKE_INBOX_FILE)), "not handed over a second time in the same wake");
    s.clock.advance(HOUR); // the power goes
    const again = s.newLife();
    again.recover();
    s.clock.advance(MIN);
    await again.tick();
    assert.deepEqual(givenIn(s, "are you there?"), [0, 1]);
    await again.stop();
  }
});

test("a new mind that has spoken counts as told, also when the power goes then", async () => {
  const s = setup(usesThenBlocks([{ type: "text", text: "hm" }]));
  think(s, OPUS);
  await s.life.tick();
  await new Promise((r) => setImmediate(r));
  let life = s.life;
  for (const m of [QWEN, OPUS]) {
    think(s, m);
    s.clock.advance(5 * MIN); // the power goes
    life = s.newLife();
    life.recover();
    await life.tick();
    await new Promise((r) => setImmediate(r));
  }
  assert.match(s.requests[1]!.prompt, /You now think with qwen3:8b\. Before, it was Claude Opus\./);
  assert.match(s.requests[2]!.prompt, /You now think with Claude Opus\. Before, it was qwen3:8b\./);
  await life.stop();
});

test("back on Claude, the hours on another model do not count against its five-hour quota", async () => {
  const s = lasting(90, 5, { quota: { fiveHour: 0.2 } }); // one hour in five
  lived(s);
  think(s, { ...QWEN, ...minutes(1000) });
  fs.writeFileSync(s.ctl("wake-now"), "");
  await s.step();
  think(s, null);
  await s.run(5 * MIN);
  assert.equal(s.requests.length, 2);
  assert.equal(s.requests[1]!.mind, undefined);
  await s.run(10 * MIN);
  assert.equal(s.requests.length, 2, "its own 90 minutes do count");
  assert.match(ofType(s, "decision").at(-1)!.payload.reason, /quota/);
});

test("time limit: a wake is told no more time than today's minutes allow; wake-now and a last wake keep their length", async () => {
  const { nudge } = await import("../src/nudge.ts");
  const start = async (o: { at?: number; wakeNow?: boolean; diesAt?: number } = {}) => {
    const s = setup(blocking);
    s.clock.advance(o.at ?? 0);
    const w = s.brain.startWake("alarm", "m");
    s.clock.advance(50 * MIN);
    s.brain.rest(w.id, { note: "n", nextWakeAt: s.clock.now(), deepNext: false });
    s.brain.endWake(w.id, { status: "rested", costUsd: 0, weekDelta: 0 });
    s.brain.setState("born", "1");
    if (o.diesAt) fs.writeFileSync(path.join(s.dir, "life.json"), JSON.stringify({ lifeId: 1, bornAt: START, lifespanDays: 1, diesAt: s.clock.now() + o.diesAt, mode: "with" }));
    if (o.wakeNow) fs.writeFileSync(s.ctl("wake-now"), "");
    think(s, QWEN);
    await s.life.tick();
    const endsAt = JSON.parse(fs.readFileSync(path.join(s.dir, "wake-end.json"), "utf8")).endsAt;
    return { s, left: (endsAt - s.clock.now()) / MIN, endsAt };
  };
  const a = await start();
  assert.equal(a.left, 10);
  assert.match(a.s.requests[0]!.prompt, /You can stay up 10 min \(until 09:00\)/);
  await runFor(a.s, 5 * MIN);
  assert.match(nudge(path.join(a.s.dir, "wake-end.json"), a.s.clock.now())!, /About 5 minutes of this wake are left \(it ends at 09:00\) because your energy for now is used up/);
  await runFor(a.s, 4 * MIN);
  assert.deepEqual(ofType(a.s, "wake-abort"), []);
  await runFor(a.s, MIN);
  await a.s.life.settled();
  assert.equal(ofType(a.s, "wake-abort").length, 1);

  const b = await start({ wakeNow: true });
  assert.equal(b.left, 60);
  await runFor(b.s, 59 * MIN);
  assert.deepEqual(ofType(b.s, "wake-ending").concat(ofType(b.s, "wake-abort")), [], "and it is not cut short");
  await b.s.life.stop();

  // the minutes come back at midnight, 5 minutes from here
  const c = await start({ at: 15 * HOUR + 5 * MIN });
  assert.equal(c.left, 60);
  await c.s.life.stop();

  // its life ends in 30 minutes: these 10 are not its last wake, which comes at the end and has its own length
  const d = await start({ diesAt: 30 * MIN });
  assert.equal(d.left, 10);
  assert.equal(JSON.parse(fs.readFileSync(path.join(d.s.dir, "wake-end.json"), "utf8")).last, undefined);
  assert.doesNotMatch(d.s.requests[0]!.prompt, /This is your last wake/);
  await runFor(d.s, 10 * MIN);
  await d.s.life.settled();
  await runFor(d.s, 20 * MIN);
  assert.equal(d.s.requests.length, 2);
  assert.match(d.s.requests[1]!.prompt, /This is your last wake/);
  assert.match(d.s.requests[1]!.prompt, /You can stay up 15 min/);
  // so that the answer to its rest promises no other wake
  assert.equal(JSON.parse(fs.readFileSync(path.join(d.s.dir, "wake-end.json"), "utf8")).last, true);
  await d.s.life.stop();
});

test("a wake that spoke, chose a long rest and then failed does not hold up a new message, also after a restart", async () => {
  for (const restart of [false, true]) {
    const h: { s?: S } = {};
    const s = (h.s = setup([(r) => [...(rests(h.s!.brain, h.s!.clock, 24 * 60)(r) as ModelEvent[]), ...DOWN], (r) => rests(h.s!.brain, h.s!.clock, 60)(r)]));
    await s.step();
    const w = s.brain.lastWakes(1)[0]!;
    assert.equal(w.status, "error");
    assert.equal(w.nextWakeAt, START + 24 * HOUR);
    s.clock.advance(MIN);
    s.inbox("1.json", JSON.stringify({ text: "are you there?" }));
    const life = restart ? s.newLife() : s.life;
    if (restart) life.recover();
    await life.tick();
    await life.settled();
    assert.equal(s.requests.length, 2);
    assert.equal(s.brain.lastWakes(1)[0]!.reason, "message");
    assert.deepEqual(s.brain.unread(), []);
  }
});

for (const [name, silent] of [["failed", DOWN], ["ended without a word", []]] as const) {
  test(`a message is tried again soon after a wake that ${name}, across restarts, and is given once in the wake that works`, async () => {
    let up = false;
    const h: { s?: S } = {};
    const s = (h.s = setup([(r) => (up ? rests(h.s!.brain, h.s!.clock, 600)(r) : [...silent])]));
    lived(s);
    s.inbox("1.json", JSON.stringify({ text: "are you there?" }));
    await s.step();
    let life = s.life;
    const go = async (ms: number, every: number) => {
      for (let t = 0; t < ms; t += every) {
        s.clock.advance(every);
        await life.tick();
        await life.settled();
      }
    };
    for (let i = 0; i < 3; i++) {
      life = s.newLife();
      life.recover();
      await go(19_000, 1000);
    }
    assert.equal(s.requests.length, 1, "no wake for each start or second");
    up = true;
    await go(5000, 1000);
    assert.equal(s.requests.length, 2);
    await go(11 * HOUR, MIN);
    assert.ok(s.requests.length > 2);
    assert.deepEqual(givenIn(s, "are you there?"), [0, 1]);
    assert.equal(ofType(s, "message-read").length, 1);
  });
}

for (const born of [false, true]) {
  test(`${born ? "later in life" : "newborn"}: while Claude cannot be reached, or refuses, a message stays unread and is given once in the wake that works`, async () => {
    for (const [name, status] of [["error-refused", "error"], ["error-401", "error"], ["error-429", "limit"]] as const) {
      const said = fs.readFileSync(path.join(import.meta.dirname, "fixtures", "claude", `${name}.jsonl`), "utf8");
      const claude = claudeAdapter({ bin: path.join(import.meta.dirname, "fixtures", "fake-claude.mjs"), mcpConfig: () => ({}), env: { ...process.env, FAKE_CLAUDE_JSONL: said.trim(), FAKE_CLAUDE_EXIT: "1" } });
      let up = false;
      const works = usesThenBlocks([{ type: "text", text: "I read it" }]);
      const s = setup({ run: (req, signal) => (up ? works : claude).run(req, signal) });
      if (born) lived(s);
      s.inbox("1.json", JSON.stringify({ text: "are you there?" }));
      await s.step();
      const w = s.brain.lastWakes(1)[0]!;
      assert.equal(w.status, status, name);
      assert.equal(s.brain.unread().length, 1);
      assert.equal(s.brain.state("born"), born ? "1" : null);
      await seconds(s, 59);
      assert.equal(s.requests.length, 1, "no loop");
      if (name === "error-401") assert.equal(JSON.parse(s.brain.state("holds")!).why, "signin");
      up = true;
      if (name === "error-401") fs.writeFileSync(s.ctl("wake-now"), ""); // it cannot sign in: this is how it goes on
      else s.clock.advance(2000); // also after a refusal for a limit that is not known to be one: another try is soon
      await s.life.tick();
      await new Promise((r) => setImmediate(r));
      assert.equal(s.requests.length, 2);
      assert.equal(s.requests[1]!.prompt.startsWith(BIRTH), !born, "the birth text is given until a wake has happened");
      assert.deepEqual(s.brain.unread(), []);
      assert.equal(s.brain.state("born"), "1");
      await s.life.stop();
      assert.deepEqual(givenIn(s, "are you there?"), [0, 1]);
      assert.equal(ofType(s, "message-read").length, 1);
    }
  });
}

test("a change of mind after a wake that never happened wakes it at once with the waiting message", async () => {
  for (const [from, to] of [[null, QWEN], [QWEN, OPUS], [QWEN, null]] as const) {
    const h: { s?: S } = {};
    const s = (h.s = setup([(r) => (h.s!.requests.length === 1 ? DOWN : rests(h.s!.brain, h.s!.clock, 600)(r))]));
    lived(s);
    think(s, from);
    s.inbox("1.json", JSON.stringify({ text: "are you there?" }));
    await s.step();
    if (from === QWEN) think(s, { ...QWEN, ...minutes(90) }); // only its limit: the same mind
    await seconds(s, 5);
    assert.equal(s.requests.length, 1);
    think(s, to);
    await seconds(s, 1);
    assert.equal(s.requests.length, 2);
    assert.equal(s.requests[1]!.mind?.name, to?.name);
    assert.equal(s.brain.lastWakes(1)[0]!.reason, "message");
    assert.match(s.requests[1]!.prompt, /are you there\?/);
    assert.deepEqual(s.brain.unread(), []);
  }
});

test("a wake is told of the connections it was given, and has their tools until they are taken back", async (t) => {
  const { createServer } = await import("node:http");
  let connections: object[] = [{ id: "c1", name: "House", kind: "Home Assistant", may: "alone" }];
  let up = true;
  const server = createServer((_q, res) => { res.writeHead(up ? 200 : 500, { "content-type": "application/json" }); res.end(JSON.stringify({ connections })); });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const s: ReturnType<typeof setup> = setup(Array.from({ length: 6 }, (): Script => (req) => { s.brain.rest(req.wakeId, { note: "n", nextWakeAt: s.clock.now() + MIN, deepNext: false }); return [{ type: "text", text: "x" }, { type: "end", reason: "done", costUsd: 0 }]; }));
  const wake = async () => { s.clock.advance(2 * MIN); await s.step(); return s.requests.at(-1)!.prompt; };
  await s.step();
  assert.doesNotMatch(await wake(), /to use outside/);
  fs.writeFileSync(s.ctl("connect.json"), JSON.stringify({ url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, token: "tok" }));
  assert.match(await wake(), /- c1: "House" \("Home Assistant"\), you may change things\n/);
  assert.equal(s.brain.state("connections"), "1");
  up = false;
  assert.match(await wake(), /could not be looked up just now/);
  assert.equal(s.brain.state("connections"), "1");
  up = true; connections = [];
  assert.doesNotMatch(await wake(), /to use outside/);
  assert.equal(s.brain.state("connections"), "");
  up = false;
  assert.doesNotMatch(await wake(), /to use outside/);
});

test("a limit that is known holds its person's words back until it lifts, and says so; other words wait for a guess too", async () => {
  const until = START + 2 * HOUR;
  const h: { s?: S } = {};
  const s = (h.s = setup([() => [usageInfo(1, 0.1, until, START + 6 * 24 * HOUR), { type: "end", reason: "limit", costUsd: 0 }], (r) => rests(h.s!.brain, h.s!.clock, 600)(r)], { utilizationScale: 1 }));
  lived(s);
  s.inbox("1.json", JSON.stringify({ text: "are you there?" }));
  await s.step();
  await s.run(2 * HOUR - 2 * MIN);
  assert.equal(s.requests.length, 1);
  assert.deepEqual(JSON.parse(s.brain.state("holds")!), { why: "usage", until });
  await s.run(3 * MIN);
  assert.equal(s.requests.length, 2);
  assert.deepEqual([s.brain.unread(), s.brain.state("holds")], [[], ""]);
});

test("its person's words go on top of what waits for the running wake, and nothing is handed over twice", async () => {
  const { deliver } = await import("../src/nudge.ts");
  const m = driven(), s = setup(m.adapter);
  s.brain.setState("born", "1");
  await s.life.tick();
  const put = (n: number, kind: string, text: string) => s.brain.db.prepare("INSERT INTO heard (n, room, room_name, kind, who, text, at) VALUES (?, 1, 'Kitchen', ?, 'Moss', ?, ?)").run(n, kind, text, s.clock.now());
  const rooms = s.life as unknown as { rooms: unknown };
  rooms.rooms = { tick() {} };
  for (let i = 1; i <= 25; i++) put(i, "creature", `word ${i}`);
  await s.life.tick();
  s.brain.receive("are you there?");
  put(26, "person", "and you all?");
  await s.life.tick();
  const file = path.join(s.dir, WAKE_INBOX_FILE), said = deliver(file)!;
  assert.match(said, /^In "Kitchen", your person: and you all\?|^A message from the person who made you: are you there\?/);
  assert.ok(said.indexOf("and you all?") < said.indexOf("word 1") && said.indexOf("are you there?") < said.indexOf("word 1"));
  assert.ok(!fs.existsSync(`${file}.back`));
  await m.does(RESULT);
  await m.does(TEXT);
  assert.deepEqual(s.brain.unread(), []);
  await s.life.tick();
  assert.equal(deliver(file), null);
  await s.life.stop();
});

test("what is too long for a wake's text is shortened, told and kept to read; its person's words come first and whole", async () => {
  const h: { s?: ReturnType<typeof setup> } = {};
  const file = () => path.join(h.s!.dir, "wake-text.md");
  let kept = "";
  const s = (h.s = setup([
    (r) => rests(h.s!.brain, h.s!.clock, 600, { note: `The film is half done. ${Array.from({ length: 3_000 }, (_, i) => `scene${i}`).join(" ")}. The key is in the blue folder.` })(r),
    (r) => { kept = fs.readFileSync(file(), "utf8"); return rests(h.s!.brain, h.s!.clock, 600)(r); },
  ]));
  await s.step();
  assert.ok(!fs.existsSync(file()), "a birth is told whole");
  const words = `Please ${Array.from({ length: 500 }, (_, i) => `look${i}`).join(" ")} and call me at noon.`;
  s.inbox("m.json", JSON.stringify({ text: words }));
  s.clock.advance(MIN);
  await s.step();
  const p = s.requests[1]!.prompt;
  assert.ok(p.includes(words), "all of the message");
  assert.equal(s.brain.unread().length, 0);
  assert.ok(p.indexOf(words) < p.indexOf("The film is half done."));
  assert.match(p, /^It is .*\n\nThis text was too long to give you whole, so these parts are shortened: your last note to yourself\. All of it is in .*wake-text\.md until this wake ends/);
  assert.match(p, /… \(shortened\)/);
  assert.ok(p.length <= MAX_CHARS + words.length + 100, String(p.length));
  assert.match(p, /You can stay up/, "what comes after the long part is still there");
  assert.match(kept, /The key is in the blue folder\./);
  assert.ok(!fs.existsSync(file()), "gone when the wake is over");
});

test("the parts that matter least are shortened first, and nothing that has to be told is cut", async () => {
  const { fit } = await import("../src/context.ts");
  const parts = [{ text: "Now." }, { text: "a ".repeat(5_000), name: "one", least: 500, rank: 2 }, { text: "b ".repeat(5_000), name: "two", by: "look", least: 500, rank: 1 }, { text: "The end." }];
  assert.equal(fit(parts, 30_000), parts.map((p) => p.text).join("\n\n"));
  const some = fit(parts, 15_000);
  assert.ok(some.length <= 15_000);
  assert.ok(some.includes(parts[1]!.text), "what matters more stays whole");
  assert.match(some, /shortened: two \(look shows all of it\)\.\n/);
  const least = fit(parts, 100);
  assert.match(least, /shortened: one; two \(look shows all of it\)\./);
  assert.ok(least.endsWith("The end."), "nothing that has to be told is cut, whatever the limit");
  assert.doesNotMatch(fit([{ text: "Now." }, { text: "😀".repeat(400), name: "x", least: 101, rank: 1 }], 100), /\p{Surrogate}/u);
});

test("words of its person that were read in a wake that broke off before the answer come again, once", async () => {
  const broke: Script = () => [{ type: "text", text: "let me see" }, { type: "end", reason: "error", costUsd: 0.01, detail: "crash" }];
  const h: { s?: ReturnType<typeof setup> } = {};
  const answers: Script = (r) => (h.s!.brain.say("yes, I am", r.wakeId), broke(r));
  const s = (h.s = setup([broke, broke, answers]));
  lived(s);
  s.inbox("1.json", JSON.stringify({ text: "are you there?" }));
  await s.step();
  assert.deepEqual(s.brain.unread().map((m) => m.text), ["are you there?"]);
  await seconds(s, 50);
  assert.equal(s.requests.length, 1, "not at once again");
  await seconds(s, 20);
  assert.equal(s.requests.length, 2);
  assert.match(s.requests[1]!.prompt, /are you there\?[\s\S]*cut off before you answered/);
  assert.deepEqual(s.brain.unread(), [], "the second time is the last");
  // one that was answered before the end does not come again
  s.inbox("2.json", JSON.stringify({ text: "and now?" }));
  await s.step();
  assert.equal(s.requests.length, 3);
  assert.deepEqual(s.brain.unread(), []);
});
