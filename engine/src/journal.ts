import fs from "node:fs";
import path from "node:path";
import type { Clock } from "./clock.ts";

export type Journal = { write(type: string, wakeId: number | null, payload: unknown): void };

export function openJournal(dataDir: string, clock: Clock): Journal {
  const dir = path.join(dataDir, "journal");
  fs.mkdirSync(dir, { recursive: true });
  return {
    write(type, wakeId, payload) {
      const at = clock.now();
      const day = new Date(at).toISOString().slice(0, 10);
      const line = JSON.stringify({ at, wakeId, type, payload }) + "\n";
      fs.appendFileSync(path.join(dir, `${day}.jsonl`), line);
    },
  };
}
