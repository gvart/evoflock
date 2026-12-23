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

const FACT = "You have a canvas: ~/canvas/index.html, a page of your own made of HTML, CSS and JavaScript, with anything beside it. It has no network. It is yours; use it or leave it.";
const MIN = 60_000;

function setup(o: { born?: boolean } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "canvas-"));
  fs.mkdirSync(path.join(dir, "control", "inbox"), { recursive: true });
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ homeDir: path.join(dir, "home"), timeZone: "UTC" }));
  const canvasDir = path.join(dir, "canvas");
  const clock = fakeClock(Date.UTC(2026, 0, 1, 8));
  const journal = openJournal(dir, clock);
  const brain = new Brain(openBrainDb(dir, clock), clock, journal);
  if (o.born) {
    brain.setState("born", "1");
    const w = brain.startWake("birth", "opus");
    brain.rest(w.id, { note: "hello", nextWakeAt: clock.now() + MIN, deepNext: false });
    brain.endWake(w.id, { status: "rested", costUsd: 0, weekDelta: 0 });
    clock.advance(5 * MIN);
  }
  const requests: WakeRequest[] = [];
  const failing = { next: false };
  const inner = fakeAdapter([(r): ModelEvent[] => {
    if (failing.next) return (failing.next = false), [{ type: "end", reason: "error", costUsd: 0 }];
    if (r.kind === "wake") brain.rest(r.wakeId, { note: "resting", nextWakeAt: clock.now() + 5 * MIN, deepNext: false });
    return [{ type: "text", text: "hello" }];
  }]);
  const life = new Life({
    brain, adapter: { run: (r, s) => (requests.push(r), inner.run(r, s)) }, config: () => loadConfig(dir, {}), clock, journal,
    body: { memoryMb: 1, diskFreeMb: 1, cpus: 1, screens: [], touch: false, audioOut: false, microphone: false, camera: false, desktop: null }, onState: () => {}, canvasDir,
  });
  const wake = async () => {
    const n = requests.length;
    for (let i = 0; i < 300 && requests.length === n; i++) {
      await life.tick();
      await life.settled();
      clock.advance(MIN);
    }
    assert.equal(requests.length, n + 1);
    return requests.at(-1)!.prompt;
  };
  return { canvasDir, wake, failing };
}

test("a new creature is told of its canvas once, and finds the empty folder", async () => {
  const s = setup();
  assert.equal((await s.wake()).split(FACT).length, 2);
  assert.deepEqual(fs.readdirSync(s.canvasDir), []);
  assert.ok(!/canvas/i.test(await s.wake()));
});

test("one that lives already is told in its next wake, and never again, also when it took the folder away", async () => {
  const s = setup({ born: true });
  assert.equal((await s.wake()).split(FACT).length, 2);
  fs.rmdirSync(s.canvasDir);
  assert.ok(!/canvas/i.test(await s.wake()));
  assert.equal(fs.existsSync(s.canvasDir), false);
});

test("a wake that never happened did not tell it: the next one does", async () => {
  const s = setup({ born: true });
  s.failing.next = true;
  assert.ok((await s.wake()).includes(FACT));
  assert.ok((await s.wake()).includes(FACT));
  assert.ok(!(await s.wake()).includes(FACT));
});

test("where the folder cannot be made it is not told of one, and wakes all the same", async () => {
  const s = setup({ born: true });
  fs.writeFileSync(s.canvasDir, "a file of its own");
  assert.ok(!/canvas/i.test(await s.wake()));
  fs.rmSync(s.canvasDir);
  assert.ok((await s.wake()).includes(FACT));
});
