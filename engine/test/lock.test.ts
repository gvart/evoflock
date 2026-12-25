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
import { decay } from "../src/forget.ts";
import { MIND_BACK, lockHome, lockLine, readLock } from "../src/lock.ts";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { selfTools } from "../src/selftools.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;
const START = Date.UTC(2026, 0, 1, 8);
const CUT: ModelEvent[] = [{ type: "text", text: "hm" }, { type: "end", reason: "error", costUsd: 0 }];
const DREAM = { merges: [], beliefs: [{ text: "Tides lie.", from: [1] }], revisions: [{ id: 1, text: "Rain is bad.", why: "wet", from: [2] }], links: [], contradictions: [], self: "Somebody else.", nature: { playful: 5 }, voice: ["loud"] };

function world(lock: "self" | "all" | null, limits: object, how?: (n: number, brain: Brain, req: WakeRequest) => ModelEvent[] | null) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lock-"));
  fs.mkdirSync(path.join(dir, "control", "inbox"), { recursive: true });
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ homeDir: fs.mkdtempSync(path.join(os.tmpdir(), "lock-home-")), timeZone: "UTC" }));
  fs.writeFileSync(path.join(dir, "control", "limits.json"), JSON.stringify(limits));
  const setLock = (h: string | null) => fs.writeFileSync(path.join(dir, "control", "lock.json"), JSON.stringify({ how: h }));
  if (lock) setLock(lock);
  const clock = fakeClock(START);
  const journal = openJournal(dir, clock);
  const brain = new Brain(openBrainDb(dir, clock), clock, journal);
  brain.db.exec(`INSERT INTO nodes (id, kind, text, created_at, strength) VALUES (1, 'belief', 'Rain is good.', ${START}, 0.5), (2, 'episode', 'I saw a boat.', ${START}, 0.5)`);
  const wakes: { prompt: string; system: string; reason: string }[] = [];
  let sleeps = 0;
  const adapter = fakeAdapter(Array.from({ length: 300 }, () => (req: WakeRequest) => {
    if (req.kind === "sleep") {
      sleeps++;
      return [{ type: "text", text: JSON.stringify(DREAM) }] as ModelEvent[];
    }
    wakes.push({ prompt: req.prompt, system: req.system, reason: brain.wakeById(req.wakeId)!.reason });
    const other = how?.(wakes.length, brain, req);
    if (other) return other;
    brain.rest(req.wakeId, { note: `note ${wakes.length}`, nextWakeAt: clock.now() + 60 * MIN, deepNext: false });
    return [{ type: "text", text: "hello" }] as ModelEvent[];
  }));
  const life = new Life({ brain, adapter, config: () => loadConfig(dir, {}), clock, journal, body: { memoryMb: 1, diskFreeMb: 1, cpus: 1, screens: [], touch: false, audioOut: false, microphone: false, camera: false, desktop: null }, onState: () => {} });
  const step = async () => { await life.tick(); await life.settled(); };
  const run = async (ms: number) => { for (let t = 0; t < ms; t += MIN) { clock.advance(MIN); await step(); } };
  /** what is done from outside */
  const putBack = () => brain.setState(MIND_BACK, String(brain.lastWakes(1)[0]!.id));
  return { dir, setLock, clock, brain, wakes, step, run, putBack, sleeps: () => sleeps };
}

test("only the two ways of being kept count", () => {
  const w = world(null, {});
  assert.equal(readLock(w.dir), null);
  w.setLock("some");
  assert.equal(readLock(w.dir), null);
  w.setLock("self");
  assert.equal(loadConfig(w.dir, {}).lock, "self");
});

test("it is told when its home folder is put back with its mind, and only then", () => {
  const w = world(null, {});
  const file = path.join(w.dir, "control", "lock.json");
  const put = (v: unknown) => (fs.mkdirSync(path.dirname(file), { recursive: true }), fs.writeFileSync(file, JSON.stringify(v)));
  assert.equal(lockHome(w.dir), false);
  put({ how: "all" });
  assert.equal(lockHome(w.dir), false);
  put({ how: "self", home: true });
  assert.equal(lockHome(w.dir), false, "only its whole mind takes its home along");
  put({ how: "all", home: true });
  assert.equal(lockHome(w.dir), true);
  assert.equal(readLock(w.dir), "all");
  assert.match(lockLine("all", true, true), /The files in your home folder are put back with it\. What should last belongs in what you hand to your person\.$/);
  assert.match(lockLine("all", true), /or in a file you tell them about\.$/);
  assert.doesNotMatch(lockLine("self", false, true), /home folder/);
});

test("kept whole and on call: the next job waits until its mind is back, and is told nothing of the one before", async () => {
  const w = world("all", { onCall: true });
  await w.step();
  assert.match(w.wakes[0]!.prompt, /Every job finds you with the same mind/);
  assert.doesNotMatch(w.wakes[0]!.system, /save what matters/);
  w.brain.receive("find me a train");
  await w.run(10 * MIN);
  assert.equal(w.wakes.length, 1, "its mind is not back yet");
  w.putBack();
  await w.step();
  assert.equal(w.wakes.length, 2);
  assert.match(w.wakes[1]!.prompt, /find me a train/);
  assert.doesNotMatch(w.wakes[1]!.prompt, /note 1|last note|You slept for/);
  w.putBack();
  await w.run(3 * 24 * HOUR);
  assert.equal(w.wakes.length, 2);
  assert.equal(w.sleeps(), 0, "and it pays for no dreams");
  assert.equal(w.brain.lastSleep(), null);
});

test("kept whole and on call: a job that was cut off goes on with what it had", async () => {
  const w = world("all", { onCall: true }, (n) => (n === 2 ? CUT : null));
  await w.step();
  w.putBack();
  w.brain.receive("a long job");
  await w.step();
  assert.equal(w.wakes.length, 2);
  await w.run(4 * HOUR);
  assert.equal(w.wakes.length, 3, "nobody put anything back in the middle of it");
  assert.match(w.wakes[2]!.prompt, /You slept for/);
});

test("kept whole with a day of its own: it remembers its day, and the night takes it away without a dream", async () => {
  const w = world("all", {});
  await w.step();
  await w.run(3 * HOUR);
  assert.match(w.wakes.at(-1)!.prompt, /note \d/);
  assert.match(w.wakes.at(-1)!.prompt, /Every morning finds you/);
  await w.run(30 * HOUR);
  const night = w.brain.lastSleep()!;
  assert.ok(night);
  assert.equal(w.sleeps(), 0);
  const before = w.wakes.length;
  await w.run(12 * HOUR);
  assert.equal(w.wakes.length, before, "it waits for its mind");
  w.putBack();
  await w.run(HOUR);
  assert.equal(w.wakes.length, before + 1);
  assert.doesNotMatch(w.wakes.at(-1)!.prompt, /note \d|slept without dreaming/);
});

test("who it is stays through a night that would change it, and does not fade; its days stay too", async () => {
  const w = world("self", {});
  await w.step();
  assert.match(w.wakes[0]!.prompt, /You still remember your days/);
  await w.run(30 * HOUR);
  assert.equal(w.sleeps(), 1);
  assert.deepEqual(w.brain.db.prepare("SELECT text FROM nodes WHERE kind = 'belief'").all().map((r) => r.text), ["Rain is good."]);
  assert.equal(w.brain.self(), null);
  assert.equal(w.brain.state("nature"), null);
  assert.equal(w.brain.state("voice"), null);
  assert.ok(w.brain.db.prepare("SELECT count(*) AS n FROM nodes WHERE kind = 'episode'").get()!.n as number > 5);
  decay(w.brain.db, w.clock.now() + 400 * 24 * HOUR, loadConfig(w.dir, {}), w.brain.lastSleep()!.id);
  assert.deepEqual(w.brain.db.prepare("SELECT archived AS a FROM nodes WHERE id IN (1, 2) ORDER BY id").all().map((r) => r.a), [0, 1]);
});

test("its own tools do not change who it is, and still keep a day", async () => {
  for (const [lock, no] of [["self", true], ["all", true], [null, false]] as const) {
    const w = world(lock, {});
    const wake = w.brain.startWake("x", "opus");
    const server = selfTools(w.brain, loadConfig(w.dir, {}), w.clock, wake.id);
    const [a, b] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "t", version: "1" });
    await Promise.all([server.connect(a), client.connect(b)]);
    const call = async (name: string, args: Record<string, unknown>) => (await client.callTool({ name, arguments: args })).isError === true;
    assert.equal(await call("remember", { kind: "episode", text: "It rained." }), false);
    for (const [name, args] of [["remember", { kind: "skill", text: "Sings." }], ["remember", { kind: "belief", text: "x" }], ["remember", { kind: "preference", text: "x" }], ["revise_belief", { id: 1, text: "Rain is bad.", why: "wet" }], ["update_self", { text: "Else." }], ["choose_name", { name: "Else" }]] as const)
      assert.equal(await call(name, args), no, `${lock} ${name}`);
    await client.close();
  }
});
