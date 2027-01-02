// A text is spoken by the free voice of the home. The voice itself is tried where it is fetched, in the test of the shared packages with PACKS.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { wordsOf } from "../src/edit-file.ts";
import { speak, speakTool } from "../src/speak.ts";

const words = [{ text: "Hello", start: 0.2, end: 0.5 }, { text: "there.", start: 0.6, end: 1 }];
async function tool(t: { after(f: () => void): void }, reply: (home: string) => object) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "speak-")), asked: any[] = [], spoken: any[] = [];
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const [a, b] = InMemoryTransport.createLinkedPair(), server = new McpServer({ name: "t", version: "1" }), client = new Client({ name: "t", version: "1" });
  speakTool(server, home, async (x) => { asked.push(x); return reply(home) as any; }, "Your person was asked.", async (set, x) => { spoken.push([set, x]); fs.writeFileSync(x.out, "RIFF"); return { seconds: 1.2, exact: true, words }; });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { home, asked, spoken, use: async (args: object) => { const r = await client.callTool({ name: "speak", arguments: { text: "Hello there.", to: "say/a.wav", language: "en", why: "For the film.", ...args } }) as any; return { bad: r.isError === true, text: r.content[0].text as string }; } };
}
const ready = (voice: object) => (home: string) => ({ state: "ready", sets: [{ kind: "voice", path: home, packages: ["Joe"], more: 7, voice }] });

test("the voice is asked for by the language, or by its name, and what can't be is said before that", async (t) => {
  const x = await tool(t, () => ({ state: "asked" }));
  assert.match((await x.use({})).text, /Your person was asked\. It is about which voice speaks/);
  await x.use({ voice: "cori" });
  assert.deepEqual(x.asked, [{ voice: "en", why: "For the film." }, { voice: "cori", why: "For the film." }]);
  assert.match((await x.use({ to: "../a.wav" })).text, /in your home/); assert.match((await x.use({ to: "a.ogg" })).text, /\.wav or \.mp3/); assert.match((await x.use({ text: "… !" })).text, /no word/);
  assert.equal(x.asked.length, 2);
  assert.match((await (await tool(t, () => ({ state: "fetching" }))).use({})).text, /being downloaded/);
  assert.match((await (await tool(t, () => ({ state: "ready", sets: [{ kind: "voice", path: "/nowhere", packages: [], more: 0 }] }))).use({})).text, /after your next start/);
});

test("it writes the sound and the times as timeline_file takes them, and says what the person has to name", async (t) => {
  const x = await tool(t, ready({ id: "kerstin", name: "Kerstin", language: "German", credit: "Voice: Kerstin" })), r = await x.use({ language: "de", pace: 1.1 });
  assert.equal(r.bad, false, r.text);
  assert.match(r.text, /^say\/a\.wav: 1\.2 seconds, spoken by Kerstin\.\nsay\/a\.words\.json: when each of its 2 words/); assert.match(r.text, /“Voice: Kerstin”/); assert.doesNotMatch(r.text, /sounds wrong/);
  assert.deepEqual(wordsOf(JSON.parse(fs.readFileSync(path.join(x.home, "say/a.words.json"), "utf8"))).map((w) => w.text), ["Hello", "there."]);
  assert.deepEqual(x.spoken, [[x.home, { text: "Hello there.", out: path.join(x.home, "say/a.wav"), pace: 1.1 }]]);
  const y = await tool(t, ready({ id: "thorsten", name: "Thorsten", language: "German", speaker: 4 })), e = await y.use({ voice: "thorsten" });
  assert.match(e.text, /Thorsten speaks German, so a text in another language sounds wrong/); assert.equal(y.spoken[0][1].speaker, 4);
  const say_as = [{ word: "GrapesJS", as: "grapes jay ess" }];
  await y.use({ say_as }); assert.deepEqual(y.spoken[1][1].say_as, say_as);
  assert.ok((await y.use({ say_as: [{ word: "two words", as: "x" }] })).bad, "one word at a time");
});

test("a voice that can't speak says why in one line", async () => {
  await assert.rejects(speak("/nowhere", { text: "Hello.", out: "/nowhere/a.wav" }), /the voice could not speak this: .{5,300}$/);
});
