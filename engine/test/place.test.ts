import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { modelEnv } from "../src/board.ts";
import { Brain } from "../src/brain.ts";
import { fakeClock } from "../src/clock.ts";
import { loadConfig } from "../src/config.ts";
import { openBrainDb } from "../src/db.ts";
import { openJournal } from "../src/journal.ts";
import { PLACE_KEY, placeFrom } from "../src/place.ts";
import { selfTools } from "../src/selftools.ts";

test("no place, and a host that cannot be asked, are two things", async (t) => {
  let status = 404;
  let body = "{}";
  const asked: string[] = [];
  const server = http.createServer((req, res) => {
    let b = "";
    req.on("data", (d) => (b += d));
    req.on("end", () => { asked.push(`${req.method} ${req.url} ${req.headers.authorization} ${b}`); res.writeHead(status); res.end(body); });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const p = placeFrom(`http://127.0.0.1:${(server.address() as any).port}`, "t")!;
  assert.equal(await p.mine(), null);
  status = 503;
  assert.equal(await p.mine(), undefined);
  status = 200;
  assert.equal(await p.mine(), undefined, "nothing can be read from that");
  body = JSON.stringify({ text: "You are in a village.", until: 5 });
  assert.deepEqual(await p.mine(), { text: "You are in a village.", until: 5 });
  body = JSON.stringify({ text: "There is work.", until: 5, kind: "work" });
  assert.deepEqual(await p.mine(), { text: "There is work.", until: 5, kind: "work" });
  await p.act({ do: "hide" });
  assert.equal(asked.at(-1), 'POST /place Bearer t {"do":"hide"}');
  status = 409;
  body = '{"error":"you have nothing to give"}';
  await assert.rejects(p.act({ do: "give" }), /you have nothing to give/);
  assert.equal(await placeFrom("http://127.0.0.1:1", "t")!.mine(), undefined);
  assert.equal(placeFrom(undefined, "t"), null);
});

test("its tools are there only while it lives in such a place, and its shell never holds the address", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "place-"));
  const clock = fakeClock(1_800_000_000_000);
  const brain = new Brain(openBrainDb(dir, clock), clock, openJournal(dir, clock));
  const id = brain.startWake("wake-now", "m").id;
  const tools = () => Object.keys((selfTools(brain, loadConfig(dir, {}), clock, id) as any)._registeredTools).filter((n) => /^(place|work)_/.test(n));
  process.env.PLACE_URL = "http://127.0.0.1:1";
  process.env.PLACE_TOKEN = "t";
  try {
    assert.deepEqual(tools(), []);
    brain.setState(PLACE_KEY, "1");
    assert.deepEqual(tools(), ["place_look", "place_give", "place_ask", "place_say", "place_hide"]);
    brain.setState(PLACE_KEY, "work");
    assert.deepEqual(tools(), ["work_look", "work_write", "work_say", "work_ready"]);
    assert.deepEqual(Object.keys(modelEnv(process.env)).filter((k) => k.startsWith("PLACE_")), []);
  } finally {
    delete process.env.PLACE_URL;
    delete process.env.PLACE_TOKEN;
  }
});
