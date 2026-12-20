import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.ts";
import { energyLevel, mayWake, parseUsage, weekDelta } from "../src/energy.ts";
import type { EnergyState, Usage } from "../src/energy.ts";

const DAY = 86_400_000;
const HOUR = 3_600_000;
const c = loadConfig("/nonexistent-aware-test", {});
const NOW = 1_797_000_000_000;
const WEEK_START = NOW - 2 * DAY; // two days into the week
const WEEK_END = WEEK_START + 7 * DAY;
const FIVE_END = NOW + 3 * HOUR;

const usage = (five: number, week: number, at = NOW): Usage => ({
  fiveHour: { used: five, resetsAt: FIVE_END },
  week: { used: week, resetsAt: WEEK_END },
  at,
});
const state = (u: Usage, ownWeek = 0, ownCostUsd = 0, now = NOW): EnergyState => ({ usage: u, ownWeek, ownCostUsd, now });

const info = (five: number, week: number) => ({
  status: "allowed",
  resetsAt: 1797811200,
  rateLimitType: "five_hour",
  unifiedWindows: {
    five_hour: { utilization: five, resetsAt: 1797811200, status: "allowed" },
    seven_day: { utilization: week, resetsAt: 1798210800, status: "allowed" },
  },
});

test("parses both scales to 0..1", () => {
  const a = parseUsage(info(42, 7), 100, NOW);
  assert.ok(a);
  assert.equal(a.fiveHour.used, 0.42);
  assert.equal(a.week.used, 0.07);
  assert.equal(a.fiveHour.resetsAt, 1797811200 * 1000);
  assert.equal(a.week.resetsAt, 1798210800 * 1000);
  assert.equal(a.at, NOW);
  const b = parseUsage(info(0.42, 0.07), 1, NOW);
  assert.ok(b);
  assert.equal(b.fiveHour.used, 0.42);
  assert.equal(b.week.used, 0.07);
});

test("a null scale or malformed event gives null", () => {
  assert.equal(parseUsage(info(0.4, 0.1), null, NOW), null);
  assert.equal(parseUsage(null, 1, NOW), null);
  assert.equal(parseUsage("x", 1, NOW), null);
  assert.equal(parseUsage({}, 1, NOW), null);
  assert.equal(parseUsage({ unifiedWindows: {} }, 1, NOW), null);
  const noWeek = info(0.4, 0.1) as { unifiedWindows: Record<string, unknown> };
  delete noWeek.unifiedWindows.seven_day;
  assert.equal(parseUsage(noWeek, 1, NOW), null);
  assert.equal(parseUsage(info(Number.NaN, 0.1), 1, NOW), null);
  assert.equal(parseUsage(info(0.4, Number.POSITIVE_INFINITY), 1, NOW), null);
  const badReset = info(0.4, 0.1);
  (badReset.unifiedWindows.five_hour as { resetsAt: unknown }).resetsAt = "soon";
  assert.equal(parseUsage(badReset, 1, NOW), null);
});

test("unknown usage is limited by own cost", () => {
  const s = state(null, 0, 20);
  assert.equal(energyLevel(s, c), 0);
  const d = mayWake(s, c);
  assert.equal(d.ok, false);
  assert.equal(energyLevel(state(null, 0, 0), c), 100);
  assert.equal(energyLevel(state(null, 0, 10), c), 50);
  assert.deepEqual(mayWake(state(null, 0, 0), c), { ok: true });
});

test("five-hour use of 0.71 refuses with the five-hour reset as retryAt", () => {
  const d = mayWake(state(usage(0.71, 0.1)), c);
  assert.deepEqual(d, { ok: false, why: "reserve", retryAt: FIVE_END });
  assert.deepEqual(mayWake(state(usage(0.69, 0.1)), c), { ok: true });
});

test("weekly use of 0.86 refuses even if its own share is unused", () => {
  const d = mayWake(state(usage(0.1, 0.86), 0), c);
  assert.deepEqual(d, { ok: false, why: "reserve", retryAt: WEEK_END });
});

test("at the start of the week it may spend one day's share, not more", () => {
  const now = WEEK_START;
  const u = usage(0, 0, now);
  const day = c.weeklyShare / 7;
  assert.deepEqual(mayWake(state(u, day * 0.99, 0, now), c), { ok: true });
  const d = mayWake(state(u, day * 1.5, 0, now), c);
  assert.equal(d.ok, false);
  if (!d.ok) {
    assert.equal(d.why, "pace");
    assert.ok(d.retryAt > now && d.retryAt <= WEEK_END);
  }
});

test("force passes the reserve but not an exhausted window", () => {
  assert.deepEqual(mayWake(state(usage(0.71, 0.9), 0.4), c, { force: true }), { ok: true });
  const d = mayWake(state(usage(1, 0.1)), c, { force: true });
  assert.deepEqual(d, { ok: false, why: "exhausted", retryAt: FIVE_END });
});

test("a passed reset clears the window", () => {
  const u: Usage = {
    fiveHour: { used: 0.95, resetsAt: NOW - 1 },
    week: { used: 0.1, resetsAt: WEEK_END },
    at: NOW,
  };
  assert.deepEqual(mayWake(state(u), c), { ok: true });
  assert.equal(energyLevel(state(u), c), Math.round(100 * (1 - 0.1 / c.weeklyReserve)));
});

test("weekDelta across a weekly reset is never negative", () => {
  const before = usage(0, 0.9, NOW - HOUR);
  const after: Usage = { fiveHour: before!.fiveHour, week: { used: 0.02, resetsAt: WEEK_END + 7 * DAY }, at: NOW };
  assert.equal(weekDelta([before, after], null), 0);
  assert.equal(weekDelta([after], before), 0);
  assert.equal(weekDelta([], before), 0);
  const after2: Usage = { ...after, week: { ...after.week, used: 0.05 }, at: NOW + HOUR };
  assert.ok(Math.abs(weekDelta([before, after, after2], null) - 0.03) < 1e-9);
  assert.equal(weekDelta([usage(0, 0.14), usage(0, 0.1)], null), 0);
});

test("weekDelta only trusts a fresh same-week baseline", () => {
  const min = 60_000;
  assert.equal(weekDelta([usage(0, 0.1)], null), 0);
  assert.equal(weekDelta([usage(0, 0.1, NOW)], usage(0, 0.05, NOW - 31 * min)), 0);
  assert.ok(Math.abs(weekDelta([usage(0, 0.1, NOW)], usage(0, 0.07, NOW - 10 * min)) - 0.03) < 1e-9);
  assert.ok(Math.abs(weekDelta([usage(0, 0.1), usage(0, 0.14)], usage(0, 0, NOW - 5 * min)) - 0.04) < 1e-9);
});
