import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SCHEDULE, activeWindow, validSchedule } from "../src/schedule.ts";
import type { WindowSpec } from "../src/schedule.ts";

const HOUR = 3_600_000;
const ZONE = "Europe/Berlin";
const w = (start: string, end: string, share = 1): WindowSpec => ({ start, end, share });

test("the default schedule is valid and is share 1 all day", () => {
  assert.deepEqual(DEFAULT_SCHEDULE, [{ start: "00:00", end: "00:00", share: 1 }]);
  assert.equal(validSchedule(DEFAULT_SCHEDULE), null);
  for (let h = 0; h < 24; h++) {
    const now = Date.UTC(2026, 5, 1, h, 7);
    const a = activeWindow(DEFAULT_SCHEDULE, now, "UTC");
    assert.equal(a.share, 1);
    assert.ok(a.endsAt > now);
  }
});

test("gaps, overlaps, bad times and bad shares are refused with their reason", () => {
  const order = "windows must follow each other with no gap or overlap";
  assert.equal(validSchedule([w("00:00", "09:00"), w("10:00", "00:00")]), order);
  assert.equal(validSchedule([w("00:00", "10:00"), w("09:00", "00:00")]), order);
  assert.equal(validSchedule([w("00:00", "12:00"), w("12:00", "00:00"), w("00:00", "00:00")]), order);
  assert.equal(validSchedule([w("00:00", "09:00"), w("09:00", "20:00")]), "windows must cover all 24 hours");
  const times = "times must be HH:MM in steps of 15 minutes";
  assert.equal(validSchedule([w("9:07", "9:07")]), times);
  assert.equal(validSchedule([w("09:10", "09:10")]), times);
  assert.equal(validSchedule([w("24:00", "24:00")]), times);
  const share = "share must be 0 to 1 in steps of 5%";
  assert.equal(validSchedule([w("00:00", "00:00", 0.33)]), share);
  assert.equal(validSchedule([w("00:00", "00:00", 1.05)]), share);
  assert.equal(validSchedule([w("00:00", "00:00", -0.05)]), share);
  assert.equal(validSchedule([w("00:00", "12:00", 0.35), w("12:00", "00:00", 0)]), null);
  const list = "schedule must be a list of 1 to 8 windows";
  const nine = Array.from({ length: 9 }, (_, i) => w(`${String(i * 2).padStart(2, "0")}:00`, i === 8 ? "00:00" : `${String(i * 2 + 2).padStart(2, "0")}:00`));
  assert.equal(validSchedule(nine), list);
  assert.equal(validSchedule([]), list);
  assert.equal(validSchedule("x"), list);
  assert.equal(validSchedule([null]), times);
});

test("a window across midnight applies on both sides", () => {
  const s = [w("09:00", "22:00", 0.2), w("22:00", "09:00", 0.7)];
  assert.equal(validSchedule(s), null);
  // June: Berlin is UTC+2
  const nine = Date.UTC(2026, 5, 2, 7);
  assert.deepEqual(activeWindow(s, Date.UTC(2026, 5, 1, 21, 30), ZONE), { share: 0.7, endsAt: nine });
  assert.deepEqual(activeWindow(s, Date.UTC(2026, 5, 2, 1), ZONE), { share: 0.7, endsAt: nine });
  assert.deepEqual(activeWindow(s, Date.UTC(2026, 5, 2, 10), ZONE), { share: 0.2, endsAt: Date.UTC(2026, 5, 2, 20) });
});

test("a DST change shifts nothing by an hour", () => {
  const s = [w("09:00", "01:00", 1), w("01:00", "09:00", 0.5)];
  const now = Date.UTC(2026, 2, 29, 0); // 01:00 CET
  const a = activeWindow(s, now, ZONE);
  assert.equal(a.share, 0.5);
  assert.equal(a.endsAt, Date.UTC(2026, 2, 29, 7)); // 09:00 CEST
  assert.equal(a.endsAt - now, 7 * HOUR);
});

test("each config layer replaces the schedule whole, and only with a valid one", async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const { loadConfig } = await import("../src/config.ts");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "schedule-"));
  fs.mkdirSync(path.join(dir, "control"));
  assert.deepEqual(loadConfig(dir, {}).schedule, DEFAULT_SCHEDULE);
  const day = [w("09:00", "22:00", 0.2), w("22:00", "09:00", 0)];
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ schedule: day }));
  assert.deepEqual(loadConfig(dir, {}).schedule, day);
  fs.writeFileSync(path.join(dir, "control", "limits.json"), JSON.stringify({ schedule: [w("00:00", "09:00")] }));
  assert.deepEqual(loadConfig(dir, {}).schedule, day);
  fs.writeFileSync(path.join(dir, "control", "limits.json"), JSON.stringify({ schedule: [w("06:00", "06:00", 0.5)] }));
  assert.deepEqual(loadConfig(dir, {}).schedule, [w("06:00", "06:00", 0.5)]);
});

test("an end inside the hour skipped by DST is the first time at or past it", () => {
  const s = [w("02:30", "01:00", 1), w("01:00", "02:30", 0.5)];
  const now = Date.UTC(2026, 2, 29, 0); // 01:00 CET; 02:00 to 03:00 does not exist that night
  const a = activeWindow(s, now, ZONE);
  assert.equal(a.share, 0.5);
  assert.equal(a.endsAt, Date.UTC(2026, 2, 29, 1)); // 03:00 CEST
});

// Times a fixed busy loop, so a time bound scales with how loaded the machine is right now.
const spin = (): number => {
  const t = performance.now();
  let x = 0;
  for (let i = 0; i < 2e6; i++) x = (x * 31 + i) | 0;
  if (x === 42) console.log("");
  return performance.now() - t;
};

test("1000 calls stay within a bound scaled to the machine (the old cost was ~1.5 ms per call)", () => {
  const before = spin();
  const t0 = performance.now();
  for (let i = 0; i < 1000; i++) activeWindow(DEFAULT_SCHEDULE, Date.UTC(2026, 5, 1) + i * 1000, ZONE);
  const day = [w("09:00", "22:00", 0.2), w("22:00", "09:00", 0.7)];
  for (let i = 0; i < 1000; i++) activeWindow(day, Date.UTC(2026, 5, 1) + i * 1000, ZONE);
  const took = performance.now() - t0;
  const unit = Math.max(before, spin());
  assert.ok(took < 10 * unit, `${took} ms, ${unit} ms per unit`);
});
