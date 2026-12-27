import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ANSWER_NOW, nudge } from "../src/nudge.ts";

const MIN = 60_000;
const END = Date.UTC(2026, 0, 1, 16);
const file = (why: string | null = null) => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "nudge-")), "wake-end.json");
  fs.writeFileSync(f, JSON.stringify({ wakeId: 4, endsAt: END, why, zone: "Europe/Berlin" }));
  return f;
};

test("nothing until 5 minutes before the end, then one reminder with the time left", () => {
  const f = file();
  assert.equal(nudge(f, END - 6 * MIN), null);
  assert.equal(
    nudge(f, END - 4 * MIN),
    "About 4 minutes of this wake are left (it ends at 17:00). Finish what you are doing, save what matters, and call rest with a note to your next self, or the wake is cut off.",
  );
  assert.equal(nudge(f, END - 3 * MIN), null, "told once");
});

test("a new end is told again, and an energy stop says why", () => {
  const f = file();
  nudge(f, END - MIN);
  fs.writeFileSync(f, JSON.stringify({ wakeId: 4, endsAt: END - 2 * MIN, why: "reserve" }));
  assert.match(nudge(f, END - 5 * MIN)!, /^About 3 minutes .* because your energy for now is used up; it refills over time\./);
});

test("no file, no reminder", () => {
  assert.equal(nudge(path.join(os.tmpdir(), "no-such-wake-end.json"), END), null);
});

test("run as a hook it prints added context for Claude Code", () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "nudge-")), "wake-end.json");
  fs.writeFileSync(f, JSON.stringify({ wakeId: 1, endsAt: Date.now() + 2 * MIN, why: null }));
  const r = spawnSync(process.execPath, [path.join(import.meta.dirname, "..", "src", "nudge.ts"), f], { input: "{}", encoding: "utf8" });
  const out = JSON.parse(r.stdout);
  assert.equal(out.hookSpecificOutput.hookEventName, "PostToolUse");
  assert.match(out.hookSpecificOutput.additionalContext, /^About 2 minutes/);
});

test("deliver hands over waiting messages once, in the words Wren reads", async () => {
  const { deliver } = await import("../src/nudge.ts");
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "inbox-")), "wake-inbox.json");
  assert.equal(deliver(f), null);
  fs.writeFileSync(f, JSON.stringify([{ id: 3, text: "hi" }, { id: 4, text: "and hello" }]));
  assert.equal(deliver(f), `A message from the person who made you: hi\n\nA message from the person who made you: and hello\n\n${ANSWER_NOW}`);
  assert.equal(deliver(f), null);
  assert.deepEqual(JSON.parse(fs.readFileSync(`${f}.given`, "utf8")).map((m: { id: number }) => m.id), [3, 4]);
  // while the last hand-over is not yet booked, nothing new is handed over
  fs.writeFileSync(f, JSON.stringify([{ id: 5, text: "more" }]));
  assert.equal(deliver(f), null);
});

test("run as a hook it hands over a waiting message mid-wake, before any reminder", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nudge-"));
  const f = path.join(dir, "wake-end.json");
  fs.writeFileSync(f, JSON.stringify({ wakeId: 1, endsAt: Date.now() + 60 * MIN, why: null }));
  fs.writeFileSync(path.join(dir, "wake-inbox.json"), JSON.stringify([{ id: 1, text: "there is no speaker" }]));
  const r = spawnSync(process.execPath, [path.join(import.meta.dirname, "..", "src", "nudge.ts"), f], { input: "{}", encoding: "utf8" });
  assert.equal(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, `A message from the person who made you: there is no speaker\n\n${ANSWER_NOW}`);
});

test("a tool of a subagent gets neither: both are for the one who started it", () => {
  const f = file(), inbox = path.join(path.dirname(f), "wake-inbox.json");
  fs.writeFileSync(f, JSON.stringify({ wakeId: 1, endsAt: Date.now() + MIN, why: null }));
  fs.writeFileSync(inbox, JSON.stringify([{ id: 1, text: "hi" }]));
  const run = (input: string) => spawnSync(process.execPath, [path.join(import.meta.dirname, "..", "src", "nudge.ts"), f], { input, encoding: "utf8" }).stdout;
  assert.equal(run(JSON.stringify({ agent_id: "a1", agent_type: "Explore" })), "");
  assert.ok(fs.existsSync(inbox));
  assert.match(run("{}"), /hi.*About 1 minute/s);
});

test("one that was asked to rest is told so, and not that its energy is gone", () => {
  const text = nudge(file("asked"), END - 3 * MIN)!;
  assert.match(text, /because you were asked to rest now\. Finish what you are doing/);
  assert.doesNotMatch(text, /energy/);
});

test("a subagent is started beside the one who starts it; what a subagent starts is left as it is", () => {
  const run = (input: object) => spawnSync(process.execPath, [path.join(import.meta.dirname, "..", "src", "nudge.ts"), "--apart"], { input: JSON.stringify(input), encoding: "utf8" }).stdout;
  assert.deepEqual(JSON.parse(run({ tool_name: "Agent", tool_input: { prompt: "look" } })).hookSpecificOutput.updatedInput, { prompt: "look", run_in_background: true });
  assert.equal(run({ tool_name: "Agent", tool_input: { prompt: "look", run_in_background: true } }), "");
  assert.equal(run({ agent_id: "a1", tool_name: "Agent", tool_input: { prompt: "look" } }), "");
});

test("on a computer that is too hot one subagent works at a time, also when several are asked for at once", async () => {
  const { helperBegan, helperDone, tooHot, warmth } = await import("../src/nudge.ts");
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "hot-")), "helpers"), now = Date.now();
  const main = JSON.stringify({ session_id: "s1" }), helper = JSON.stringify({ session_id: "s1", agent_id: "a1" });
  assert.equal(tooHot(dir, main, now, 79), null);
  assert.equal(tooHot(dir, main, now, null), null, "nothing says how warm it is");
  assert.ok(!fs.existsSync(dir), "nothing is kept while it is cool");
  assert.equal(tooHot(dir, main, now, 88), null, "the first one starts");
  assert.match(tooHot(dir, main, now, 88)!, /^This computer is at 88 °C.*only one helper works at a time/);
  helperBegan(dir, helper);
  assert.ok(tooHot(dir, main, now + 60_000, 88), "while it works");
  assert.equal(tooHot(dir, main, now + 2 * 3_600_000, 88), null, "one that never said it is done does not hold back the others for ever");
  helperBegan(dir, helper);
  helperDone(dir, helper);
  assert.equal(tooHot(dir, main, now, 88), null, "and the next one after it");
  helperBegan(dir, helper);
  assert.equal(tooHot(dir, JSON.stringify({ session_id: "s2" }), now, 88), null, "those of an earlier wake don't count");

  const zone = path.join(dir, "sys", "thermal_zone0");
  fs.mkdirSync(zone, { recursive: true });
  assert.equal(warmth(path.dirname(zone)), null);
  fs.writeFileSync(path.join(zone, "type"), "cpu-thermal\n"); fs.writeFileSync(path.join(zone, "temp"), "88123\n");
  assert.equal(warmth(path.dirname(zone)), 88);
});

test("a subagent that can't start is refused with the reason", async () => {
  const { apart } = await import("../src/nudge.ts");
  assert.deepEqual(apart(JSON.stringify({ tool_input: { prompt: "look", run_in_background: true } }), "too hot"), { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "too hot" } });
});
