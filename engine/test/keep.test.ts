import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import type { Wake } from "../src/brain.ts";
import { engineHead, keepGood, healthCheck } from "../src/keep.ts";
import { fakeClock } from "../src/clock.ts";

const git = (dir: string, ...a: string[]) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8" }).trim();
const wake = (id: number, status: Wake["status"]): Wake =>
  ({ id, kind: "wake", reason: "alarm", startedAt: 0, endedAt: 1, status, model: "m", pays: null, costUsd: 0, weekDelta: 0, note: "n", nextWakeAt: null, deepNext: false });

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

function health() {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "health-")), "healthy");
  const clock = fakeClock(1000);
  return { file, clock, h: healthCheck({ file, clock }) };
}

test("healthy is not written while every tick fails, however long it runs", () => {
  const { file, clock, h } = health();
  for (let i = 0; i < 200; i++) {
    clock.advance(1000);
    h.tick(false);
  }
  assert.equal(fs.existsSync(file), false);
});

test("healthy is written after 60 s and 30 good ticks in a row", () => {
  const { file, clock, h } = health();
  for (let i = 0; i < 59; i++) {
    clock.advance(1000);
    h.tick(true);
  }
  assert.equal(fs.existsSync(file), false, "not yet 60 s");
  clock.advance(1000);
  h.tick(false); // a failed tick resets the run
  for (let i = 0; i < 29; i++) {
    clock.advance(1000);
    h.tick(true);
  }
  assert.equal(fs.existsSync(file), false, "only 29 good in a row");
  clock.advance(1000);
  h.tick(true);
  assert.equal(fs.readFileSync(file, "utf8"), String(clock.now()));
});

test("a clean shutdown after a good tick writes healthy; with no good tick it does not", () => {
  const a = health();
  a.h.tick(true);
  a.h.shutdown();
  assert.equal(fs.existsSync(a.file), true);

  const b = health();
  b.h.tick(false);
  b.h.shutdown();
  assert.equal(fs.existsSync(b.file), false);
});

test("a clean shutdown right after a failed tick does not write healthy, even if an earlier tick was good", () => {
  const { file, h } = health();
  h.tick(true);
  h.tick(false);
  h.shutdown();
  assert.equal(fs.existsSync(file), false);
});
