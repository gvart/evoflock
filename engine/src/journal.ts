import fs from "node:fs";
import path from "node:path";
import type { Clock } from "./clock.ts";

export type Journal = { write(type: string, wakeId: number | null, payload: unknown): void };

const esc = (s: string) => JSON.stringify(s).slice(1, -1);

// every form a secret can take in a serialized line: raw, JSON-escaped, escaped twice
// (a tool output that itself held JSON) and base64, longest first; kept per secrets array
const formsOf = new WeakMap<string[], string[]>();
function forms(secrets: string[]): string[] {
  let f = formsOf.get(secrets);
  if (!f) {
    f = [...new Set(secrets.flatMap((s) => [s, esc(s), esc(esc(s)), Buffer.from(s).toString("base64")]))].sort((a, b) => b.length - a.length);
    formsOf.set(secrets, f);
  }
  return f;
}

export function scrub(text: string, secrets: string[]): string {
  for (const f of forms(secrets)) text = text.split(f).join("[secret]");
  return text;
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
