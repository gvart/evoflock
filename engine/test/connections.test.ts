import { hasFfmpeg } from "../src/hardware.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { fakeClock } from "../src/clock.ts";
import { loadConfig } from "../src/config.ts";
import { openBrainDb } from "../src/db.ts";
import { openJournal } from "../src/journal.ts";
import { Brain } from "../src/brain.ts";
import { selfTools } from "../src/selftools.ts";
import { askedLines, connectionLines, CONNECTIONS_KEY, connectionsFrom } from "../src/connections.ts";

const SOUND = Buffer.from([0xff, 0xfb, 0x00, 0x80, 0xfe]);

/** What answers for the connections, with one of them, and the tools of a creature that was given it. */
async function world(t: { after(fn: () => unknown): void }, has = true, answers: Record<string, unknown> = {}) {
  const seen: { method: string; url: string; auth?: string; body: any }[] = [];
  const server = http.createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c)).on("end", () => {
      const body = req.headers["content-type"] === "application/octet-stream" ? b.length : b ? JSON.parse(b) : null;
      seen.push({ method: req.method!, url: req.url!, auth: req.headers.authorization, body });
      const send = (s: number, v: unknown) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(v)); };
      const set = answers[`${req.method} ${req.url}`];
      if (set) return send(200, set);
      if (req.url === "/connections") return send(200, { connections: [{ id: "c1", name: "House", kind: "Home Assistant", may: "look" }, { id: 5 }] });
      if (req.url !== "/connections/c1") return send(404, { error: { message: "you have no such connection" } });
      if (req.method === "GET") return send(200, { id: "c1", name: "House", guide: "# What it is\nA house.", values: [{ name: "Address", value: "http://house" }] });
      if (body.path === "/sound") return send(200, { status: 200, headers: { "content-type": "audio/mpeg" }, body: SOUND.toString("base64") });
      send(200, { status: 200, headers: {}, body: Buffer.from(body.path === "/long" ? "x".repeat(50_000) : "naïve").toString("base64") });
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cn-"));
  const home = path.join(dir, "home");
  fs.mkdirSync(path.join(dir, "control"));
  fs.mkdirSync(home);
  const file = path.join(dir, "control", "connect.json");
  if (has) fs.writeFileSync(file, JSON.stringify({ url: `http://127.0.0.1:${(server.address() as any).port}`, token: "tok" }));
  const clock = fakeClock(1_000_000);
  const brain = new Brain(openBrainDb(dir, clock), clock, openJournal(dir, clock));
  const client = async () => {
    const [a, b] = InMemoryTransport.createLinkedPair();
    const c = new Client({ name: "t", version: "1" });
    await Promise.all([selfTools(brain, { ...loadConfig(dir, {}), homeDir: home }, clock, 1).connect(b), c.connect(a)]);
    t.after(() => c.close());
    return c;
  };
  return { dir, home, file, seen, brain, client };
}

test("the tools for connections are there only while it has one", async (t) => {
  const w = await world(t);
  const names = async () => (await (await w.client()).listTools()).tools.map((x) => x.name).filter((n) => n.startsWith("connection_"));
  assert.deepEqual(await names(), []);
  w.brain.setState(CONNECTIONS_KEY, "1");
  assert.deepEqual(await names(), ["connection_guide", "connection_tool", "connection_use", "connection_answers"]);
  fs.rmSync(w.file);
  assert.deepEqual(await names(), []);
});

test("connection_guide and connection_use: what is sent and what comes back", async (t) => {
  const w = await world(t);
  w.brain.setState(CONNECTIONS_KEY, "1");
  const c = await w.client();
  const call = async (name: string, args: object) => {
    const r = (await c.callTool({ name, arguments: args as any })) as any;
    return { bad: r.isError === true, text: r.content[0].text as string };
  };
  assert.match((await call("connection_guide", { connection: "c1" })).text, /"http:\/\/house"[^]*A house\./);
  assert.deepEqual(await call("connection_guide", { connection: "../c2" }), { bad: true, text: "you have no such connection" });
  assert.equal((await call("connection_use", { connection: "c1", method: "POST", path: "/a?b=c", headers: { accept: "x" }, body: "{}" })).text, "200 {}\n\nnaïve");
  assert.deepEqual(w.seen.at(-1), { method: "POST", url: "/connections/c1", auth: "Bearer tok", body: { method: "POST", path: "/a?b=c", headers: { accept: "x" }, body: "e30=" } });
  // what is no text is kept in a file
  assert.match((await call("connection_use", { connection: "c1", method: "GET", path: "/sound" })).text, /not text \(5 bytes\)/);
  assert.match((await call("connection_use", { connection: "c1", method: "GET", path: "/sound", save_as: "~/made/a.mp3" })).text, /Saved 5 bytes/);
  assert.deepEqual(fs.readFileSync(path.join(w.home, "made", "a.mp3")), SOUND);
  assert.equal(w.seen.at(-1)!.body.file, path.join("made", "a.mp3"));
  assert.match((await call("connection_use", { connection: "c1", method: "GET", path: "/long" })).text, /cut here/);
  await call("connection_use", { connection: "c1", method: "PUT", path: "/f", file: "made/a.mp3" });
  assert.equal(w.seen.at(-1)!.body.body, SOUND.toString("base64"));
  assert.equal((await call("connection_use", { connection: "c1", method: "PUT", path: "/f", file: "none" })).bad, true);
  assert.equal((await call("connection_use", { connection: "c1", method: "PUT", path: "/f", file: "made/a.mp3", body: "x" })).bad, true);
  // a form with files, the same bytes each time
  const form = { connection: "c1", method: "POST", path: "/v1/voices/add", headers: { "Content-Type": "text/plain", accept: "x" }, form: { name: 'Robin "R"' }, form_files: [{ field: "files", file: "made/a.mp3" }] };
  await call("connection_use", form);
  const sent = w.seen.at(-1)!.body;
  const read = await new Response(Buffer.from(sent.body, "base64"), { headers: { "content-type": sent.headers["content-type"] } }).formData(), got = read.get("files") as File;
  assert.deepEqual([read.get("name"), got.name, got.type, Buffer.from(await got.arrayBuffer())], ['Robin "R"', "a.mp3", "audio/mpeg", SOUND]);
  assert.deepEqual(Object.keys(sent.headers).sort(), ["accept", "content-type"]);
  await call("connection_use", form);
  assert.deepEqual(w.seen.at(-1)!.body, sent);
  assert.match((await call("connection_use", { ...form, body: "x" })).text, /not both/);
  assert.match((await call("connection_use", { ...form, form_files: [{ field: "files", file: "none" }] })).text, /no file none/);
});

test("a wake is told what it was given, names as data; nothing when there is nothing, and it never waits on it", async (t) => {
  const w = await world(t);
  const list = await connectionsFrom(w.dir)!.list();
  assert.deepEqual(list, [{ id: "c1", name: "House", kind: "Home Assistant", may: "look" }]);
  assert.match(connectionLines(list)!, /- c1: "House" \("Home Assistant"\), you may only look\n/);
  assert.match(connectionLines([{ ...list![0]!, name: 'a"\nb' }])!, /"a\\"\\nb"/);
  assert.equal(connectionLines([]), undefined);
  assert.equal(connectionLines(undefined), undefined);
  assert.match(connectionLines(null)!, /could not be looked up/);
  fs.writeFileSync(w.file, JSON.stringify({ url: "http://127.0.0.1:1", token: "x" }));
  assert.equal(await connectionsFrom(w.dir)!.list(), null);
  for (const text of ["{", "null", '{"url":1}']) { fs.writeFileSync(w.file, text); assert.equal(connectionsFrom(w.dir), null); }
});

test("where its person has to say yes: it is told so, then what came of it, once; and it can read the answer", async (t) => {
  const list = [{ id: "c1", name: "House", kind: "Home Assistant", may: "alone" as const, asks: true }];
  assert.match(connectionLines(list)!, /your person has to say yes to each change first/);
  const asked = (over: object) => ({ id: "cabc", name: "House", method: "POST", path: "/lamp", state: "done", answeredAt: 50, status: 200, say: null, ...over });
  assert.match(askedLines([asked({})], 40)!, /- cabc, POST "\/lamp" with "House": they said yes, and it answered 200/);
  assert.match(askedLines([asked({ state: "no", say: "too late" })], 40)!, /they said no: "too late"/);
  assert.match(askedLines([asked({ state: "gone", say: "nobody answered for 7 days" })], 40)!, /not made: nobody answered/);
  for (const none of [askedLines([asked({})], 50), askedLines([asked({ state: "waiting", answeredAt: null })], 0), askedLines([], 0), askedLines(null, 0)]) assert.equal(none, undefined);

  const w = await world(t, true, {
    "POST /connections/c1": { status: 202, headers: {}, waits: "cabc", body: Buffer.from("This waits for a yes.").toString("base64") },
    "GET /connections/asks": { asks: [asked({}), { id: 5 }] },
    "GET /connections/asks/cabc": { ...asked({}), answer: { status: 200, headers: {}, body: SOUND.toString("base64") } },
    "GET /connections/asks/cdef": asked({ id: "cdef", state: "no" }),
  });
  w.brain.setState(CONNECTIONS_KEY, "1");
  const c = await w.client();
  const call = async (name: string, args: object) => ((await c.callTool({ name, arguments: args as any })) as any).content[0].text as string;
  assert.equal(await call("connection_use", { connection: "c1", method: "POST", path: "/lamp", save_as: "x", why: "it is dark" }), "This waits for a yes.");
  assert.equal(w.seen.at(-1)!.body.why, "it is dark");
  assert.equal(fs.existsSync(path.join(w.home, "x")), false);
  assert.match(await call("connection_answers", {}), /^- cabc, .*answered 200$/);
  assert.match(await call("connection_answers", { id: "cabc", save_as: "a.mp3" }), /Saved 5 bytes/);
  assert.deepEqual(fs.readFileSync(path.join(w.home, "a.mp3")), SOUND);
  assert.deepEqual([w.seen.at(-1)!.url, w.seen.at(-1)!.body], ["/connections/asks/cabc/kept", { file: "a.mp3" }]);
  assert.match(await call("connection_answers", { id: "cdef" }), /they said no/);
});

test("connection_tool: a tool by its name, with files, and what comes back; the guide shows the tools", async (t) => {
  const reply = (type: string, body: string | Buffer, status = 200) => ({ status, headers: { "content-type": type }, body: Buffer.from(body).toString("base64") });
  const parts = (type = "image/png") => reply("application/vnd.evoflock.parts+json", JSON.stringify({ text: "Here.", parts: [{ type, data: SOUND.toString("base64") }] }));
  let next: unknown = reply("application/json", '{"tools":[{"name":"send_mail"}]}');
  const answers = { "GET /connections/c1": { id: "c1", name: "Post", guide: "A mailbox.", tools: true }, get "POST /connections/c1"() { return next; } };
  const w = await world(t, true, answers);
  w.brain.setState(CONNECTIONS_KEY, "1");
  const c = await w.client();
  const call = async (name: string, args: object) => ((await c.callTool({ name, arguments: args as any })) as any).content[0].text as string;
  assert.match(await call("connection_guide", { connection: "c1" }), /A mailbox\.[^]*for connection_tool\n\{"tools":\[\{"name":"send_mail"/);
  assert.equal(w.seen.at(-1)!.body.path, "/tools");
  assert.match(connectionLines([{ id: "c1", name: "Post", kind: "E-mail", may: "alone", tools: true }])!, /connection_tool/);

  fs.writeFileSync(path.join(w.home, "a.mp3"), SOUND);
  next = { ...reply("text/plain", "This waits."), status: 202, waits: "cabc" };
  assert.equal(await call("connection_tool", { connection: "c1", tool: "send_mail", inputs: { to: ["a@b.org"] }, files: ["a.mp3"], why: "asked" }), "This waits.");
  const { body } = w.seen.at(-1)!;
  assert.deepEqual([body.method, body.path, body.why, JSON.parse(Buffer.from(body.body, "base64").toString())], ["POST", "/tools/send_mail", "asked", { to: ["a@b.org"], $files: [{ name: "a.mp3", data: SOUND.toString("base64") }] }]);
  await call("connection_tool", { connection: "c1", tool: "../x" });
  assert.equal(w.seen.at(-1)!.body.path, "/tools/..%2Fx");

  // files get a name when none was given, and never the name of one that is there
  next = parts();
  for (const n of [1, 2]) assert.match(await call("connection_tool", { connection: "c1", tool: "draw" }), new RegExp(`Here\\.[^]*received/draw-${n}\\.png`));
  assert.deepEqual(fs.readFileSync(path.join(w.home, "received", "draw-2.png")), SOUND);
  assert.match(await call("connection_tool", { connection: "c1", tool: "draw", save_as: "made/b.png" }), /made\/b\.png/);
  assert.deepEqual(fs.readFileSync(path.join(w.home, "made", "b.png")), SOUND);
  next = reply("text/plain", "no luck", 500);
  assert.match(await call("connection_tool", { connection: "c1", tool: "draw" }), /^It did not work:\s+no luck/);
});

test("connection_tool: a file too large for a call is handed over before it, but only where the tool takes such files", async (t) => {
  const reply = (v: unknown) => ({ status: 200, headers: { "content-type": "application/json" }, body: Buffer.from(JSON.stringify(v)).toString("base64") });
  const answers: Record<string, unknown> = { "POST /connections/c1": reply({ name: "send_mail" }), "POST /connections/files?name=film.raw&size=4194304": { id: "f1" }, "POST /connections/files?name=a.png&size=5": { id: "f2" } };
  const w = await world(t, true, answers);
  w.brain.setState(CONNECTIONS_KEY, "1");
  const c = await w.client();
  const call = async () => ((await c.callTool({ name: "connection_tool", arguments: { connection: "c1", tool: "upload_video", files: ["film.raw", "a.png"] } })) as any).content[0].text as string;
  fs.writeFileSync(path.join(w.home, "film.raw"), Buffer.alloc(4 * 1024 * 1024, "x"));
  fs.writeFileSync(path.join(w.home, "a.png"), SOUND);
  assert.match(await call(), /up to 3 MB together/);
  assert.deepEqual(w.seen.map((x) => x.body.path), ["/tools/upload_video"], "nothing was sent");
  answers["POST /connections/c1"] = reply({ name: "upload_video", takes_large_files: true });
  await call();
  const [, , film, picture, made] = w.seen;
  assert.deepEqual([film!.auth, film!.body, picture!.url], ["Bearer tok", 4 * 1024 * 1024, "/connections/files?name=a.png&size=5"]);
  assert.deepEqual(JSON.parse(Buffer.from(made!.body.body, "base64").toString()), { $files: [{ name: "film.raw", held: "f1" }, { name: "a.png", held: "f2" }] });
  // a film goes nowhere before it was looked at, where that can be done
  fs.renameSync(path.join(w.home, "film.raw"), path.join(w.home, "film.mp4"));
  if (hasFfmpeg()) assert.match(((await c.callTool({ name: "connection_tool", arguments: { connection: "c1", tool: "upload_video", files: ["film.mp4"] } })) as any).content[0].text, /Nothing was sent\. Look at film\.mp4 with check_film first/);
});
