import { test } from "node:test";
import assert from "node:assert/strict";
import { BUILTIN_PROFILES, DEFAULT_SCHEDULE, activeWindow, partsFrom, validParts, validSchedule } from "../src/schedule.ts";
import type { Part, WindowSpec } from "../src/schedule.ts";

const HOUR = 3_600_000;
const ZONE = "Europe/Berlin";
const w = (start: string, end: string, share = 1): WindowSpec => ({ start, end, share });
// a part: a session of maxWake minutes (null: the whole part, 0: asleep), a rest of maxRest minutes (null: no limit)
const p = (start: string, end: string, maxWake: number | null = 60, maxRest: number | null = 5): Part => ({ start, end, maxWakeMinutes: maxWake, maxRestMinutes: maxRest });

test("the default schedule is one part all day: sessions of 60 minutes, and no limit on rest", () => {
  assert.deepEqual(DEFAULT_SCHEDULE, [p("00:00", "00:00", 60, null)]);
  for (let h = 0; h < 24; h++) {
    const now = Date.UTC(2026, 5, 1, h, 7);
    const a = activeWindow(DEFAULT_SCHEDULE, now, "UTC");
    assert.equal(a.maxWakeMs, 60 * 60_000);
    assert.ok(a.endsAt > now);
  }
});

test("the built-in profiles", () => {
  assert.deepEqual(BUILTIN_PROFILES, {
    asleep: { maxWakeMinutes: 0, maxRestMinutes: 0 },
    dozing: { maxWakeMinutes: 20, maxRestMinutes: 180 },
    steady: { maxWakeMinutes: 60, maxRestMinutes: 45 },
    restless: { maxWakeMinutes: null, maxRestMinutes: 5 },
  });
});

test("parts name a profile, built in or their own; their own are checked", () => {
  const day = [{ start: "08:00", end: "22:00", profile: "p1" }, { start: "22:00", end: "08:00", profile: "asleep" }];
  assert.equal(validParts(day, { p1: { maxWakeMinutes: null, maxRestMinutes: null } }), null);
  assert.equal(validParts(day, {}), "every part must name a known profile");
  assert.equal(validParts(day, undefined), "every part must name a known profile");
  assert.equal(validParts([{ start: "00:00", end: "00:00", profile: "steady" }], undefined), null);
  assert.match(validParts(day, { p1: { maxWakeMinutes: 0, maxRestMinutes: 5 } })!, /session of 1 to 1440/, "only the built-in sleeps");
  assert.match(validParts(day, { p1: { maxWakeMinutes: 30, maxRestMinutes: 1441 } })!, /rest of 0 to 1440/);
  assert.match(validParts(day, { p1: { maxWakeMinutes: 30 } })!, /rest/, "no limit is null, not missing");
  assert.match(validParts(day, { asleep: { maxWakeMinutes: 30, maxRestMinutes: 5 }, p1: { maxWakeMinutes: 30, maxRestMinutes: 5 } })!, /not allowed/);
  assert.equal(validParts([{ start: "00:00", end: "09:00", profile: "steady" }], {}), "windows must cover all 24 hours");
});

test("a schedule of parts resolves to their profiles' numbers", () => {
  const l = { schedule: [{ start: "08:00", end: "22:00", profile: "p1" }, { start: "22:00", end: "08:00", profile: "asleep" }], profiles: { p1: { maxWakeMinutes: null, maxRestMinutes: null } } };
  assert.deepEqual(partsFrom(l, 60), { schedule: [p("08:00", "22:00", null, null), p("22:00", "08:00", 0, 0)], fiveHourShare: null });
  assert.equal(partsFrom({ ...l, profiles: {} }, 60), null);
});

test("an older schedule of windows migrates: share 0 sleeps, unset numbers keep their old meaning, a rest as long as the window is no limit", () => {
  const old = [
    { start: "00:00", end: "08:00", share: 0 },
    { start: "08:00", end: "12:00", share: 0.5, maxWakeMinutes: 90, maxRestMinutes: 240 },
    { start: "12:00", end: "20:00", share: 0.2 },
    { start: "20:00", end: "00:00", share: 1, maxWakeMinutes: 0, maxRestMinutes: 30 },
  ];
  assert.deepEqual(partsFrom({ schedule: old }, 45), {
    schedule: [p("00:00", "08:00", 0, 0), p("08:00", "12:00", 90, null), p("12:00", "20:00", 45, 5), p("20:00", "00:00", 0, 0)],
    fiveHourShare: 1,
  });
  assert.equal(partsFrom({ schedule: [w("00:00", "00:00", 0.35)] }, 60)!.fiveHourShare, 0.35);
  assert.equal(partsFrom({ schedule: [w("00:00", "00:00", 0)] }, 60)!.fiveHourShare, 1);
  assert.equal(partsFrom({ schedule: [w("00:00", "09:00")] }, 60), null);
  assert.equal(partsFrom({}, 60), null);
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
  const s = [p("09:00", "22:00", null), p("22:00", "09:00", 30)];
  // June: Berlin is UTC+2
  const nine = Date.UTC(2026, 5, 2, 7);
  const night = { startsAt: nine - 11 * HOUR, endsAt: nine, maxWakeMs: 30 * 60_000 };
  assert.deepEqual(activeWindow(s, Date.UTC(2026, 5, 1, 21, 30), ZONE), night);
  assert.deepEqual(activeWindow(s, Date.UTC(2026, 5, 2, 1), ZONE), night);
  assert.deepEqual(activeWindow(s, Date.UTC(2026, 5, 2, 10), ZONE), { startsAt: Date.UTC(2026, 5, 2, 7), endsAt: Date.UTC(2026, 5, 2, 20), maxWakeMs: null });
});

test("a DST change shifts nothing by an hour", () => {
  const s = [p("09:00", "01:00"), p("01:00", "09:00", 30)];
  const now = Date.UTC(2026, 2, 29, 0); // 01:00 CET
  const a = activeWindow(s, now, ZONE);
  assert.equal(a.maxWakeMs, 30 * 60_000);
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
  const resolved = [p("09:00", "22:00"), p("22:00", "09:00", 0, 0)];
  assert.deepEqual(loadConfig(dir, {}).schedule, resolved);
  assert.equal(loadConfig(dir, {}).fiveHourShare, 0.2);
  fs.writeFileSync(path.join(dir, "control", "limits.json"), JSON.stringify({ schedule: [w("00:00", "09:00")] }));
  assert.deepEqual(loadConfig(dir, {}).schedule, resolved);
  fs.writeFileSync(path.join(dir, "control", "limits.json"), JSON.stringify({ schedule: [{ start: "06:00", end: "06:00", profile: "restless" }], quota: { fiveHour: 0.4, week: 0.3 } }));
  assert.deepEqual(loadConfig(dir, {}).schedule, [p("06:00", "06:00", null, 5)]);
  assert.deepEqual([loadConfig(dir, {}).fiveHourShare, loadConfig(dir, {}).weeklyShare], [0.4, 0.3]);
});

test("an end inside the hour skipped by DST is the first time at or past it", () => {
  const s = [p("02:30", "01:00"), p("01:00", "02:30", 30)];
  const now = Date.UTC(2026, 2, 29, 0); // 01:00 CET; 02:00 to 03:00 does not exist that night
  const a = activeWindow(s, now, ZONE);
  assert.equal(a.maxWakeMs, 30 * 60_000);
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
  const day = [p("09:00", "22:00"), p("22:00", "09:00")];
  for (let i = 0; i < 1000; i++) activeWindow(day, Date.UTC(2026, 5, 1) + i * 1000, ZONE);
  const took = performance.now() - t0;
  const unit = Math.max(before, spin());
  assert.ok(took < 10 * unit, `${took} ms, ${unit} ms per unit`);
});

test("maxWakeMinutes is optional, whole minutes from 0 to the window's length", () => {
  const why = "run time per wake must be whole minutes from 0 to the window's length";
  assert.equal(validSchedule([w("09:00", "17:00"), w("17:00", "09:00")]), null, "a schedule from before still loads");
  assert.equal(validSchedule([{ ...w("09:00", "17:00"), maxWakeMinutes: 480 }, { ...w("17:00", "09:00"), maxWakeMinutes: 0 }]), null);
  assert.equal(validSchedule([{ ...w("09:00", "17:00"), maxWakeMinutes: 481 }, w("17:00", "09:00")]), why);
  assert.equal(validSchedule([{ ...w("09:00", "17:00"), maxWakeMinutes: 30.5 }, w("17:00", "09:00")]), why);
  assert.equal(validSchedule([{ ...w("09:00", "17:00"), maxWakeMinutes: -1 }, w("17:00", "09:00")]), why);
  assert.equal(validSchedule([{ ...w("00:00", "00:00"), maxWakeMinutes: 1440 }]), null);
});

test("activeWindow gives the part's session", () => {
  const s = [p("09:00", "17:00", 480), p("17:00", "09:00", null)];
  assert.equal(activeWindow(s, Date.UTC(2026, 5, 1, 10), "UTC").maxWakeMs, 480 * 60_000);
  assert.equal(activeWindow(s, Date.UTC(2026, 5, 1, 18), "UTC").maxWakeMs, null);
  assert.equal(activeWindow(DEFAULT_SCHEDULE, Date.UTC(2026, 5, 1, 18), "UTC").maxWakeMs, 60 * 60_000);
});

test("a config layer of old windows keeps maxWakeMinutes", async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const { loadConfig } = await import("../src/config.ts");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "schedule-"));
  fs.mkdirSync(path.join(dir, "control"));
  const s = [{ ...w("09:00", "17:00"), maxWakeMinutes: 480 }, w("17:00", "09:00", 0)];
  fs.writeFileSync(path.join(dir, "control", "limits.json"), JSON.stringify({ schedule: s }));
  assert.deepEqual(loadConfig(dir, {}).schedule, [p("09:00", "17:00", null), p("17:00", "09:00", 0, 0)]);
});

test("maxRestMinutes is optional, whole minutes from 0 to 1440", () => {
  const why = "rest between wakes must be whole minutes from 0 to 1440";
  assert.equal(validSchedule([{ ...w("00:00", "00:00"), maxRestMinutes: 0 }]), null);
  assert.equal(validSchedule([{ ...w("00:00", "00:00"), maxRestMinutes: 1440 }]), null);
  assert.equal(validSchedule([{ ...w("00:00", "00:00"), maxRestMinutes: 1441 }]), why);
  assert.equal(validSchedule([{ ...w("00:00", "00:00"), maxRestMinutes: 2.5 }]), why);
  assert.equal(validSchedule([{ ...w("00:00", "00:00"), maxRestMinutes: -1 }]), why);
});

test("restCap: the earliest of now plus this part's rest and the next part's start plus its rest; 1 for 0; no limit is no limit", async () => {
  const { restCap, restMinutes } = await import("../src/schedule.ts");
  const MIN = 60_000;
  const now = Date.UTC(2026, 5, 1, 9, 30);
  assert.equal(restCap([p("00:00", "00:00")], now, "UTC"), now + 5 * MIN);
  assert.equal(restCap([p("00:00", "00:00", 60, 30)], now, "UTC"), now + 30 * MIN);
  assert.equal(restCap([p("00:00", "00:00", 60, 0)], now, "UTC"), now + MIN);
  // 09:00-10:00 rests up to 2 h, but the part after it starts at 10:00 and rests at most 5 min
  assert.equal(restCap([p("09:00", "10:00", 60, 120), p("10:00", "09:00", 60, 5)], now, "UTC"), Date.UTC(2026, 5, 1, 10, 5));
  // and a long rest in the next part does not stretch this one's
  assert.equal(restCap([p("09:00", "10:00", 60, 10), p("10:00", "09:00", 60, 600)], now, "UTC"), now + 10 * MIN);
  // no limit here: only the next part's start plus its rest; no limit anywhere: none at all
  assert.equal(restCap([p("09:00", "10:00", 60, null), p("10:00", "09:00", 60, 5)], now, "UTC"), Date.UTC(2026, 5, 1, 10, 5));
  assert.equal(restCap([p("00:00", "00:00", 60, null)], now, "UTC"), Infinity);
  assert.equal(restMinutes([p("00:00", "00:00", 60, null)], now, "UTC"), null);
  assert.equal(restMinutes([p("00:00", "00:00", 60, 45)], now, "UTC"), 45);
});
