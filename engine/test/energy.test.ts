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
const ALL_DAY = { share: 1, endsAt: FAR };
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

test("unknown usage is limited by own wake time against the window's share of its length", () => {
  // an 8 hour window at share 0.5 allows 4 hours of wakes
  const win = { share: 0.5, startsAt: NOW - 2 * HOUR, endsAt: NOW + 6 * HOUR, maxWakeMs: null };
  const run = (ms: number): EnergyState => ({ ...state(null, 0, ms), window: win });
  assert.equal(energyLevel(run(0), c), 100);
  assert.equal(energyLevel(run(2 * HOUR), c), 50);
  assert.equal(energyLevel(run(4 * HOUR), c), 0);
  assert.deepEqual(mayWake(run(HOUR), c), { ok: true });
  assert.deepEqual(mayWake(run(4 * HOUR), c), { ok: false, why: "share", retryAt: win.endsAt });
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
    const scheduled = { ...s, ownFive: 0.3, window: { share: 1, endsAt: FAR } };
    assert.deepEqual(mayWake(scheduled, c, { force }), mayWake(s, c, { force }));
    assert.equal(energyLevel(scheduled, c), energyLevel(s, c));
  }
});

test("a share-0 window refuses until it ends, even with unknown usage", () => {
  const end = NOW + 2 * HOUR;
  const closed = { share: 0, endsAt: end };
  assert.deepEqual(mayWake({ ...state(null), window: closed }, c), { ok: false, why: "window", retryAt: end });
  assert.deepEqual(mayWake({ ...state(usage(0.1, 0.1)), window: closed }, c), { ok: false, why: "window", retryAt: end });
  assert.equal(energyLevel({ ...state(usage(0.1, 0.1)), window: closed }, c), energyLevel(state(usage(0.1, 0.1)), c));
});

test("own five-hour use at the share refuses until the earlier of window end and five-hour reset", () => {
  const later = { share: 0.2, endsAt: FIVE_END + HOUR };
  assert.deepEqual(mayWake({ ...state(usage(0.3, 0.1)), ownFive: 0.2, window: later }, c), { ok: false, why: "window", retryAt: FIVE_END });
  const sooner = { share: 0.2, endsAt: NOW + HOUR };
  assert.deepEqual(mayWake({ ...state(usage(0.3, 0.1)), ownFive: 0.2, window: sooner }, c), { ok: false, why: "window", retryAt: NOW + HOUR });
  assert.deepEqual(mayWake({ ...state(usage(0.3, 0.1)), ownFive: 0.19, window: sooner }, c), { ok: true });
  // unknown usage: own five-hour use is not known, only own wake time counts
  assert.deepEqual(mayWake({ ...state(null), ownFive: 0.2, window: { ...sooner, startsAt: NOW - HOUR } }, c), { ok: true });
});

test("wake now overrides a share-0 window but not an exhausted one", () => {
  const closed = { share: 0, endsAt: NOW + 2 * HOUR };
  assert.deepEqual(mayWake({ ...state(usage(0.1, 0.1)), window: closed }, c, { force: true }), { ok: true });
  assert.deepEqual(mayWake({ ...state(null), window: closed }, c, { force: true }), { ok: true });
  assert.deepEqual(mayWake({ ...state(usage(1, 0.1)), window: closed }, c, { force: true }), { ok: false, why: "exhausted", retryAt: FIVE_END });
});

test("energy falls with own five-hour use against the share", () => {
  const s = { ...state(usage(0.1, 0.01)), ownFive: 0.1, window: { share: 0.2, endsAt: FAR } };
  assert.equal(energyLevel(s, c), 50);
  assert.equal(energyLevel({ ...s, ownFive: 0.2 }, c), 0);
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

test("a window with no run time per wake refuses like a share of 0", () => {
  const end = NOW + 2 * HOUR;
  const none = { share: 1, endsAt: end, maxWakeMs: 0 };
  assert.deepEqual(mayWake({ ...state(usage(0.1, 0.1)), window: none }, c), { ok: false, why: "window", retryAt: end });
  assert.deepEqual(mayWake({ ...state(null), window: none }, c), { ok: false, why: "window", retryAt: end });
  assert.deepEqual(mayWake({ ...state(null), window: none }, c, { force: true }), { ok: true });
});

test("unknown usage on the all-day default: a day's allowance is 24 hours of wakes, not 48", () => {
  const all = { share: 0.5, startsAt: NOW - DAY, endsAt: NOW + DAY, maxWakeMs: null };
  assert.equal(energyLevel({ ...state(null, 0, 6 * HOUR), window: all }, c), 50);
});

test("known usage: own wake time still counts against the window's share of its length", () => {
  const win = { share: 0.5, startsAt: NOW - 2 * HOUR, endsAt: NOW + 6 * HOUR, maxWakeMs: null };
  const run = (ms: number): EnergyState => ({ ...state(usage(0.1, 0.1), 0, ms), window: win });
  assert.deepEqual(mayWake(run(HOUR), c), { ok: true });
  assert.equal(energyLevel(run(3 * HOUR), c), 25);
  assert.deepEqual(mayWake(run(4 * HOUR), c), { ok: false, why: "share", retryAt: win.endsAt });
  assert.equal(energyLevel(run(4 * HOUR), c), 0);
});
