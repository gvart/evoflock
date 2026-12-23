import fs from "node:fs";
import path from "node:path";
import type { Clock } from "../clock.ts";

// A face of its own lives in `dir`. If a page was asked for and nothing
// holds the /state stream for this long, the default face comes back, so a page that never gets that far cannot leave it
// faceless. A page that held the stream and lost it counts only once it, or a file of it, is asked for again.
export const FALLBACK_MS = 300_000;

export type FaceChoice = { kind: "custom"; file: string } | { kind: "default" };

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
};

export function contentType(file: string): string {
  return TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream";
}

// The folder can change under us at any moment: a failed read is just "nothing there".
export function readOrNull(file: string): Buffer | null {
  try {
    return fs.readFileSync(file);
  } catch {
    return null;
  }
}

function mtime(file: string): number | null {
  try {
    const s = fs.statSync(file);
    return s.isFile() ? s.mtimeMs : null;
  } catch {
    return null;
  }
}

export function faceChooser(o: { dir: string; clock: Clock; onFallback(at: number): void }) {
  const index = path.join(o.dir, "index.html");
  let lastMtime = mtime(index); // mtime of index.html last time we looked
  let since = o.clock.now(); // start of the current stretch with no /state client
  let count = 0;
  let fallen = false;
  // Something has asked for the page (or a file of it) since the last /state client left.
  // The countdown only runs once this is true: with nothing asked for, there may be no screen at all, which is no fault
  // of the page. A screen that still shows a page which let go of the stream looks the same from here.
  let asked = false;
  const ask = () => {
    if (asked || count > 0) return;
    asked = true;
    since = o.clock.now();
  };

  // A new or changed index.html gets a fresh chance.
  const refresh = (): boolean => {
    const m = mtime(index);
    if (m !== lastMtime) {
      lastMtime = m;
      fallen = false;
      asked = false;
      since = o.clock.now();
    }
    return m !== null && !fallen && inside(index) !== null;
  };

  // Resolves a file under dir, following links only if they stay under dir.
  const inside = (file: string): string | null => {
    try {
      const root = fs.realpathSync(o.dir);
      const real = fs.realpathSync(file);
      if (real !== root && !real.startsWith(root + path.sep)) return null;
      return fs.statSync(real).isFile() ? real : null;
    } catch {
      return null;
    }
  };

  return {
    // its own face is what / serves right now: index.html exists and has not fallen back
    servingOwn(): boolean {
      return refresh();
    },
    page(): FaceChoice {
      if (!refresh()) return { kind: "default" };
      ask();
      return { kind: "custom", file: index };
    },
    asset(urlPath: string): string | null {
      if (!refresh()) return null;
      let rel: string;
      try {
        rel = decodeURIComponent(urlPath.split("?")[0]);
      } catch {
        return null;
      }
      if (rel.includes("\0")) return null;
      const base = path.resolve(o.dir);
      const file = path.resolve(base, "." + path.posix.normalize("/" + rel));
      if (!file.startsWith(base + path.sep)) return null;
      if (rel.split(/[\\/]/).includes("..")) return null;
      const found = inside(file);
      if (found) ask();
      return found;
    },
    clients(n: number): void {
      if (count > 0 && n === 0) {
        since = o.clock.now();
        asked = false;
      }
      count = n;
    },
    check(): void {
      if (!refresh() || count > 0 || !asked) return;
      const now = o.clock.now();
      if (now - since >= FALLBACK_MS) {
        fallen = true;
        try {
          o.onFallback(now);
        } catch {
          // reporting is best effort; the default face is back either way
        }
      }
    },
  };
}
