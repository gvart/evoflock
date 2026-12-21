import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_SCHEDULE, validSchedule } from "./schedule.ts";
import type { WindowSpec } from "./schedule.ts";

export type Config = {
  dataDir: string;
  homeDir: string;
  facePort: number;
  faceDir: string;
  accountsFile: string;
  wakeLimitMs: number;
  defaultIntervalMs: number;
  minIntervalMs: number;
  maxIntervalMs: number;
  weeklyShare: number;
  fiveHourReserve: number;
  weeklyReserve: number;
  utilizationScale: 1 | 100 | null;
  weeklyBudgetUsd: number;
  models: { routine: string; deep: string };
  nodeHalfLifeMs: number;
  linkHalfLifeMs: number;
  archiveStrength: number;
  archiveWeight: number;
  restoreMatch: number;
  sleepAfterMs: number;
  sleepLowEnergyAfterMs: number;
  sleepLatestMs: number;
  sleepMs: number;
  sleepLowEnergyMs: number;
  lowEnergy: number;
  nightStartHour: number;
  nightEndHour: number;
  timeZone: string | null;
  schedule: WindowSpec[];
};

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const isNum = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0;

function validZone(z: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: z });
    return true;
  } catch {
    return false;
  }
}

function readJson(file: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function loadConfig(dataDir: string, _env: NodeJS.ProcessEnv): Config {
  const defaults: Config = {
    dataDir,
    homeDir: path.join(os.homedir(), "home"), // never inside dataDir
    facePort: 7070,
    faceDir: path.join(os.homedir(), "face"),
    accountsFile: path.join(os.homedir(), "accounts.json"),
    wakeLimitMs: 15 * MIN,
    defaultIntervalMs: 90 * MIN,
    minIntervalMs: 5 * MIN,
    maxIntervalMs: 24 * HOUR,
    weeklyShare: 0.5,
    fiveHourReserve: 0.7,
    weeklyReserve: 0.85,
    utilizationScale: null,
    weeklyBudgetUsd: 20,
    models: { routine: "sonnet", deep: "opus" },
    nodeHalfLifeMs: 10 * DAY,
    linkHalfLifeMs: 10 * DAY,
    archiveStrength: 0.1,
    archiveWeight: 0.05,
    restoreMatch: 0.75,
    sleepAfterMs: 20 * HOUR,
    sleepLowEnergyAfterMs: 14 * HOUR,
    sleepLatestMs: 28 * HOUR,
    sleepMs: 6 * HOUR,
    sleepLowEnergyMs: 9 * HOUR,
    lowEnergy: 20,
    nightStartHour: 22,
    nightEndHour: 6,
    timeZone: null,
    schedule: DEFAULT_SCHEDULE,
  };
  // later layers override earlier ones; each field is validated on its own
  // fiveHourReserve / weeklyReserve are USE thresholds: no wake when total use exceeds them
  const layers = [readJson(path.join(dataDir, "config.json")), readJson(path.join(dataDir, "control", "limits.json"))];
  const c: Config = { ...defaults, models: { ...defaults.models } };
  const base = layers[0];
  if (isStr(base.faceDir)) c.faceDir = base.faceDir;
  if (isStr(base.accountsFile)) c.accountsFile = base.accountsFile;
  for (const l of layers) {
    if (isStr(l.homeDir)) c.homeDir = l.homeDir;
    if (isNum(l.facePort, 1, 65535) && Number.isInteger(l.facePort)) c.facePort = l.facePort;
    for (const k of ["wakeLimitMs", "defaultIntervalMs", "minIntervalMs", "maxIntervalMs"] as const) {
      if (isNum(l[k], 1, Number.MAX_SAFE_INTEGER)) c[k] = l[k];
    }
    for (const k of ["weeklyShare", "fiveHourReserve", "weeklyReserve"] as const) {
      if (isNum(l[k], 0, 1)) c[k] = l[k];
    }
    if (l.utilizationScale === 1 || l.utilizationScale === 100 || l.utilizationScale === null) {
      if ("utilizationScale" in l) c.utilizationScale = l.utilizationScale;
    }
    for (const k of ["nodeHalfLifeMs", "linkHalfLifeMs", "sleepAfterMs", "sleepLowEnergyAfterMs", "sleepLatestMs", "sleepMs", "sleepLowEnergyMs"] as const) {
      if (isNum(l[k], 1, Number.MAX_SAFE_INTEGER)) c[k] = l[k];
    }
    for (const k of ["archiveStrength", "archiveWeight", "restoreMatch"] as const) {
      if (isNum(l[k], 0, 1)) c[k] = l[k];
    }
    if (isNum(l.lowEnergy, 0, 100)) c.lowEnergy = l.lowEnergy;
    for (const k of ["nightStartHour", "nightEndHour"] as const) {
      if (isNum(l[k], 0, 23) && Number.isInteger(l[k])) c[k] = l[k];
    }
    if (isStr(l.timeZone) && validZone(l.timeZone)) c.timeZone = l.timeZone;
    // a schedule is taken whole or not at all
    if (validSchedule(l.schedule) === null) c.schedule = (l.schedule as WindowSpec[]).map((w) => ({ start: w.start, end: w.end, share: w.share }));
    if (isNum(l.weeklyBudgetUsd, 0, Number.MAX_SAFE_INTEGER)) c.weeklyBudgetUsd = l.weeklyBudgetUsd;
    const m = l.models;
    if (m && typeof m === "object" && !Array.isArray(m)) {
      const mm = m as Record<string, unknown>;
      if (isStr(mm.routine)) c.models.routine = mm.routine;
      if (isStr(mm.deep)) c.models.deep = mm.deep;
    }
  }
  return c;
}
