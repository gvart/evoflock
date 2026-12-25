import fs from "node:fs";
import path from "node:path";
import type { Brain, NodeKind, Wake } from "./brain.ts";

// Kept as it is. "self": who it is never changes, and it still remembers new days. "all": its whole mind is put back, on
// call after every job, otherwise after every night. The mind it is kept as lies outside, and is put back from there: nothing
// here can change that one. Whoever locks it looks for this file: an engine without it knows nothing of locks.

export type Lock = "self" | "all";
export const LOCK_FILE = path.join("control", "lock.json"); // in the data folder: { how }

/** The memories that say who it is. The rest of that is its description, its nature, its voice and its name. */
export const SELF_KINDS: readonly NodeKind[] = ["belief", "preference", "skill"];
/** state: after which wake or sleep its mind was last put back */
export const MIND_BACK = "mindBack";

export function readLock(dataDir: string): Lock | null {
  try {
    const how: unknown = JSON.parse(fs.readFileSync(path.join(dataDir, LOCK_FILE), "utf8"))?.how;
    return how === "self" || how === "all" ? how : null;
  } catch {
    return null;
  }
}

/** Whether its home folder is put back with its whole mind. */
export function lockHome(dataDir: string): boolean {
  try {
    const v = JSON.parse(fs.readFileSync(path.join(dataDir, LOCK_FILE), "utf8"));
    return v?.how === "all" && v?.home === true;
  } catch {
    return false;
  }
}

/** What a tool answers that would change who it is. */
export const KEPT = "Who you are is kept as it is: your description, beliefs, likes, skills, nature, voice and name don't change. Nothing was changed.";

/** Whether its whole mind is to be put back before anything new begins. `goesOn`: that wake was cut off, and its job is not done. */
export const mindDue = (lock: Lock | null, onCall: boolean, last: Wake | null, goesOn: boolean): boolean =>
  lock === "all" && last !== null && (last.kind === "sleep" || (onCall && !goesOn));
export const mindIsBack = (brain: Brain, last: Wake): boolean => brain.state(MIND_BACK) === String(last.id);

export function lockLine(lock: Lock, onCall: boolean, home = false): string {
  if (lock === "self") return `${KEPT.replace(" Nothing was changed.", "")} You still remember your days, and what you do in them is up to you.`;
  return `You are kept as you are. ${onCall ? "Every job finds you with the same mind, and what you learn, feel or note in one is gone when you rest" : "Every morning finds you with the same mind, and what you learn, feel or note in a day is gone after the night"}. ${home ? "The files in your home folder are put back with it. What should last belongs in what you hand to your person" : "What should last belongs in what you tell your person, or in a file you tell them about"}.`;
}

const SAVES = "Only what you save with your memory tools carries over, so save what matters. ";
/** The same, for one whose whole mind is put back. */
export const withLock = (system: string, lock: Lock | null): string => (lock === "all" ? system.replace(SAVES, "") : system);
