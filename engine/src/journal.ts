import fs from "node:fs";
import path from "node:path";
import type { Clock } from "./clock.ts";

export type Journal = { write(type: string, wakeId: number | null, payload: unknown): void };

const esc = (s: string) => JSON.stringify(s).slice(1, -1);

// every form a secret can take in a serialized line: raw, JSON-escaped, and escaped twice
// (a tool output that itself held JSON), longest first
function scrub(line: string, secrets: string[]): string {
  if (secrets.length === 0) return line;
  const forms = [...new Set(secrets.flatMap((s) => [s, esc(s), esc(esc(s))]))].sort((a, b) => b.length - a.length);
  for (const f of forms) line = line.split(f).join("[secret]");
  return line;
}

export function openJournal(dataDir: string, clock: Clock, secrets: () => string[] = () => []): Journal {
  const dir = path.join(dataDir, "journal");
  fs.mkdirSync(dir, { recursive: true });
  return {
    write(type, wakeId, payload) {
      const at = clock.now();
      const day = new Date(at).toISOString().slice(0, 10);
      const line = scrub(JSON.stringify({ at, wakeId, type, payload }), secrets()) + "\n";
      fs.appendFileSync(path.join(dir, `${day}.jsonl`), line);
    },
  };
}
