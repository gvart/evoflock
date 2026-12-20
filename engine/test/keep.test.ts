import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import type { Wake } from "../src/brain.ts";
import { engineHead, keepGood } from "../src/keep.ts";

const git = (dir: string, ...a: string[]) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" }).trim();
const wake = (id: number, status: Wake["status"]): Wake =>
  ({ id, kind: "wake", reason: "alarm", startedAt: 0, endedAt: 1, status, model: "m", costUsd: 0, weekDelta: 0, note: "n", nextWakeAt: null, deepNext: false });

function repo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "keep-"));
  git(dir, "init", "-q");
  fs.writeFileSync(path.join(dir, "a.ts"), "1");
  git(dir, "add", "-A");
  git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "init");
  return dir;
}

test("an edit committed after a wake does not move last-good past the code that ran", () => {
  const dir = repo();
  const start = engineHead(dir);
  assert.ok(start);
  fs.writeFileSync(path.join(dir, "a.ts"), "2");
  const errors: unknown[] = [];
  keepGood(dir, start, wake(1, "rested"), (e) => errors.push(e));
  assert.deepEqual(errors, []);
  assert.notEqual(git(dir, "rev-parse", "HEAD"), start, "the edit is committed");
  assert.equal(git(dir, "status", "--porcelain"), "");
  assert.equal(git(dir, "rev-parse", "last-good^{commit}"), start);

  // a wake that did not rest keeps nothing
  fs.writeFileSync(path.join(dir, "a.ts"), "3");
  keepGood(dir, start, wake(2, "error"), () => assert.fail("no git for an unrested wake"));
  assert.notEqual(git(dir, "status", "--porcelain"), "");
});

test("engineHead is null when the folder is not its own repo root", () => {
  const dir = repo();
  fs.mkdirSync(path.join(dir, "sub"));
  assert.equal(engineHead(path.join(dir, "sub")), null);
  assert.equal(engineHead(fs.mkdtempSync(path.join(os.tmpdir(), "norepo-"))), null);
});
