import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.ts";
import { energyLevel, fiveDelta, mayWake, parseUsage, weekDelta } from "../src/energy.ts";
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
const FAR = NOW + 365 * DAY;
const ALL_DAY = { endsAt: FAR };
const state = (u: Usage, ownWeek = 0, ownRunMs = 0, now = NOW): EnergyState => ({ usage: u, ownWeek, ownFive: 0, window: ALL_DAY, ownRunMs, now });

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

test("without a scale it is told from the readings: above 1 is a percent, up to 1 a part of the whole", () => {
  const a = parseUsage(info(0.4, 0.1), null, NOW);
  assert.deepEqual([a?.fiveHour.used, a?.week.used], [0.4, 0.1]);
  const b = parseUsage(info(14, 69), null, NOW);
  assert.deepEqual([b?.fiveHour.used, b?.week.used], [0.14, 0.69]);
  const c = parseUsage(info(0.5, 69), null, NOW);
  assert.deepEqual([c?.fiveHour.used, c?.week.used], [0.005, 0.69], "one window above 1 says both are percents");
});

test("a malformed event gives null", () => {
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

test("unknown usage: its own wake time in the last five hours stands in for use, against its five-hour quota of them", () => {
  // a quota of 0.5 allows 2.5 hours of wakes in five hours
  const q = { ...c, fiveHourShare: 0.5 };
  const run = (ms: number): EnergyState => state(null, 0, ms);
  assert.equal(energyLevel(run(0), q), 100);
  assert.equal(energyLevel(run(1.25 * HOUR), q), 50);
  assert.equal(energyLevel(run(2.5 * HOUR), q), 0);
  assert.deepEqual(mayWake(run(HOUR), q), { ok: true });
  assert.deepEqual(mayWake(run(2.5 * HOUR), q), { ok: false, why: "quota", retryAt: NOW + 15 * 60_000 });
  // a quota of 1 sets no cap of its own
  assert.deepEqual(mayWake(run(5 * HOUR), c), { ok: true });
  assert.equal(energyLevel(run(5 * HOUR), c), 100);
});

test("a budget in dollars no longer exists: the key is ignored and cost does not lower energy", async () => {
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "budget-"));
  fs.mkdirSync(path.join(dir, "control"));
  fs.writeFileSync(path.join(dir, "control", "limits.json"), JSON.stringify({ weeklyBudgetUsd: 0, weeklyShare: 0.3 }));
  const cc = loadConfig(dir, {});
  assert.equal("weeklyBudgetUsd" in cc, false);
  assert.equal(cc.weeklyShare, 0.3, "the other keys still load");
  assert.equal(energyLevel(state(null), cc), 100);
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

test("the default schedule changes no decision", () => {
  const day = c.weeklyShare / 7;
  const cases: [EnergyState, boolean][] = [
    [state(null, 0, 20), false],
    [state(null, 0, 0), false],
    [state(usage(0.71, 0.1)), false],
    [state(usage(0.69, 0.1)), false],
    [state(usage(0.1, 0.86), 0), false],
    [state(usage(0.1, 0.1, NOW - 2 * DAY), day * 0.99, 0, WEEK_START + 1), false],
    [state(usage(0.1, 0.1, NOW - 2 * DAY), day * 1.5, 0, WEEK_START + 1), false],
    [state(usage(0.71, 0.9), 0.4), true],
    [state(usage(1, 0.1)), true],
  ];
  for (const [s, force] of cases) {
    const scheduled = { ...s, ownFive: 0.3, window: { endsAt: FAR } };
    assert.deepEqual(mayWake(scheduled, c, { force }), mayWake(s, c, { force }));
    assert.equal(energyLevel(scheduled, c), energyLevel(s, c));
  }
});

test("a part that sleeps through refuses until it ends, even with unknown usage", () => {
  const end = NOW + 2 * HOUR;
  const closed = { endsAt: end, maxWakeMs: 0 };
  assert.deepEqual(mayWake({ ...state(null), window: closed }, c), { ok: false, why: "window", retryAt: end });
  assert.deepEqual(mayWake({ ...state(usage(0.1, 0.1)), window: closed }, c), { ok: false, why: "window", retryAt: end });
  assert.equal(energyLevel({ ...state(usage(0.1, 0.1)), window: closed }, c), energyLevel(state(usage(0.1, 0.1)), c));
});

test("its own five-hour use at its five-hour quota refuses until the five-hour allowance resets", () => {
  const q = { ...c, fiveHourShare: 0.2 };
  assert.deepEqual(mayWake({ ...state(usage(0.3, 0.1)), ownFive: 0.2 }, q), { ok: false, why: "quota", retryAt: FIVE_END });
  assert.deepEqual(mayWake({ ...state(usage(0.3, 0.1)), ownFive: 0.19 }, q), { ok: true });
  // others' use of the account does not count: 0.6 used in all, 0.05 of it its own
  assert.deepEqual(mayWake({ ...state(usage(0.6, 0.1)), ownFive: 0.05 }, q), { ok: true });
  // after the reset its own use counts from zero
  assert.deepEqual(mayWake({ ...state(usage(0.3, 0.1)), ownFive: 0.2, now: FIVE_END + 1 }, q), { ok: true });
  // unknown usage: own five-hour use is not known, only own wake time counts
  assert.deepEqual(mayWake({ ...state(null), ownFive: 0.2 }, q), { ok: true });
});

test("wake now overrides a sleeping part but not an exhausted allowance", () => {
  const closed = { endsAt: NOW + 2 * HOUR, maxWakeMs: 0 };
  assert.deepEqual(mayWake({ ...state(usage(0.1, 0.1)), window: closed }, c, { force: true }), { ok: true });
  assert.deepEqual(mayWake({ ...state(null), window: closed }, c, { force: true }), { ok: true });
  assert.deepEqual(mayWake({ ...state(usage(1, 0.1)), window: closed }, c, { force: true }), { ok: false, why: "exhausted", retryAt: FIVE_END });
});

test("energy falls with its own five-hour use against its five-hour quota", () => {
  const s = { ...state(usage(0.1, 0.01)), ownFive: 0.1 };
  assert.equal(energyLevel(s, { ...c, fiveHourShare: 0.2 }), 50);
  assert.equal(energyLevel({ ...s, ownFive: 0.2 }, { ...c, fiveHourShare: 0.2 }), 0);
});

test("fiveDelta follows weekDelta's trust rules on the five-hour window", () => {
  const min = 60_000;
  const five = (used: number, at = NOW, resetsAt = FIVE_END): Usage => ({ fiveHour: { used, resetsAt }, week: { used: 0.1, resetsAt: WEEK_END }, at });
  assert.equal(fiveDelta([five(0.1)], null), 0);
  assert.equal(fiveDelta([], five(0.1)), 0);
  assert.equal(fiveDelta([five(0.1)], five(0.05, NOW - 31 * min)), 0);
  assert.ok(Math.abs(fiveDelta([five(0.1)], five(0.07, NOW - 10 * min)) - 0.03) < 1e-9);
  assert.ok(Math.abs(fiveDelta([five(0.1), five(0.14)], null) - 0.04) < 1e-9);
  assert.equal(fiveDelta([five(0.14), five(0.1)], null), 0);
  // across a five-hour reset only readings in the current window count
  assert.equal(fiveDelta([five(0.5, NOW - HOUR), five(0.02, NOW, FIVE_END + 5 * HOUR)], null), 0);
  assert.equal(fiveDelta([five(0.02)], five(0.5, NOW - 5 * min, FIVE_END - 5 * HOUR)), 0);
});



test("known usage that stops moving: its own wake time in five hours still counts against its five-hour quota", () => {
  const q = { ...c, fiveHourShare: 0.5 };
  const run = (ms: number): EnergyState => state(usage(0.1, 0.1), 0, ms);
  assert.deepEqual(mayWake(run(HOUR), q), { ok: true });
  assert.equal(energyLevel(run(1.25 * HOUR), q), 50);
  assert.deepEqual(mayWake(run(2.5 * HOUR), q), { ok: false, why: "quota", retryAt: NOW + 15 * 60_000 });
  assert.equal(energyLevel(run(2.5 * HOUR), q), 0);
});

const HOUR_LIMIT = { usedMs: 0, allowedMs: HOUR, resetsAt: NOW + 5 * HOUR };
const timed = (usedMs: number, u: Usage = null, ownRunMs = 0): EnergyState => ({ ...state(u, 1, ownRunMs), ownFive: 1, day: { ...HOUR_LIMIT, usedMs } });

test("energy on a time limit is the share of today's minutes left", () => {
  assert.equal(energyLevel(timed(0), c), 100);
  assert.equal(energyLevel(timed(15 * 60_000), c), 75);
  assert.equal(energyLevel(timed(HOUR), c), 0);
  assert.equal(energyLevel(timed(2 * HOUR), c), 0);
  assert.equal(energyLevel(timed(0, usage(1, 1)), c), 100, "Claude's numbers play no part");
});

test("time limit: used-up minutes refuse with why 'quota' until the day ends, and nothing else does", () => {
  assert.deepEqual(mayWake(timed(HOUR), c), { ok: false, why: "quota", retryAt: NOW + 5 * HOUR });
  assert.deepEqual(mayWake(timed(HOUR - 1), c), { ok: true });
  assert.deepEqual(mayWake(timed(HOUR), c, { force: true }), { ok: true });
  // neither Claude's use, nor a five-hour quota
  assert.deepEqual(mayWake(timed(0, usage(1, 1), 5 * HOUR), { ...c, fiveHourShare: 0.1 }), { ok: true });
  // a part it sleeps through is the schedule's
  const closed = { ...timed(0), window: { endsAt: NOW + HOUR, maxWakeMs: 0 } };
  assert.deepEqual(mayWake(closed, c), { ok: false, why: "window", retryAt: NOW + HOUR });
  assert.deepEqual(mayWake(closed, c, { force: true }), { ok: true });
});

// --- money ---

const left = (o: object = {}) => ({ share: 0.5, opens: true, ending: false, more: null, say: null, spent: 0, ...o });
const withMoney = (money: ReturnType<typeof left> | null, over: object = {}): EnergyState => ({ ...state(usage(1, 1), 1), money, ...over });

test("money: energy is what is left of it, and Claude's numbers say nothing", () => {
  assert.equal(energyLevel(withMoney(left()), c), 50);
  assert.equal(energyLevel(withMoney(left({ share: 0.004 })), c), 0);
  assert.equal(energyLevel(withMoney(null), c), 0);
  assert.deepEqual(mayWake(withMoney(left()), c), { ok: true });
});

test("money: without it nothing starts, also when forced; it says when more comes, and a minute when that is not known or past", () => {
  for (const force of [false, true]) {
    const at = (m: ReturnType<typeof left> | null) => mayWake(withMoney(m), c, { force });
    assert.deepEqual(at(left({ opens: false, more: NOW + HOUR })), { ok: false, why: "money", retryAt: NOW + HOUR });
    for (const m of [null, left({ opens: false }), left({ opens: false, more: NOW }), left({ opens: false, more: NOW - HOUR })]) assert.deepEqual(at(m), { ok: false, why: "money", retryAt: NOW + 60_000 });
  }
});

test("money: a part of the day it sleeps through still holds, unless forced", () => {
  const asleep = withMoney(left(), { window: { endsAt: NOW + HOUR, maxWakeMs: 0 } });
  assert.deepEqual(mayWake(asleep, c), { ok: false, why: "window", retryAt: NOW + HOUR });
  assert.deepEqual(mayWake(asleep, c, { force: true }), { ok: true });
});
