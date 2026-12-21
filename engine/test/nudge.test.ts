import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { nudge } from "../src/nudge.ts";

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
