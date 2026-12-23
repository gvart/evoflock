import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { LAST_WAKE_MS, dayOf, lastWakeAt, lifeLines, readLife } from "../src/lifespan.ts";

const DAY = 86_400_000;
const BORN = Date.UTC(2026, 11, 21, 15, 37); // 16:37 in Berlin

test("readLife reads a valid life record and nothing else", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "life-rec-"));
  assert.equal(readLife(dir), null);
  fs.writeFileSync(path.join(dir, "life.json"), "{bad");
  assert.equal(readLife(dir), null);
  fs.writeFileSync(path.join(dir, "life.json"), JSON.stringify({ lifeId: 1, bornAt: BORN, lifespanDays: null, diesAt: null, mode: "with" }));
  assert.deepEqual(readLife(dir), { lifeId: 1, bornAt: BORN, lifespanDays: null, diesAt: null, mode: "with", inheritedNote: null });
  fs.writeFileSync(path.join(dir, "life.json"), JSON.stringify({ lifeId: 2, bornAt: BORN, lifespanDays: 30, diesAt: BORN + 30 * DAY, mode: "alone", inheritedNote: "be kind" }));
  assert.equal(readLife(dir)!.inheritedNote, "be kind");
  fs.writeFileSync(path.join(dir, "life.json"), JSON.stringify({ lifeId: 2, bornAt: BORN, lifespanDays: 30, diesAt: null, mode: "alone" }));
  assert.equal(readLife(dir), null, "a lifespan needs an end");
});

test("day k counts whole days since birth, from 1", () => {
  assert.equal(dayOf(BORN, BORN), 1);
  assert.equal(dayOf(BORN, BORN + DAY - 1), 1);
  assert.equal(dayOf(BORN, BORN + DAY), 2);
  assert.equal(dayOf(BORN, BORN + 11.5 * DAY), 12);
});

test("the lifespan is told truthfully, with or without an end, and the mode is said", () => {
  const rec = { lifeId: 2, bornAt: BORN, lifespanDays: 30, diesAt: BORN + 30 * DAY, mode: "with" as const, inheritedNote: null };
  assert.equal(
    lifeLines(rec, BORN + 11.5 * DAY, "Europe/Berlin"),
    "You were born on 21 December 2026. You will live 30 days, until 16:37 on 20 January 2027; today is day 12 of 30. The person who made you may write to you.",
  );
  assert.equal(
    lifeLines({ ...rec, lifespanDays: 1, diesAt: BORN + DAY, mode: "alone" }, BORN, "Europe/Berlin"),
    "You were born on 21 December 2026. You will live 1 day, until 16:37 on 22 December 2026; today is day 1 of 1. You live on your own: nobody will write to you.",
  );
  assert.equal(
    lifeLines({ ...rec, lifespanDays: null, diesAt: null }, BORN + 3 * DAY, "Europe/Berlin"),
    "You were born on 21 December 2026. Your life has no set end. The person who made you may write to you.",
  );
});

test("the last wake comes at the end; with money 15 minutes before it, and a life with no set end has none", () => {
  const rec = { lifeId: 2, bornAt: BORN, lifespanDays: 1, diesAt: BORN + DAY, mode: "with" as const, inheritedNote: null };
  assert.equal(lastWakeAt(rec, false), BORN + DAY);
  assert.equal(lastWakeAt(rec, true), BORN + DAY - 15 * 60_000);
  assert.equal(LAST_WAKE_MS, 15 * 60_000);
  for (const r of [null, { ...rec, lifespanDays: null, diesAt: null }]) assert.equal(lastWakeAt(r, true), Infinity);
});
