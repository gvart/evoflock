import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export type Config = {
  dataDir: string;
  homeDir: string;
  facePort: number;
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
};

const MIN = 60_000;
const HOUR = 60 * MIN;

const isNum = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0;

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
  };
  // later layers override earlier ones; each field is validated on its own
  // fiveHourReserve / weeklyReserve are USE thresholds: no wake when total use exceeds them
  const layers = [readJson(path.join(dataDir, "config.json")), readJson(path.join(dataDir, "control", "limits.json"))];
  const c: Config = { ...defaults, models: { ...defaults.models } };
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
