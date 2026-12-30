import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Brain } from "../src/brain.ts";
import { fakeClock } from "../src/clock.ts";
import { loadConfig, type Config } from "../src/config.ts";
import { buildPrompt } from "../src/context.ts";
import { openBrainDb } from "../src/db.ts";
import { detectBody } from "../src/hardware.ts";
import { openJournal } from "../src/journal.ts";
import { MAX_RULES } from "../src/rules.ts";
import { selfTools } from "../src/selftools.ts";
import { whiteboardsFrom } from "../src/whiteboards.ts";

const START = Date.UTC(2026, 0, 1), HOUR = 3_600_000;
async function world(o: Partial<Config> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rules-")), clock = fakeClock(START);
  const brain = new Brain(openBrainDb(dir, clock), clock, openJournal(dir, clock));
  const w = brain.startWake("t", "m"), server = selfTools(brain, { ...loadConfig(dir, {}), ...o }, clock, w.id);
  const [a, b] = InMemoryTransport.createLinkedPair(), client = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const rule = async (x: object) => { const r: any = await client.callTool({ name: "standing_rules", arguments: x as any }); return { ok: !r.isError, text: r.content[0].text as string }; };
  const prompt = (wakeId: number, x: object = {}) => buildPrompt({ brain, body: detectBody(), energy: 80, reason: "clock", now: clock.now(), endsAt: clock.now() + HOUR, zone: "UTC", restMin: null, asleepMs: HOUR, interrupted: false, notice: null, wakeId,
    life: { faceOwn: false, faceFallbackAt: null, engine: { version: null, startedAt: START, cause: "other" }, rolledBackAt: null, accounts: [], accountsFile: "~/accounts.json", previousWakeAt: null }, ...x } as Parameters<typeof buildPrompt>[0]);
  return { brain, clock, w, rule, prompt };
}
const rested = (brain: Brain, id: number, note: string) => { brain.rest(id, { note, nextWakeAt: START, deepNext: false }); brain.endWake(id, { status: "rested", costUsd: 0, weekDelta: 0 }); };
const times = (s: string, what: string) => s.split(what).length - 1;

test("a rule is told whole in every wake from then on, until it is dropped; there are few of them", async () => {
  const { brain, w, rule, prompt } = await world();
  assert.doesNotMatch(prompt(w.id), /standing rules/);
  assert.match((await rule({ do: "list" })).text, /no standing rules/);
  assert.equal((await rule({ do: "add", text: "Every film ends\nwith the logo." })).ok, true);
  await rule({ do: "add", text: "Never post before a yes." });
  assert.match((await rule({ do: "add", text: "never post before a yes." })).text, /already/);
  assert.match((await rule({ do: "add", text: "x".repeat(201) })).text, /1 too many/);
  await rule({ do: "change", id: 1, text: "Every film ends with the logo, for 2 seconds." });
  rested(brain, w.id, "Tired.");
  const next = brain.startWake("t", "m");
  assert.match(prompt(next.id), /Your standing rules[^\n]*\n1\. Every film ends with the logo, for 2 seconds\.\n2\. Never post before a yes\.\n\nYour last note/);
  // whole, too, where everything else had to be shortened
  assert.match(prompt(next.id, { window: 8_000, boards: `Boards:\n${"b ".repeat(20_000)}` }), /shortened: your whiteboards \(whiteboard with list[\s\S]*2\. Never post before a yes\./);
  await rule({ do: "drop", id: 1 });
  assert.match((await rule({ do: "drop", id: 1 })).text, /no rule with that number\. They are 2/);
  assert.doesNotMatch(prompt(next.id), /logo, for/);
  for (let i = 1; i < MAX_RULES; i++) assert.equal((await rule({ do: "add", text: `Rule ${i}` })).ok, true);
  assert.match((await rule({ do: "add", text: "One more" })).text, /that is the most/);
});

test("one that is kept as it is reads its rules and changes none", async () => {
  const { rule } = await world({ lock: "self" });
  assert.equal((await rule({ do: "add", text: "x" })).ok, false);
  assert.equal((await rule({ do: "list" })).ok, true);
});

test("the last note stands there once, and of older notes only those that say something else", async () => {
  const { brain, clock, w, prompt } = await world();
  const note = (n: number) => `The lighthouse film: scene ${n} is rendered and waits for the voice of Vesper, then I cut it together with the music and send it.`;
  let id = w.id;
  for (const text of [note(1), note(2), note(3), "The lighthouse needs a second light on the roof, ask about the colour of the door.", note(4)]) { rested(brain, id, text); clock.advance(HOUR); id = brain.startWake("t", "m").id; }
  const p = prompt(id);
  assert.equal(times(p, "waits for the voice of Vesper"), 1, p);
  assert.match(p, /Your last note to yourself:\nThe lighthouse film: scene 4/);
  assert.match(p, /Things you remember:\n[\s\S]*second light on the roof/);
  // asked for by itself, it brings them all
  assert.equal(brain.recall("lighthouse voice Vesper", { limit: 10 }).length, 5);
});

test("the whiteboards it is on are told, but not its own while nothing is on it, and not when nobody answers", async (t) => {
  let say: string | null = "The whiteboards you are on:\n  1: \"Moss\" (your own: only you and your person see it), 0 things";
  const s = http.createServer((_q, r) => { r.writeHead(say === null ? 500 : 200, { "content-type": "application/json" }); r.end(JSON.stringify(say === null ? {} : { say })); });
  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  t.after(() => s.close());
  const b = whiteboardsFrom(`http://127.0.0.1:${(s.address() as any).port}`, "t")!;
  assert.equal(await b.mine(), undefined);
  say += "\n  4: \"Tickets\" with Alba, 9 things; you may change things. For: \"What the app lacks\"";
  const told = await b.mine();
  assert.match(told!, /4: "Tickets"/);
  const { w, prompt } = await world();
  assert.match(prompt(w.id, { boards: told }), /The whiteboards you are on:\n[\s\S]*For: "What the app lacks"/);
  say = null;
  assert.equal(await b.mine(), undefined);
});
