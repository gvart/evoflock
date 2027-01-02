import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { fakeClock } from "../src/clock.ts";
import { loadConfig } from "../src/config.ts";
import { openBrainDb } from "../src/db.ts";
import { openJournal } from "../src/journal.ts";
import { Brain } from "../src/brain.ts";
import { fakeAdapter } from "../src/adapter/fake.ts";
import type { ModelEvent, WakeRequest } from "../src/adapter/types.ts";
import { Life, type LifeDeps } from "../src/life.ts";
import { selfTools } from "../src/selftools.ts";
import { boardFrom } from "../src/board.ts";
import { chatFrom, type ChatClient } from "../src/chat.ts";
import type { ProjectClient } from "../src/projects.ts";
import type { Role, RoleClient } from "../src/roles.ts";
import { hasFfmpeg } from "../src/hardware.ts";
import { MAX_NEWS, MAX_NEWS_SMALL, NEWS, NEWS_KEY, newsTold, whatsNew, type Has, type New } from "../src/whats-new.ts";

const MIN = 60_000, HERE = import.meta.dirname;
const NOTHING: Has = { person: false, projects: false, inProject: false, rooms: false, role: false, commands: false, films: false, connections: [], tries: [] };
const ALL: Has = { person: true, projects: true, inProject: true, rooms: true, role: true, commands: true, films: true, connections: ["GitHub", "YouTube", "ElevenLabs"], tries: ["panels"] };
const WHERE = "If agents can use it, tell them: add it to NEWS in engine/src/whats-new.ts";

function mind() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "news-")), clock = fakeClock(Date.UTC(2026, 0, 1, 8)), journal = openJournal(dir, clock);
  fs.mkdirSync(path.join(dir, "control", "inbox"), { recursive: true });
  return { dir, clock, journal, brain: new Brain(openBrainDb(dir, clock), clock, journal) };
}

// ---- nothing new is forgotten

/** What a release says is new and agents are not told of: their person sees or does it, or it tells itself. By pull request. */
const NOT_TOLD: Record<string, number[]> = {
  "a screen or a card of the app": [298, 318, 320, 321, 324, 330, 334, 342, 349, 354, 355, 356, 357, 359, 360, 361, 362, 363, 364, 365, 367, 368, 369, 371, 372, 374, 375, 376, 377, 378, 379, 380, 381, 383, 384, 385, 386, 388, 389, 391, 393, 394, 396, 397, 398, 399, 400, 401, 402, 403, 408, 427, 429, 440, 441, 448, 466, 467, 468, 470, 472, 483, 484, 485, 486, 487, 490, 492, 493, 502, 504, 505, 507, 520, 569, 571, 585, 592, 556, 586, 602, 603, 614, 623, 626, 638, 631, 632, 634],
  "extensions, which their person adds": [352, 390, 395, 404, 405, 406, 417, 418, 420, 421, 422, 425, 444, 462, 475, 511, 541, 551, 554, 555, 557, 559, 560, 564, 566, 567, 570, 573, 574, 577, 578, 580, 584, 587, 591, 596, 604, 608, 619, 622, 625, 633],
  "told in every wake or by the tool when it matters": [305, 514, 546],
  "what happens when their person takes a connection away": [325],
  "this telling itself": [437],
};
/** From here on. What came before was there when agents began to be told. */
const SINCE = [0, 24, 0];

test("everything new in a release is told to agents, or said not to be for them", () => {
  const log = fs.readFileSync(path.join(HERE, "..", "..", "CHANGELOG.md"), "utf8"), quiet = new Set(Object.values(NOT_TOLD).flat()), told = new Set(NEWS.flatMap((n) => n.from));
  const missing: string[] = [];
  let seen = 0;
  for (const release of log.split(/^## /m).slice(1)) {
    const v = /^\[?(\d+)\.(\d+)\.(\d+)/.exec(release)?.slice(1).map(Number);
    if (!v || (v[0]! - SINCE[0]! || v[1]! - SINCE[1]! || v[2]! - SINCE[2]!) < 0) continue;
    for (const line of (/^### New\n([\s\S]*?)(?=^### |(?![\s\S]))/m.exec(release)?.[1] ?? "").split("\n").filter((l) => l.startsWith("* "))) {
      seen++;
      const n = Number(/\(\[#(\d+)\]/.exec(line)?.[1]);
      if (!told.has(n) && !quiet.has(n)) missing.push(`${v.join(".")}: ${line.replace(/ \(\[.*/, "")} (#${n})`);
    }
  }
  assert.ok(seen > 50, "the list of changes was read");
  assert.deepEqual(missing, [], `${WHERE}, with the number of its pull request in from. If not, add the number to NOT_TOLD in this test.`);
  assert.deepEqual([...quiet].filter((n) => told.has(n)), [], "told, and said not to be told");
});

/** Every tool an agent can have, with its inputs and their choices: "tool", "tool.input", "tool.input=choice". */
async function surface(): Promise<Set<string>> {
  const out = new Set<string>(), keep = { ...process.env };
  for (const place of ["", "1", "work"]) {
    const { dir, brain, clock } = mind(), url = "http://127.0.0.1:1";
    fs.writeFileSync(path.join(dir, "control", "connect.json"), JSON.stringify({ url, token: "t" }));
    for (const [k, v] of Object.entries({ connections: "1", role: "1", ownModel: "1", jobs: "1", calls: "1", projects: "lead product", endless: "1", tries: '["panels"]', place })) brain.setState(k, v);
    for (const k of ["RIGHTS", "ROLE", "PROJECT", "JOB", "WHITEBOARD", "PLACE"]) Object.assign(process.env, { [`${k}_URL`]: url, [`${k}_TOKEN`]: "t" });
    Object.assign(process.env, { RIGHTS_PACKAGES: "1", RIGHTS_ALL: "1" });
    const server = selfTools(brain, loadConfig(dir, {}), clock, brain.startWake("t", "m").id, boardFrom({ BOARD_URL: url, BOARD_TOKEN: "t" }), chatFrom(url, "t"));
    const [a, b] = InMemoryTransport.createLinkedPair(), client = new Client({ name: "t", version: "0" });
    await Promise.all([server.connect(a), client.connect(b)]);
    for (const t of (await client.listTools()).tools) {
      out.add(t.name);
      for (const [input, s] of Object.entries((t.inputSchema.properties ?? {}) as Record<string, any>)) {
        out.add(`${t.name}.${input}`);
        for (const c of [s, s.items, ...(s.anyOf ?? []), ...(s.anyOf ?? []).map((x: any) => x.items)].flatMap((x) => x?.enum ?? [])) out.add(`${t.name}.${input}=${c}`);
      }
    }
    await client.close();
  }
  for (const k of Object.keys(process.env)) if (!(k in keep)) delete process.env[k];
  return out;
}

const KNOWN = path.join(HERE, "fixtures", "known-tools.txt");

test("a new tool, or a new input or choice of one, is told to agents, or said to be known", async () => {
  const now = await surface(), known = new Set(fs.readFileSync(KNOWN, "utf8").split("\n").filter(Boolean)), told = new Set(NEWS.flatMap((n) => n.tools ?? []));
  const covered = (s: string) => known.has(s) || [...told].some((t) => s === t || s.startsWith(`${t}.`) || s.startsWith(`${t}=`));
  assert.deepEqual([...now].filter((s) => !covered(s)).sort(), [], `${WHERE}, and name the tool in tools. If it needs no word, such as a small input, add the line to engine/test/fixtures/known-tools.txt.`);
  // these are there only beside the program they need
  const films = ["check_film", "timeline_file", "film_page"];
  const gone = [...told].filter((t) => !now.has(t) && !(films.includes(t.split(/[.=]/)[0]!) && !hasFfmpeg()));
  assert.deepEqual(gone, [], "told of, but no agent can have it: change or take out its news");
  const names = new Set([...now, ...films, "connection_guide"].map((s) => s.split(/[.=]/)[0]!));
  for (const n of NEWS) for (const w of n.text.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? []) assert.ok(names.has(w), `${n.id} speaks of ${w}, and there is no such tool`);
});

test("news are short, and each has an id of its own", () => {
  assert.equal(new Set(NEWS.map((n) => n.id)).size, NEWS.length);
  for (const n of NEWS) {
    assert.ok(n.text.length <= 420, `${n.id} is ${n.text.length} characters long`);
    assert.ok(!/\n/.test(n.text), n.id);
  }
});

// ---- who is told what, and when

const LIST: New[] = [
  { id: "a", from: [1], when: () => true, text: "For all." },
  { id: "b", from: [2], when: (h) => h.role, text: "For one with a role." },
  { id: "c", from: [3], when: () => true, text: "For all, later." },
];

test("only what it can use is told, and the rest once it can", () => {
  const { brain } = mind();
  const first = whatsNew(brain, NOTHING, MAX_NEWS, LIST)!;
  assert.deepEqual(first.ids, ["a", "c"]);
  assert.match(first.text, /For all\.\n- For all, later\.$/);
  newsTold(brain, first.ids);
  assert.equal(whatsNew(brain, NOTHING, MAX_NEWS, LIST), null);
  assert.deepEqual(whatsNew(brain, { ...NOTHING, role: true }, MAX_NEWS, LIST)!.ids, ["b"]);
  brain.setState(NEWS_KEY, "not json");
  assert.deepEqual(whatsNew(brain, NOTHING, MAX_NEWS, LIST)!.ids, ["a", "c"], "what cannot be read is told again rather than never");
});

test("what finds no room is told the next time, and nothing is left out", () => {
  const { brain } = mind(), got: string[] = [];
  for (let n = whatsNew(brain, ALL, MAX_NEWS_SMALL); n; n = whatsNew(brain, ALL, MAX_NEWS_SMALL)) {
    assert.ok(n.text.length <= MAX_NEWS_SMALL, String(n.text.length));
    got.push(...n.ids);
    newsTold(brain, n.ids);
  }
  assert.deepEqual(got, NEWS.map((n) => n.id));
});

test("one on its own hears of nothing that needs somebody", () => {
  const { brain } = mind();
  assert.deepEqual(whatsNew(brain, NOTHING)!.ids, ["rules"]);
});

test("what comes with a connection is told to who has one, by the names their person sees", () => {
  const ids = (connections: string[]) => whatsNew(mind().brain, { ...NOTHING, connections })!.ids.filter((i) => i !== "rules");
  const names = fs.readFileSync(path.join(HERE, "..", "..", ["kee", "per"].join(""), "src", "connection-kinds.ts"), "utf8");
  for (const [name, ...its] of [["GitHub", "github"], ["YouTube", "numbers", "publish-at", "side-by-side", "sent-and-gone"], ["Instagram and TikTok", "numbers", "publish-at", "sent-and-gone"], ["ElevenLabs", "forms"]] as const) {
    assert.ok(names.includes(`name: '${name}'`), `${name} is called so`);
    assert.deepEqual(ids([name]), its);
  }
  assert.deepEqual(ids(["E-mail"]), []);
});

// ---- in its life

function life(o: { born?: boolean; lock?: "self" | "all"; deps?: Partial<LifeDeps> } = {}) {
  const { dir, clock, journal, brain } = mind();
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ homeDir: path.join(dir, "home"), timeZone: "UTC" }));
  if (o.lock) fs.writeFileSync(path.join(dir, "control", "lock.json"), JSON.stringify({ how: o.lock }));
  if (o.born) {
    brain.setState("born", "1");
    const w = brain.startWake("birth", "opus");
    brain.rest(w.id, { note: "hello", nextWakeAt: clock.now() + MIN, deepNext: false });
    brain.endWake(w.id, { status: "rested", costUsd: 0, weekDelta: 0 });
    clock.advance(5 * MIN);
  }
  const requests: WakeRequest[] = [], failing = { next: false };
  const inner = fakeAdapter([(r): ModelEvent[] => {
    if (failing.next) return (failing.next = false), [{ type: "end", reason: "error", costUsd: 0 }];
    if (r.kind === "wake") brain.rest(r.wakeId, { note: "resting", nextWakeAt: clock.now() + 5 * MIN, deepNext: false });
    return [{ type: "text", text: "hello" }];
  }]);
  const it = new Life({
    brain, adapter: { run: (r, s) => (requests.push(r), inner.run(r, s)) }, config: () => loadConfig(dir, {}), clock, journal,
    body: { memoryMb: 1, diskFreeMb: 1, cpus: 1, screens: [], touch: false, audioOut: false, microphone: false, camera: false, desktop: null, ffmpeg: true }, onState: () => {}, ...o.deps,
  });
  const wake = async () => {
    const n = requests.length;
    for (let i = 0; i < 300 && requests.length === n; i++) { await it.tick(); await it.settled(); clock.advance(MIN); }
    assert.equal(requests.length, n + 1);
    return requests.at(-1)!.prompt;
  };
  return { wake, failing, brain };
}
const SAID = /New here since an update/;

test("one that lives already is told in its next wake, and once", async () => {
  const s = life({ born: true }), first = await s.wake();
  assert.match(first, SAID);
  assert.match(first, /standing_rules/);
  assert.doesNotMatch(first, /use_packages|hand_over_project/, "nothing that it cannot use");
  assert.doesNotMatch(await s.wake(), SAID);
});

test("a wake that never happened did not tell it", async () => {
  const s = life({ born: true });
  s.failing.next = true;
  assert.match(await s.wake(), SAID);
  assert.match(await s.wake(), SAID);
  assert.doesNotMatch(await s.wake(), SAID);
});

test("who is born now is told of nothing new, also later when it can use more", async () => {
  const s = life();
  assert.doesNotMatch(await s.wake(), SAID);
  assert.doesNotMatch(await s.wake(), SAID);
  assert.equal(whatsNew(s.brain, ALL), null);
});

test("one whose whole mind is put back is not told again and again", async () => {
  const s = life({ born: true, lock: "all" });
  assert.doesNotMatch(await s.wake(), SAID);
});

test("the one that looks after a home with others hears of all it can use, over a few wakes, and then no more", async () => {
  const role: Role = { role: { name: "Home", job: "" }, may: { how: "alone" }, most: { percent: 0, dollars: 0 }, stopped: false, over: [{ id: 2, name: "Moss" }], answers: [] };
  const s = life({ born: true, deps: {
    chat: { next: async (after: number) => ({ events: [], seen: after, more: false, rooms: [{ room: 1, name: "Trailer", with: ["Moss"] }], tries: [] }) } as unknown as ChatClient,
    roles: { mine: async () => role } as unknown as RoleClient,
    projects: { mine: async () => null } as unknown as ProjectClient,
    bounds: { internet: true, commands: true },
  } });
  s.brain.setState("chat", "1");
  s.brain.setState("rooms", JSON.stringify([{ room: 1, name: "Trailer", with: ["Moss"] }]));
  const told = [await s.wake(), await s.wake(), await s.wake(), await s.wake(), await s.wake()].map((p) => NEWS.filter((n) => p.includes(n.text)).map((n) => n.id));
  assert.ok(told[0]!.length > 5 && told[1]!.length > 3, JSON.stringify(told));
  assert.deepEqual(told.flat(), NEWS.map((n) => n.id).filter((i) => !["numbers", "controls", "tickets", "forms", "publish-at", "side-by-side", "look-later", "extension-panels", "extension-numbers", "numbers-of-what-went-out", "look-at-one-step", "name-with-plan", "day-and-outside", "steps-come-back", "persons-money", "find-old-steps", "started-once", "tickets-of-product", "service-errors", "sent-and-gone", "which-project"].includes(i)));
  assert.deepEqual(told[4], []);
});
