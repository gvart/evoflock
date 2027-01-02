import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fakeClock } from "../src/clock.ts";
import { loadConfig } from "../src/config.ts";
import { openBrainDb } from "../src/db.ts";
import { openJournal } from "../src/journal.ts";
import { Brain } from "../src/brain.ts";
import { chatTools } from "../src/chat-tools.ts";

test("a file that is brought twice is there once, and another one of the same name goes beside it", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gf-")), clock = fakeClock(Date.UTC(2026, 0, 1)), config = { ...loadConfig(dir, {}), homeDir: path.join(dir, "home") };
  const brain = new Brain(openBrainDb(dir, clock), clock, openJournal(dir, clock)), tools: Record<string, (a: any) => Promise<any>> = {}, got = path.join(config.homeDir, "from-talk");
  let text = "first cut";
  const chat = { file: async () => ({ name: "film.mp4", type: "video/mp4", body: new Response(text).body }) };
  chatTools({ registerTool: (n: string, _: object, f: any) => { tools[n] = f; } } as any, brain, chat as any, config, 1);
  const bring = async () => (await tools.get_file!({ id: "a".repeat(24) })).content[0].text as string;
  assert.equal(await bring(), `It is at ${got}/film.mp4.`);
  assert.equal(await bring(), `It is at ${got}/film.mp4.`);
  text = "other cut"; // as long as the first
  assert.equal(await bring(), `It is at ${got}/film-2.mp4.`);
  assert.equal(await bring(), `It is at ${got}/film-2.mp4.`);
  // one that was changed here since stays as it is
  fs.writeFileSync(path.join(got, "film-2.mp4"), "mine now!");
  assert.equal(await bring(), `It is at ${got}/film-3.mp4.`);
  assert.deepEqual(fs.readdirSync(got).sort(), ["film-2.mp4", "film-3.mp4", "film.mp4"]);
});
