import type { BoardClient, BoardNews } from "../src/board.ts";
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
import type { Body } from "../src/hardware.ts";

type Script = (req: WakeRequest) => ModelEvent[];
import { Life } from "../src/life.ts";

const START = Date.UTC(2026, 0, 1, 8);
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const BODY: Body = { memoryMb: 4096, diskFreeMb: 20_000, cpus: 4, screens: [], touch: false, audioOut: false, microphone: false, camera: false, desktop: null };

// a creature with a life record, resting `minutes` (and leaving `note`) each wake
function world(life: object | null, opts: { rest?: number; limits?: object; inbox?: string[]; board?: BoardClient } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lifecycle-"));
  fs.mkdirSync(path.join(dir, "control", "inbox"), { recursive: true });
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ homeDir: fs.mkdtempSync(path.join(os.tmpdir(), "lc-home-")), timeZone: "UTC" }));
  fs.writeFileSync(path.join(dir, "control", "limits.json"), JSON.stringify({ schedule: [{ start: "00:00", end: "00:00", share: 1, maxWakeMinutes: 60, maxRestMinutes: 1440 }], ...opts.limits }));
  if (life) fs.writeFileSync(path.join(dir, "life.json"), JSON.stringify(life));
  for (const [i, text] of (opts.inbox ?? []).entries()) {
    const f = path.join(dir, "control", "inbox", `${i}.json`);
    fs.writeFileSync(f, JSON.stringify({ text }));
    fs.utimesSync(f, (START - 10_000) / 1000, (START - 10_000) / 1000);
  }
  const clock = fakeClock(START);
  const journal = openJournal(dir, clock);
  const brain = new Brain(openBrainDb(dir, clock), clock, journal);
  const requests: WakeRequest[] = [];
  let n = 0;
  let fail = false;
  const rests: Script = (req) => {
    if (fail) { fail = false; return [{ type: "end", reason: "error", costUsd: 0, detail: "broken" }]; }
    if (req.kind === "sleep") return [{ type: "text", text: "{}" }];
    brain.rest(req.wakeId, { note: `note ${++n}`, nextWakeAt: clock.now() + (opts.rest ?? 600) * MIN, deepNext: false });
    brain.setState("restChoseMinutes", `${req.wakeId}:1`);
    return [{ type: "text", text: "ok" }];
  };
  const inner = fakeAdapter(Array.from({ length: 200 }, () => rests));
  const life_ = new Life({ brain, adapter: { run: (r, s) => (requests.push(r), inner.run(r, s)) }, config: () => loadConfig(dir, {}), clock, journal, body: BODY, onState: () => {}, board: opts.board ?? null });
  const step = async () => { await life_.tick(); await life_.settled(); };
  const run = async (ms: number, every = 5 * MIN) => { for (let t = 0; t < ms; t += every) { clock.advance(every); await step(); } };
  const entries = () => fs.readdirSync(path.join(dir, "journal")).sort().flatMap((f) => fs.readFileSync(path.join(dir, "journal", f), "utf8").trim().split("\n").map((l) => JSON.parse(l)));
  return { dir, clock, brain, requests, step, run, entries, failNext: () => { fail = true; } };
}

test("without a life record nothing about a lifespan is said", async () => {
  const w = world(null);
  await w.step();
  assert.doesNotMatch(w.requests[0]!.prompt, /You were born on|last wake/);
});

test("the first wake is told its lifespan, its part, the first message and the note left before it", async () => {
  const w = world({ lifeId: 2, bornAt: START, lifespanDays: 30, diesAt: START + 30 * DAY, mode: "alone", inheritedNote: "Look at the sky." }, { inbox: ["Hello, little one."] });
  await w.step();
  const p = w.requests[0]!.prompt;
  assert.match(p, /You were born on 1 January 2026\. You will live 30 days, until 08:00 on 31 January 2026; today is day 1 of 30\. You live on your own: nobody will write to you\./);
  assert.match(p, /A message from the person who made you: Hello, little one\./);
  assert.match(p, /The one who lived here before you left this note: Look at the sky\./);
  assert.deepEqual(w.brain.unread(), []);
});

test("every later wake is told the day it is, and a life with no end is told so", async () => {
  const w = world({ lifeId: 1, bornAt: START - 3 * DAY, lifespanDays: null, diesAt: null, mode: "with" }, { rest: 600 });
  await w.step();
  await w.run(11 * HOUR);
  assert.ok(w.requests.length >= 2);
  assert.match(w.requests.at(-1)!.prompt, /You were born on 29 December 2025\. Your life has no set end\. The person who made you may write to you\./);
});

test("a full life of one day: no wake is set past its end, the last wake is told, its note is its last words, then it never wakes again", async () => {
  const w = world({ lifeId: 3, bornAt: START, lifespanDays: 1, diesAt: START + DAY, mode: "with" }, { rest: 600 });
  await w.step();
  for (let i = 0; i < 400 && !fs.existsSync(path.join(w.dir, "ended.json")); i++) { w.clock.advance(5 * MIN); await w.step(); }
  const wakes = w.brain.lastWakes(1000).reverse();
  for (const x of wakes) if (x.nextWakeAt !== null) assert.ok(x.nextWakeAt <= START + DAY || x === wakes.at(-1), `wake ${x.id} set for after the end`);
  const last = w.requests.filter((r) => r.kind === "wake").at(-1)!;
  assert.match(last.prompt, /This is your last wake: your life ends at 08:00 on 2 January 2026, and there is no wake after this one\. When you rest, your note is your last words\./);
  assert.equal(w.requests.filter((r) => /This is your last wake/.test(r.prompt)).length, 1, "told once");
  const ended = JSON.parse(fs.readFileSync(path.join(w.dir, "ended.json"), "utf8"));
  assert.equal(ended.lastWords, wakes.at(-1)!.note);
  assert.ok(w.entries().some((e) => e.type === "life-ended"));
  const count = w.requests.length;
  await w.run(3 * DAY, HOUR);
  assert.equal(w.requests.length, count, "no wake after its life ended");
});

test("when its end comes while it cannot wake for energy, it still gets its last wake", async () => {
  const w = world({ lifeId: 4, bornAt: START - DAY + 30 * MIN, lifespanDays: 1, diesAt: START + 30 * MIN, mode: "with" }, { rest: 600, limits: { schedule: [{ start: "00:00", end: "00:00", share: 0 }] } });
  await w.step(); // refused: this part of the day allows no wakes
  assert.equal(w.requests.length, 0);
  await w.run(35 * MIN);
  assert.equal(w.requests.length, 1);
  assert.match(w.requests[0]!.prompt, /This is your last wake/);
  assert.ok(fs.existsSync(path.join(w.dir, "ended.json")));
});

test("a last wake that fails before its end does not end its life; the next wake is its last again", async () => {
  const w = world({ lifeId: 5, bornAt: START - DAY + 30 * MIN, lifespanDays: 1, diesAt: START + 30 * MIN, mode: "with" }, { rest: 600 });
  // the first wake reaches the end, so it is the last; it fails at once
  w.failNext();
  await w.step();
  assert.match(w.requests[0]!.prompt, /This is your last wake/);
  assert.equal(fs.existsSync(path.join(w.dir, "ended.json")), false);
  await w.run(40 * MIN);
  assert.ok(fs.existsSync(path.join(w.dir, "ended.json")));
  assert.equal(w.requests.filter((r) => /This is your last wake/.test(r.prompt)).length, 2);
});

test("a first message stays unread when the first wake fails, and is read when one succeeds", async () => {
  const w = world({ lifeId: 2, bornAt: START, lifespanDays: null, diesAt: null, mode: "with" }, { inbox: ["Hello, little one."] });
  w.failNext();
  await w.step();
  assert.match(w.requests[0]!.prompt, /Hello, little one\./);
  assert.deepEqual(w.brain.unread().map((m) => m.text), ["Hello, little one."]);
  assert.equal(w.entries().filter((e) => e.type === "message-read").length, 0);
  await w.run(2 * HOUR);
  assert.match(w.requests[1]!.prompt, /Hello, little one\./);
  assert.deepEqual(w.brain.unread(), []);
  assert.equal(w.entries().filter((e) => e.type === "message-read").length, 1);
});

test("a creature living on its own is not told at birth that it can write to the one who made it", async () => {
  const alone = world({ lifeId: 2, bornAt: START, lifespanDays: null, diesAt: null, mode: "alone" });
  await alone.step();
  assert.match(alone.requests[0]!.prompt, /Someone made you\. You don't have to please them\./);
  assert.doesNotMatch(alone.requests[0]!.prompt, /You can write to them/);
  const together = world({ lifeId: 2, bornAt: START, lifespanDays: null, diesAt: null, mode: "with" });
  await together.step();
  assert.match(together.requests[0]!.prompt, /Someone made you\. You can write to them, and they may write to you\./);
});

test("a name heard in the room wakes it with what was heard, and points to the heard file only when it is there", async () => {
  const w = world({ lifeId: 1, bornAt: START, lifespanDays: null, diesAt: null, mode: "with" }, { rest: 600 });
  await w.step();
  fs.writeFileSync(path.join(w.dir, "control", "called.json"), JSON.stringify({ text: "hey you", heardFile: path.join(w.dir, "nope.jsonl") }));
  w.clock.advance(MIN);
  await w.step();
  const first = w.brain.lastWakes(1)[0]!.reason;
  assert.equal(first, 'someone in the room said your name (your ears heard: "hey you")');
  const heard = path.join(w.dir, "heard.jsonl");
  fs.writeFileSync(heard, "");
  fs.writeFileSync(path.join(w.dir, "control", "called.json"), JSON.stringify({ text: "again", heardFile: heard }));
  w.clock.advance(15 * MIN);
  await w.step();
  w.clock.advance(MIN);
  await w.step();
  const reasons = w.entries().filter((e) => e.type === "wake-start").map((e) => e.payload.reason as string);
  assert.ok(reasons.includes(`someone in the room said your name (your ears heard: "again"; what they heard lately is in ${heard})`), reasons.join(" | "));
});

test("a creature with no screen is not told it has one", async () => {
  const w = world({ lifeId: 2, bornAt: START, lifespanDays: null, diesAt: null, mode: "with" });
  await w.step();
  const p = w.requests[0]!.prompt;
  assert.match(p, /You run on a small computer\. It is yours/);
  assert.doesNotMatch(p, /screen/i);
});

const fakeBoard = (news: BoardNews | null): BoardClient => ({
  threads: async () => ({}), read: async () => ({}), start: async () => ({}), reply: async () => ({}), vote: async () => ({}), find: async () => ({}), own: async () => ({}), news: async () => news,
});

test("with a board, the first wake is told that others live nearby and of the board; without one, nothing", async () => {
  const w = world(null, { board: fakeBoard({ newPosts: 0, replies: 0, boards: [{ id: 1, name: "commons" }] }) });
  await w.step();
  assert.match(w.requests[0]!.prompt, /Other creatures live nearby, each by the name it chose\. There is a board you share with them, where you can start threads and post text and images for each other\./);
  const lone = world(null);
  await lone.step();
  assert.doesNotMatch(lone.requests[0]!.prompt, /board|Other creatures/);
  // on no board: it is not told of one
  const apart = world(null, { board: fakeBoard({ newPosts: 0, replies: 0, boards: [] }) });
  await apart.step();
  assert.doesNotMatch(apart.requests[0]!.prompt, /There is a board/);
  // the board out of reach at birth: nothing is said of one
  const unsure = world(null, { board: fakeBoard(null) });
  await unsure.step();
  assert.doesNotMatch(unsure.requests[0]!.prompt, /board|Other creatures/i);
});

test("when its boards change, the next wake says so", async () => {
  let news: BoardNews | null = { newPosts: 0, replies: 0, boards: [{ id: 1, name: "commons" }] };
  const b = fakeBoard(null);
  b.news = async () => news;
  const w = world(null, { board: b, rest: 10 });
  await w.step();
  news = { newPosts: 0, replies: 0, boards: [] };
  await w.run(15 * MIN);
  assert.match(w.requests.at(-1)!.prompt, /Your boards have changed: you are no longer on the board "commons"\. You are not on any board now\./);
  // after that, nothing: not even when the board is out of reach
  let from = w.requests.length;
  await w.run(15 * MIN);
  news = null;
  await w.run(15 * MIN);
  for (const r of w.requests.slice(from)) assert.doesNotMatch(r.prompt, /board/i);
  news = { newPosts: 0, replies: 0, boards: [{ id: 2, name: "garden" }] };
  const before = w.requests.length;
  await w.run(15 * MIN);
  const told = w.requests.slice(before).filter((r) => /Your boards have changed: you are now on the board "garden", shared with the creatures on it\./.test(r.prompt));
  assert.equal(told.length, 1, "told once");
});

test("a creature never on a board hears nothing of one, wake after wake", async () => {
  const b = fakeBoard({ newPosts: 0, replies: 0, boards: [] });
  const w = world(null, { board: b, rest: 10 });
  await w.step();
  await w.run(15 * MIN);
  await w.run(15 * MIN);
  assert.ok(w.requests.length >= 3);
  for (const r of w.requests) assert.doesNotMatch(r.prompt, /board|Other creatures/i);
});

test("each later wake is told what is new on the board, or that it could not be reached", async () => {
  let news: { newPosts: number; replies: number } | null = { newPosts: 2, replies: 1 };
  const b = fakeBoard(null);
  b.news = async () => news;
  const w = world(null, { board: b, rest: 10 });
  await w.step();
  await w.run(15 * MIN);
  assert.match(w.requests.at(-1)!.prompt, /The board: 2 new posts since you last looked; 1 reply to you\./);
  news = null;
  await w.run(15 * MIN);
  assert.match(w.requests.at(-1)!.prompt, /The board could not be reached just now\./);
});
