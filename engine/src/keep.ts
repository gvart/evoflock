import fs from "node:fs";
import { execFileSync } from "node:child_process";
import type { Wake } from "./brain.ts";

const git = (dir: string, ...args: string[]) =>
  execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

// HEAD of the engine, only when the engine is its own repo; null otherwise
export function engineHead(dir: string): string | null {
  try {
    if (fs.realpathSync(git(dir, "rev-parse", "--show-toplevel")) !== fs.realpathSync(dir)) return null;
    return git(dir, "rev-parse", "HEAD");
  } catch {
    return null;
  }
}

// After a rested wake: commit its own engine changes, and mark as last-good the code that
// is running now (HEAD at start), never a commit that has not run yet.
export function keepGood(dir: string, startHead: string | null, w: Wake, onError: (e: unknown) => void): void {
  if (w.status !== "rested" || !startHead) return;
  try {
    git(dir, "add", "-A");
    if (git(dir, "status", "--porcelain")) {
      git(dir, "-c", "user.name=creature", "-c", "user.email=creature@localhost", "commit", "-q", "--author", "creature <creature@localhost>", "-m", `wake ${w.id}: keep my changes`);
    }
    git(dir, "tag", "-f", "last-good", startHead);
  } catch (e) {
    onError(e);
  }
}
