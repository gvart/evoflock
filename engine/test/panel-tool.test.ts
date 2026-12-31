import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { fakeClock } from "../src/clock.ts";
import { loadConfig } from "../src/config.ts";
import { openBrainDb } from "../src/db.ts";
import { openJournal } from "../src/journal.ts";
import { Brain } from "../src/brain.ts";
import type { ChatClient } from "../src/chat.ts";
import { chatTools, triesNow } from "../src/chat-tools.ts";

const PAGE = `<!doctype html><button id="b">Use these</button><script>b.onclick = () => parent.postMessage({ evoflock: "answer", text: "Shots 1 and 2" }, "*")</script>`;

async function world(tries: string | null) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pt-")), clock = fakeClock(Date.UTC(2026, 0, 1));
  const brain = new Brain(openBrainDb(dir, clock), clock, openJournal(dir, clock)), config = loadConfig(dir, {});
  fs.mkdirSync(config.homeDir, { recursive: true });
  if (tries !== null) brain.setState("tries", tries);
  const sent: string[] = [];
  const chat = { upload: async (_f: string, name: string) => { sent.push(name); return { id: String(sent.length).padStart(24, "a"), name, size: 1, type: "text/html" }; } } as unknown as ChatClient;
  const server = new McpServer({ name: "t", version: "0" }), wake = brain.startWake("t", "m");
  chatTools(server, brain, chat, config, wake.id);
  const [a, b] = InMemoryTransport.createLinkedPair(), client = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const put = (name: string, body: string) => fs.writeFileSync(path.join(config.homeDir, name), body);
  const ask = async (args: object) => { const r: any = await client.callTool({ name: "ask_with_controls", arguments: { question: "Which shots stay?", ...args } }); return { bad: r.isError === true, text: r.content[0].text as string }; };
  return { brain, client, put, ask, sent };
}

test("an agent is offered its own controls only where its person switched them on", async () => {
  for (const [tries, there] of [[null, false], ["[]", false], ["not json", false], ['["other"]', false], ['["panels"]', true]] as const) {
    const w = await world(tries);
    assert.equal((await w.client.listTools()).tools.some((t) => t.name === "ask_with_controls"), there, String(tries));
    assert.deepEqual((await w.client.listTools()).tools.map((t) => t.name).filter((n) => /live_view/.test(n)), there ? ["show_live_view", "feed_live_view"] : [], String(tries));
  }
  const w = await world('["panels", 3]');
  assert.deepEqual(triesNow(w.brain), ["panels"]);
});

test("a question with controls: the page is checked, sent first, and named by the question", async () => {
  const w = await world('["panels"]');
  w.put("pick.html", PAGE); w.put("one.png", "x"); w.put("mute.html", "<p>nothing comes back</p>");
  w.put("far.html", PAGE + '<script src="https://cdn.example.com/x.js"></script>'); w.put("pick.txt", PAGE);
  assert.match((await w.ask({ page: "pick.txt" })).text, /must be an \.html file/);
  assert.match((await w.ask({ page: "none.html" })).text, /there is no file/);
  assert.match((await w.ask({ page: "mute.html" })).text, /never hands an answer back/);
  assert.match((await w.ask({ page: "far.html" })).text, /nothing from the internet loads/);
  assert.equal((await w.ask({ page: "pick.html", tall: 900 })).bad, true, "no taller than the chat allows");
  assert.deepEqual(w.sent, [], "nothing was sent for a refused one");
  const r = await w.ask({ page: "pick.html", tall: 260, files: ["one.png"], about: "Trailer" });
  assert.equal(r.bad, false, r.text);
  assert.deepEqual(w.sent, ["pick.html", "one.png"]);
  const m = w.brain.db.prepare("SELECT text, files, ask, brief FROM messages WHERE direction = 'out' ORDER BY id DESC LIMIT 1").get() as any;
  assert.equal(m.ask, "[]", "a question that is answered in words where the page is not shown");
  assert.deepEqual(JSON.parse(m.brief), { about: "Trailer", panel: "a".repeat(23) + "1", tall: 260 });
  assert.equal(JSON.parse(m.files)[0].id, JSON.parse(m.brief).panel);
  assert.equal(w.brain.asked().length, 1, "it waits like any question");
});
