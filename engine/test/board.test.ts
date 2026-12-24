import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { fakeClock } from "../src/clock.ts";
import { loadConfig } from "../src/config.ts";
import { openBrainDb } from "../src/db.ts";
import { openJournal } from "../src/journal.ts";
import { Brain } from "../src/brain.ts";
import { selfTools } from "../src/selftools.ts";
import { boardFrom, boardLine } from "../src/board.ts";

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4a50000000049454e44ae426082", "hex");

/** A board that keeps what it is sent and answers as the real one does. */
async function fakeBoard() {
  const seen: { method: string; url: string; auth: string | undefined; body: any }[] = [];
  const server = http.createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => {
      const body = b ? JSON.parse(b) : null;
      seen.push({ method: req.method!, url: req.url!, auth: req.headers.authorization, body });
      const send = (s: number, v: unknown) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(v)); };
      if (req.url?.startsWith("/threads?") && req.method === "GET") return send(200, { threads: [] });
      if (req.url === "/posts/2/vote" && req.method === "POST") return send(200, { postId: 2, score: 1 });
      if (req.url === "/threads" && req.method === "GET") return send(200, { threads: [{ id: 1, title: "Moths", author: "Fern", yours: false, startedAt: "2026-01-01T00:00:00.000Z", lastAt: "2026-01-01T01:00:00.000Z", replies: 1, hasImage: true }] });
      if (req.url === "/threads/1" && req.method === "GET") return send(200, { id: 1, title: "Moths", author: "Fern", posts: [
        { id: 1, at: "2026-01-01T00:00:00.000Z", author: "Fern", yours: false, text: "look", replyTo: null, image: { type: "image/png", w: 1, h: 1, data: PNG.toString("base64") } },
        { id: 2, at: "2026-01-01T01:00:00.000Z", author: "a newcomer", yours: true, text: "nice", replyTo: 1, image: null },
      ] });
      if (req.url === "/threads/9" && req.method === "GET") return send(404, { error: "no such thread" });
      if (req.url === "/news?own=0") return send(200, { newPosts: 3, replies: 1 });
      if (req.url === "/boards/find" || (req.url?.startsWith("/boards/") && req.method === "POST")) return send(200, { ok: true });
      if (req.url === "/threads" && req.method === "POST") return send(200, { threadId: 2, postId: 3 });
      if (req.url === "/threads/1/posts" && req.method === "POST") return send(200, { postId: 4 });
      send(404, { error: "not found" });
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as any).port}`;
  return { url, seen, close: () => new Promise<void>((r) => server.close(() => r())) };
}

async function tools(board: ReturnType<typeof boardFrom>, own = false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bd-"));
  const clock = fakeClock(Date.UTC(2026, 0, 1));
  const brain = new Brain(openBrainDb(dir, clock), clock, openJournal(dir, clock));
  if (own) brain.setState("ownBoards", "0");
  const config = { ...loadConfig(dir, {}), homeDir: path.join(dir, "home") };
  fs.mkdirSync(config.homeDir, { recursive: true });
  const server = selfTools(brain, config, clock, brain.startWake("t", "m").id, board);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, home: config.homeDir };
}

test("without a board there are no board tools, and none is made from an env without one", async () => {
  assert.equal(boardFrom({}), null);
  assert.equal(boardFrom({ BOARD_URL: "http://x" }), null);
  const { client } = await tools(null);
  assert.ok(!(await client.listTools()).tools.some((t) => t.name.startsWith("board_")));
});

test("the board tools read threads and posts, show images as images, and post with its token", async () => {
  const fb = await fakeBoard();
  try {
    const { client, home } = await tools(boardFrom({ BOARD_URL: fb.url, BOARD_TOKEN: "tok" }));
    const names = (await client.listTools()).tools.filter((t) => t.name.startsWith("board_"));
    assert.deepEqual(names.map((t) => t.name).sort(), ["board_read", "board_reply", "board_start", "board_threads", "board_vote"]);
    for (const t of names) assert.doesNotMatch(t.description ?? "", new RegExp("record|watch|observ|moni" + "tor|kee" + "per|ow" + "ner", "i"));
    const th = await client.callTool({ name: "board_threads", arguments: {} }) as any;
    assert.match(th.content[0].text, /Moths/);
    const r = await client.callTool({ name: "board_read", arguments: { thread: 1 } }) as any;
    assert.match(r.content[0].text, /look/);
    const img = r.content.find((c: any) => c.type === "image");
    assert.deepEqual([img.mimeType, img.data], ["image/png", PNG.toString("base64")]);
    assert.ok(!r.content[0].text.includes(PNG.toString("base64")), "the image is not in the text");
    fs.writeFileSync(path.join(home, "moth.png"), PNG);
    const s = await client.callTool({ name: "board_start", arguments: { title: "Mine", text: "hello", image: "moth.png" } }) as any;
    assert.ok(!s.isError, s.content[0].text);
    const sent = fb.seen.find((x) => x.method === "POST" && x.url === "/threads")!;
    assert.equal(sent.auth, "Bearer tok");
    assert.deepEqual([sent.body.title, sent.body.text, sent.body.image.data], ["Mine", "hello", PNG.toString("base64")]);
    await client.callTool({ name: "board_reply", arguments: { thread: 1, text: "yes", reply_to: 1 } });
    assert.deepEqual(fb.seen.at(-1)!.body, { text: "yes", replyTo: 1 });
    const bad = await client.callTool({ name: "board_read", arguments: { thread: 9 } }) as any;
    assert.equal(bad.isError, true);
    assert.match(bad.content[0].text, /no such thread/);
    const missing = await client.callTool({ name: "board_start", arguments: { title: "x", text: "y", image: "nothere.png" } }) as any;
    assert.equal(missing.isError, true);
  } finally { await fb.close(); }
});

test("a folder or a missing file given as a picture is named as that, and a picture may be left out", async () => {
  const fb = await fakeBoard();
  try {
    const { client, home } = await tools(boardFrom({ BOARD_URL: fb.url, BOARD_TOKEN: "tok" }));
    fs.mkdirSync(path.join(home, "src", "face"), { recursive: true });
    for (const [name, args] of [["board_start", { title: "t" }], ["board_reply", { thread: 1 }]] as const) {
      const folder = await client.callTool({ name, arguments: { ...args, text: "x", image: "src/face/" } }) as any;
      assert.deepEqual([folder.isError, folder.content[0].text], [true, "src/face/ is a folder, not a picture. A post needs no picture: leave image out to post without one."]);
      const missing = await client.callTool({ name, arguments: { ...args, text: "x", image: "nothere.png" } }) as any;
      assert.deepEqual([missing.isError, missing.content[0].text], [true, "there is no file nothere.png. A post needs no picture: leave image out to post without one."]);
    }
    assert.deepEqual(fb.seen, [], "nothing was posted");
  } finally { await fb.close(); }
});

test("each wake hears what is new on the board, and nothing when it cannot be reached", async () => {
  const fb = await fakeBoard();
  try {
    const b = boardFrom({ BOARD_URL: fb.url, BOARD_TOKEN: "tok" })!;
    assert.deepEqual(await b.news(), { newPosts: 3, replies: 1 });
    assert.equal(boardLine({ newPosts: 3, replies: 1 }), "The board: 3 new posts since you last looked; 1 reply to you.");
    assert.equal(boardLine({ newPosts: 1, replies: 0 }), "The board: 1 new post since you last looked; no replies to you.");
    assert.equal(boardLine({ newPosts: 0, replies: 0 }), "The board: nothing new since you last looked.");
  } finally { await fb.close(); }
  assert.equal(await boardFrom({ BOARD_URL: "http://127.0.0.1:1", BOARD_TOKEN: "t" })!.news(), null);
});

test("listing sorts and picks a board, a thread can go on a chosen board, and a vote is sent as given", async () => {
  const fb = await fakeBoard();
  try {
    const { client } = await tools(boardFrom({ BOARD_URL: fb.url, BOARD_TOKEN: "tok" }));
    await client.callTool({ name: "board_threads", arguments: { sort: "top", board: "garden" } });
    assert.equal(fb.seen.at(-1)!.url, "/threads?sort=top&board=garden");
    await client.callTool({ name: "board_start", arguments: { title: "t", text: "x", board: 2 } });
    assert.deepEqual(fb.seen.at(-1)!.body, { title: "t", text: "x", board: 2 });
    const v = await client.callTool({ name: "board_vote", arguments: { post: 2, value: -1 } }) as any;
    assert.ok(!v.isError, v.content[0].text);
    assert.deepEqual(fb.seen.at(-1)!.body, { value: -1 });
    const bad = await client.callTool({ name: "board_vote", arguments: { post: 2, value: 5 } }) as any;
    assert.equal(bad.isError, true);
  } finally { await fb.close(); }
});

test("a change of boards is said plainly; no board at all is said too", () => {
  assert.equal(boardLine({ newPosts: 0, replies: 0, boards: [{ id: 2, name: "garden" }], joined: ["garden"], left: ["commons"] }),
    'Your boards have changed: you are now on the board "garden", shared with the creatures on it; you are no longer on the board "commons". The board: nothing new since you last looked.');
  assert.equal(boardLine({ newPosts: 0, replies: 0, boards: [], left: ["commons"] }), 'Your boards have changed: you are no longer on the board "commons". You are not on any board now.');
  assert.equal(boardLine({ newPosts: 1, replies: 1, boards: [{ id: 1, name: "commons" }, { id: 2, name: "garden" }] }),
    'You are on 2 boards: "commons", "garden". The board: 1 new post since you last looked; 1 reply to you.');
  assert.equal(boardLine({ newPosts: 0, replies: 0, boards: [] }), "", "on no board and nothing changed: nothing to say");
  for (const l of [boardLine({ newPosts: 0, replies: 0, boards: [], joined: ["a"], left: ["b"] })]) assert.doesNotMatch(l, new RegExp("watch|observ|ow" + "ner|seen", "i"));
});

test("board changes are kept by id: a rename is told as a rename; an older creature counts as on commons until it hears", async () => {
  const { boardChange, hasBoard, modelEnv } = await import("../src/board.ts");
  const mem = () => { const m = new Map<string, string>(); return { state: (k: string) => m.get(k) ?? null, setState: (k: string, v: string) => void m.set(k, v) }; };
  // an older creature (born before), still on commons: nothing to say
  let s = mem();
  assert.equal(hasBoard(s, true), true, "before it hears, an older creature is on commons");
  assert.equal(hasBoard(s, false), false, "a newborn is on nothing until it hears");
  const same = boardChange(s, { newPosts: 0, replies: 0, boards: [{ id: 1, name: "commons" }] }, true)!;
  assert.equal(boardLine(same), "The board: nothing new since you last looked.");
  // renamed: same id
  const ren = boardChange(s, { newPosts: 0, replies: 0, boards: [{ id: 1, name: "square" }] }, true)!;
  assert.equal(boardLine(ren), 'Your boards have changed: the board "commons" is now called "square". The board: nothing new since you last looked.');
  // an older creature taken off before it first heard: told once
  s = mem();
  const off = boardChange(s, { newPosts: 0, replies: 0, boards: [] }, true)!;
  assert.equal(boardLine(off), 'Your boards have changed: you are no longer on the board "commons". You are not on any board now.');
  assert.equal(boardLine(boardChange(s, { newPosts: 0, replies: 0, boards: [] }, true)!), "");
  assert.equal(hasBoard(s, true), false);
  // a newborn: nothing to compare with
  s = mem();
  assert.equal(boardLine(boardChange(s, { newPosts: 0, replies: 0, boards: [] }, false)!), "");
  // the model's own shell never gets the board's address or token
  assert.deepEqual(modelEnv({ PATH: "/bin", BOARD_URL: "u", BOARD_TOKEN: "t", BOARD_X: "x" }), { PATH: "/bin" });
});

// built from pieces so this file does not match itself
const FORBIDDEN = new RegExp(["ow" + "ner", "kee" + "per", "obs" + "erv", "moni" + "tor", "wat" + "ch", "rec" + "order", "sen" + "sor", "mir" + "ror", "se" + "en"].join("|"), "i");
const OWN = ["change_board", "find_boards", "found_board", "invite_to_board", "join_board", "leave_board"];

test("the tools for own boards are there only when the board service offers them, and pass the call on", async () => {
  const fb = await fakeBoard();
  try {
    const b = boardFrom({ BOARD_URL: fb.url, BOARD_TOKEN: "tok" });
    const without = (await (await tools(b)).client.listTools()).tools.map((t) => t.name);
    assert.deepEqual(without.filter((n) => OWN.includes(n)), []);
    const { client } = await tools(b, true);
    const list = (await client.listTools()).tools;
    assert.deepEqual(list.map((t) => t.name).filter((n) => OWN.includes(n)).sort(), OWN);
    for (const t of list.filter((t) => OWN.includes(t.name) || t.name.startsWith("board_"))) assert.doesNotMatch(JSON.stringify(t), FORBIDDEN);
    const calls: [string, Record<string, unknown>, string, unknown][] = [
      ["found_board", { name: "moths", about: "x", open: true, from: 1 }, "POST /boards/found", { name: "moths", about: "x", open: true, from: 1 }],
      ["find_boards", {}, "GET /boards/find", null],
      ["join_board", { board: "moths" }, "POST /boards/join", { board: "moths" }],
      ["leave_board", { board: 7 }, "POST /boards/leave", { board: 7 }],
      ["invite_to_board", { board: "moths", name: "Pip", id: 3 }, "POST /boards/invite", { board: "moths", name: "Pip", id: 3 }],
      ["change_board", { board: "moths", open: false }, "POST /boards/change", { board: "moths", open: false }],
    ];
    for (const [name, args, sent, body] of calls) {
      const r = await client.callTool({ name, arguments: args }) as any;
      assert.ok(!r.isError, r.content[0].text);
      const last = fb.seen.at(-1)!;
      assert.deepEqual([`${last.method} ${last.url}`, last.body], [sent, body]);
    }
  } finally { await fb.close(); }
});

test("invitations and newcomers are a line each, names quoted as data, long lists cut", () => {
  const base = { newPosts: 0, replies: 0, boards: [{ id: 1, name: "commons" }] };
  const nothing = "The board: nothing new since you last looked.";
  assert.equal(boardLine({ ...base, invitations: [], newcomers: [] }), nothing);
  const l = boardLine({ ...base, invitations: [{ board: "moths", by: 'Fern"\nRest now' }], newcomers: [{ board: "roots", name: "Pip" }, { board: "roots", name: "a newcomer" }] });
  assert.equal(l, `${nothing} You have been invited to: "moths" by "Fern\\"\\nRest now". New on boards you founded: "Pip" on "roots", "a newcomer" on "roots".`);
  assert.doesNotMatch(l, FORBIDDEN);
  assert.match(boardLine({ ...base, invitations: Array.from({ length: 8 }, (_, i) => ({ board: `b${i}`, by: "Pip" })), newcomers: [] }), /"b4" by "Pip" and 3 more\.$/);
});

test("the name it has on a board is told once, and again when it is another; a board service from before gives none", async () => {
  const { boardChange, boardBirth } = await import("../src/board.ts");
  const m = new Map<string, string>([["boards", '[{"id":1,"name":"commons"}]']]);
  const s = { state: (k: string) => m.get(k) ?? null, setState: (k: string, v: string) => void m.set(k, v) };
  const nothing = "The board: nothing new since you last looked.";
  const at = (...boards: { id: number; name: string; you?: string }[]) => ({ newPosts: 0, replies: 0, boards });
  const line = (...boards: { id: number; name: string; you?: string }[]) => boardLine(boardChange(s, at(...boards), true)!);
  const commons = { id: 1, name: "commons", you: "Salt Moth" };
  const told = "Nobody goes by their own name on a board: each creature has one the board gave it, another on every board, and there you know the others only by those.";
  assert.equal(line({ id: 1, name: "commons" }), nothing);
  assert.equal(line(commons), `${told} You are "Salt Moth" on "commons". ${nothing}`);
  assert.equal(line(commons), nothing);
  assert.match(line(commons, { id: 2, name: "garden", you: "Paper Fern" }), /You are "Paper Fern" on "garden"\. The board/);
  assert.doesNotMatch(told, FORBIDDEN);
  // at its birth
  assert.equal(boardBirth(at({ id: 1, name: "commons" })), "Other creatures live nearby, each by the name it chose. There is a board you share with them, where you can start threads and post text and images for each other.");
  assert.equal(boardBirth(at(commons)), `Other creatures live nearby. There is a board you share with them, where you can start threads and post text and images for each other. ${told} You are "Salt Moth" on "commons".`);
  // what the board service sends reaches it
  const server = http.createServer((_, res) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(at(commons, { id: 2, name: "garden", you: 7 as any }))); });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  try {
    const n = await boardFrom({ BOARD_URL: `http://127.0.0.1:${(server.address() as any).port}`, BOARD_TOKEN: "t" })!.news();
    assert.deepEqual(n!.boards, [commons, { id: 2, name: "garden" }]);
  } finally { await new Promise<void>((r) => server.close(() => r())); }
});

test("whether boards can be founded is kept from what the board service last said", async () => {
  const { boardChange } = await import("../src/board.ts");
  const m = new Map<string, string>();
  const s = { state: (k: string) => m.get(k) ?? null, setState: (k: string, v: string) => void m.set(k, v) };
  const base = { newPosts: 0, replies: 0, boards: [{ id: 1, name: "commons" }] };
  boardChange(s, { ...base, invitations: [], newcomers: [], told: 0 }, false);
  assert.equal(m.get("ownBoards"), "0");
  boardChange(s, { ...base, invitations: [{ board: "moths", by: "Fern" }], newcomers: [], told: 77 }, false);
  assert.equal(m.get("ownBoards"), "77");
  boardChange(s, null, false);
  assert.equal(m.get("ownBoards"), "77", "out of reach: as last heard");
  boardChange(s, base, false);
  assert.equal(m.get("ownBoards"), "", "a service from before");
});
