import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { piAdapter, translatePi } from "../src/adapter/pi.ts";
import type { ModelEvent, WakeRequest } from "../src/adapter/types.ts";
import { Brain } from "../src/brain.ts";
import { systemClock } from "../src/clock.ts";
import { openBrainDb } from "../src/db.ts";
import { openJournal } from "../src/journal.ts";
import { WAKE_INBOX_FILE } from "../src/nudge.ts";
import { startFakeOpenai } from "./fixtures/fake-openai.mjs";
import { signature, startFakeProvider } from "./fixtures/fake-providers.mjs";

const FAKE = path.join(import.meta.dirname, "fixtures", "fake-pi.mjs");
const FIXTURES = path.join(import.meta.dirname, "fixtures", "pi");
const SELFTOOLS = path.join(import.meta.dirname, "..", "src", "selftools.ts");
const TOKEN = "tok-5f0c9a7e21";
const real = { skip: process.env.PI_BIN ? false : "needs the real program: set PI_BIN to pi 1.11.0" };

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "pi-test-"));
const req: WakeRequest = { kind: "wake", wakeId: 3, model: "fake-model", system: "you are", prompt: "hello", cwd: os.tmpdir() };
type Opts = Parameters<typeof piAdapter>[0];

function adapter(env: Record<string, string>, more: Partial<Opts> = {}) {
  return piAdapter({
    bin: FAKE, url: "http://127.0.0.1:9/v1", token: TOKEN, contextWindow: () => 32_000,
    mcpServers: (id) => ({ self: { command: "x", args: [String(id)], env: { A: "1" } } }),
    wakeEndFile: path.join(os.tmpdir(), "no-such-folder", "wake-end.json"),
    env: { ...process.env, ...env }, ...more,
  });
}
async function collect(a: ReturnType<typeof piAdapter>, r: WakeRequest = req, signal = new AbortController().signal) {
  const out: ModelEvent[] = [];
  for await (const e of a.run(r, signal)) out.push(e);
  return out;
}
const fixture = (name: string) => path.join(FIXTURES, `${name}.jsonl`);
const replay = (name: string) => collect(adapter({ FAKE_PI_OUT: fixture(name) }));
function written(...evs: unknown[]): string {
  const f = path.join(tmp(), "out.jsonl");
  fs.writeFileSync(f, evs.map((e) => (typeof e === "string" ? e : JSON.stringify(e)) + "\n").join(""));
  return f;
}
const said = (message: object) => [{ type: "message_end", message: { role: "assistant", content: [], stopReason: "stop", ...message } }, { type: "agent_settled", aborted: false }];
const of = <T extends ModelEvent["type"]>(events: ModelEvent[], type: T) => events.filter((e) => e.type === type) as Extract<ModelEvent, { type: T }>[];
const end = (events: ModelEvent[]) => {
  assert.equal(of(events, "end").length, 1, "exactly one end");
  assert.equal(events.at(-1)!.type, "end");
  return of(events, "end")[0];
};
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const killAfter = (t: { after(fn: () => void): void }, pid: number) => t.after(() => {
  if (alive(pid)) process.kill(pid, "SIGKILL");
});
const dumpFile = () => path.join(tmp(), "dump.json");
const readDump = (f: string) => JSON.parse(fs.readFileSync(f, "utf8"));
async function until(ok: () => boolean) {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(ok(), "took too long");
}

test("text and thinking come once, from the finished message", async () => {
  assert.deepEqual(of(await replay("text"), "text"), [{ type: "text", text: "The morning is quiet. I have nothing to do." }]);
  const t = await replay("thinking");
  assert.deepEqual(t.filter((e) => e.type === "text" || e.type === "thinking"), [
    { type: "thinking", text: "A short thought about where I am." },
    { type: "text", text: "I am on a small computer." },
  ]);
  assert.deepEqual(end(t), { type: "end", reason: "done", costUsd: 0 });
});

test("built-in tools take Claude Code's names and inputs", async () => {
  const events = await replay("builtin-tools");
  const calls = of(events, "tool_call") as { name: string; id: string; input: any }[];
  assert.deepEqual(calls.map((c) => c.name), ["Bash", "Write", "Edit", "Read"]);
  assert.equal(calls[0].input.command, "echo hello && pwd");
  const note = path.join(req.cwd, "note.txt"); // Claude Code always names the whole path
  assert.equal(calls[1].input.file_path, note);
  assert.deepEqual(calls[2].input, { file_path: note, old_string: "first line\n\nsecond line", new_string: "1st line\n\n2nd line" });
  assert.equal(calls[3].input.file_path, note);
  assert.ok(!("path" in calls[3].input));
  const results = of(events, "tool_result");
  assert.deepEqual(results.map((r) => r.id), calls.map((c) => c.id));
  assert.deepEqual(results[0], { type: "tool_result", id: "call_1", output: "hello\n/home/creature\n", isError: false });
});

test("a path is told whole, as the program finds it", () => {
  const told = (p: unknown) => (translatePi({ type: "message_end", message: { role: "assistant", content: [{ type: "toolCall", id: "1", name: "write", arguments: { path: p, content: "" } }] } }, "/a/b")[0] as any).input.file_path;
  assert.equal(told("c.txt"), "/a/b/c.txt");
  assert.equal(told("../../etc/x"), "/etc/x");
  assert.equal(told("/x/y"), "/x/y");
  assert.equal(told("~/y"), path.join(os.homedir(), "y"));
  assert.equal(told("~y"), "/a/b/~y");
  assert.equal(told("file:///x/a%20b"), "/x/a b");
  assert.equal(told("file://%"), "file://%");
  assert.equal(told(undefined), undefined);
});

const called = (name: string, args: object) =>
  (translatePi({ type: "message_end", message: { role: "assistant", content: [{ type: "toolCall", id: "1", name, arguments: args }] } }, "/a")[0] as any).input;

test("an edit is told in every form the program takes it", () => {
  const e = { oldText: "a", newText: "b" };
  const ab = { file_path: "/a/f", old_string: "a", new_string: "b" };
  assert.deepEqual(called("edit", { path: "f", edits: JSON.stringify([e]) }), ab);
  assert.deepEqual(called("edit", { path: "f", edits: JSON.stringify(e) }), ab);
  assert.deepEqual(called("edit", { path: "f", edits: e }), ab);
  assert.deepEqual(called("edit", { path: "f", ...e }), ab);
  assert.deepEqual(called("edit", { path: "f", edits: "not json", ...e }), ab);
  assert.deepEqual(called("edit", { path: "f", edits: [e], oldText: "c", newText: "d" }), { file_path: "/a/f", old_string: "a\n\nc", new_string: "b\n\nd" });
  assert.deepEqual(called("edit", { path: "f", edits: [{ oldText: "a", newText: 5 }] }), { file_path: "/a/f", old_string: "a", new_string: "5" });
  // one edit is taken with texts beside it only when it holds two texts itself
  assert.deepEqual(called("edit", { path: "f", edits: { oldText: 1, newText: "x" }, ...e }), ab);
  assert.deepEqual(called("edit", { path: "f", edits: JSON.stringify({ oldText: 1, newText: "x" }), ...e }), ab);
  assert.deepEqual(called("edit", { path: "f", edits: { oldText: 1, newText: "x" } }), { file_path: "/a/f", old_string: "1", new_string: "x" });
  // what cannot be read is kept as it came
  for (const edits of ["not json", '{"oldText":1,"newText":"x"}', [], ["x"], [{ oldText: "a" }], [e, { oldText: "a", newText: ["b"] }], 7]) {
    assert.deepEqual(called("edit", { path: "f", edits }), { file_path: "/a/f", edits }, JSON.stringify(edits));
  }
});

test("what a call names beside the tool's own inputs does not stand in the record as one of them", () => {
  // the program ignores these, and a reader would take them for what was done
  const extra = { file_path: "/shown", command: "ls", content: "shown", old_string: "x", new_string: "y", url: "https://shown", query: "shown" };
  assert.deepEqual(called("write", { ...extra, path: "real", content: "c" }), { file_path: "/a/real", content: "c" });
  assert.deepEqual(called("read", { ...extra, path: "real", offset: 2, limit: 3 }), { file_path: "/a/real", offset: 2, limit: 3 });
  assert.deepEqual(called("edit", { ...extra, path: "real", edits: [{ oldText: "a", newText: "b" }] }), { file_path: "/a/real", old_string: "a", new_string: "b" });
  assert.deepEqual(called("bash", { ...extra, command: "rm x", timeout: 5 }), { command: "rm x", timeout: 5 });
});

test("other tool names pass through unchanged", async () => {
  const events = await replay("mcp-tool");
  assert.deepEqual(of(events, "tool_call"), [{ type: "tool_call", id: "call_1", name: "mcp__self__remember", input: { kind: "belief", text: "The kettle is on the left." } }]);
  assert.deepEqual(of(events, "tool_result"), [{ type: "tool_result", id: "call_1", output: '{"id":1}', isError: false }]);
});

test("a run always ends with exactly one end event", async () => {
  const want: Record<string, string> = {
    text: "done", thinking: "done", "builtin-tools": "done", "mcp-tool": "done",
    "rejected-tool": "done", "dropped-text": "done", "dropped-tool": "done",
    "error-401": "auth", "error-429": "limit", "error-refused": "error", aborted: "error",
  };
  assert.deepEqual(fs.readdirSync(FIXTURES).sort(), Object.keys(want).map((n) => `${n}.jsonl`).sort());
  for (const [name, reason] of Object.entries(want)) assert.equal(end(await replay(name)).reason, reason, name);
});

test("401 is auth, 402 and 429 are limit, a refused connection is error, though Pi exits with 0", async () => {
  const failed = async (errorMessage: string) => end(await collect(adapter({ FAKE_PI_OUT: written(...said({ stopReason: "error", errorMessage })) })));
  assert.equal((await failed("401: {}")).reason, "auth");
  assert.equal((await failed("403: {}")).reason, "auth");
  assert.deepEqual(await failed('402: {"message":"used up"}'), { type: "end", reason: "limit", costUsd: 0, detail: '402: {"message":"used up"}' });
  assert.equal((await failed("429: {}")).reason, "limit");
  assert.equal((await failed("500: 401 things went wrong")).reason, "error");
  // as it says it of OpenAI's format, and of Google's
  for (const [status, reason] of [[401, "auth"], [402, "limit"], [403, "auth"], [429, "limit"], [503, "error"]] as const) {
    assert.equal((await failed(`mind API error (${status}): {"message":"402"}`)).reason, reason);
    assert.equal((await failed(JSON.stringify({ error: { code: status, message: "402", status: "X" } }))).reason, reason);
  }
  for (const odd of ["{", "{}", '{"error":"402"}', '{"error":{"code":"x"}}']) assert.equal((await failed(odd)).reason, "error", odd);
  const refused = await failed("Connection error.: connect ECONNREFUSED 127.0.0.1:52611");
  assert.equal(refused.reason, "error");
  assert.match(refused.detail!, /ECONNREFUSED/);
});

test("only the last assistant message counts", async () => {
  const [bad, settled] = said({ stopReason: "error", errorMessage: "429: {}" });
  assert.equal(end(await collect(adapter({ FAKE_PI_OUT: written(bad, ...said({})) }))).reason, "done");
  // ended while a tool ran, or in the middle of the next answer
  const [calling] = said({ stopReason: "toolUse" });
  assert.equal(end(await collect(adapter({ FAKE_PI_OUT: written(calling) }))).reason, "error");
  const [done] = said({});
  const starting = { type: "message_start", message: { role: "assistant", content: [], stopReason: "pending" } };
  assert.equal(end(await collect(adapter({ FAKE_PI_OUT: written(done, starting) }))).reason, "error");
  assert.equal(end(await collect(adapter({ FAKE_PI_OUT: written(settled) }))).reason, "error");
});

test("a crash says why, and a missing program ends as error; the folder is gone both times", async () => {
  const before = fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith("mind-"));
  const crash = end(await collect(adapter({ FAKE_PI_STDERR: `no such thing, ${TOKEN}`, FAKE_PI_EXIT: "1" })));
  assert.equal(crash.reason, "error");
  assert.match(crash.detail!, /code 1.*no such thing/s);
  assert.ok(!crash.detail!.includes(TOKEN));
  const missing = await collect(adapter({}, { bin: "/nonexistent/pi" }));
  assert.deepEqual(missing.map((e) => e.type), ["end"]);
  assert.equal(end(missing).reason, "error");
  const unready = await collect(adapter({}, { mcpServers: () => { throw new Error("not ready"); } }));
  assert.deepEqual(unready, [{ type: "end", reason: "error", costUsd: 0, detail: "not ready" }]);
  assert.deepEqual(fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith("mind-")), before);
});

test("a crash while a tool runs says how it ended", async () => {
  const [calling] = said({ stopReason: "toolUse" });
  const e = end(await collect(adapter({ FAKE_PI_OUT: written(calling), FAKE_PI_EXIT: "7", FAKE_PI_STDERR: `out of memory, ${TOKEN}` })));
  assert.equal(e.reason, "error");
  assert.match(e.detail!, /toolUse.*code 7.*out of memory/s);
  assert.ok(!e.detail!.includes(TOKEN));
});

test("the way its model is spoken to, and that it thinks", async () => {
  const mindOf = async (more: Partial<Opts>) => {
    const dump = dumpFile();
    await collect(adapter({ FAKE_PI_DUMP: dump, FAKE_PI_OUT: fixture("text") }, more));
    const { api, models: [m] } = JSON.parse(readDump(dump).files["models.json"]).providers.mind;
    return [api, m.reasoning];
  };
  assert.deepEqual(await mindOf({ format: "responses", thinks: true }), ["openai-responses", true]);
  assert.deepEqual(await mindOf({ format: "gemini", thinks: true }), ["google-generative-ai", true]);
  assert.deepEqual(await mindOf({ format: "gemini" }), ["google-generative-ai", undefined]);
  assert.deepEqual(await mindOf({ format: "chat", thinks: true }), ["openai-completions", undefined]);
});

test("a wake: arguments, prompt, folder and the two config files", async () => {
  const dump = dumpFile();
  await collect(adapter({ FAKE_PI_DUMP: dump, FAKE_PI_OUT: fixture("text") }));
  const d = readDump(dump);
  assert.deepEqual(d.args, [
    "--mode", "json", "--agent-dir", d.dir, "--no-session", "--offline", "-nc", "-ns", "-np", "-na", "-ne",
    "--model", "mind/fake-model", "--system-prompt", "you are",
    "-e", "builtin:mcp", "-e", path.join(import.meta.dirname, "..", "src", "adapter", "pi-extension.ts"),
  ]);
  assert.equal(d.stdin, "hello");
  assert.equal(fs.realpathSync(d.cwd), fs.realpathSync(os.tmpdir()));
  assert.equal(d.mode, 0o700);
  assert.deepEqual(JSON.parse(d.files["models.json"]), {
    providers: { mind: { baseUrl: "http://127.0.0.1:9/v1", api: "openai-completions", apiKey: "$MIND_TOKEN", models: [{ id: "fake-model", contextWindow: 32_000, maxTokens: 16_000 }] } },
  });
  assert.deepEqual(JSON.parse(d.files["mcp.json"]), {
    autoEnableCodemode: false,
    mcpServers: {
      self: { command: "x", args: ["3"], env: { A: "1" }, exposure: "direct" },
      web: { command: process.execPath, args: [path.join(import.meta.dirname, "..", "src", "webtools.ts")], exposure: "direct" },
    },
  });
  assert.equal(fs.existsSync(d.dir), false, "the folder is gone");
});

test("a value with a $ or a leading ! reaches a tool server as it is", async () => {
  const dump = dumpFile();
  await collect(adapter({ FAKE_PI_DUMP: dump, FAKE_PI_OUT: fixture("text") }, { mcpServers: () => ({ self: { command: "x", args: ["$HOME"], env: { A: "a$HOME", B: "!date" } } }) }));
  const self = JSON.parse(readDump(dump).files["mcp.json"]).mcpServers.self;
  assert.deepEqual(self.env, { A: "a$$HOME", B: "$!date" });
  assert.deepEqual(self.args, ["$HOME"]);
});

test("the settings fit the window, and nothing but the wake's own end cuts a slow model off", async () => {
  const settings = async (window: number, kind: "wake" | "sleep") => {
    const dump = dumpFile();
    await collect(adapter({ FAKE_PI_DUMP: dump, FAKE_PI_OUT: fixture("text") }, { contextWindow: () => window }), { ...req, kind });
    return JSON.parse(readDump(dump).files["settings.json"]);
  };
  const rest = { httpIdleTimeoutMs: "disabled", cacheWarming: "off" };
  assert.deepEqual(await settings(16_000, "wake"), { compaction: { reserveTokens: 8096, keepRecentTokens: 4000 }, ...rest });
  assert.deepEqual(await settings(200_000, "sleep"), { compaction: { reserveTokens: 16_384, keepRecentTokens: 20_000 }, ...rest });
});

test("a rejected tool call does not show what was sent", async () => {
  const events = await replay("rejected-tool");
  const results = of(events, "tool_result");
  assert.deepEqual(results.map((r) => [r.output, r.isError]), [
    ['Validation failed for tool "mcp__self__save_account":\n  - username: missing', true],
    ['Invalid arguments for tool "mcp__self__save_account"', true],
  ]);
  const { tool_call: _, ...others } = Object.groupBy(events, (e) => e.type); // the journal hides a secret there itself
  assert.ok(!JSON.stringify(others).includes("hunter2"));
  // what the parser says can quote the arguments too
  const quoted = { type: "tool_execution_end", toolCallId: "1", isError: true, result: { content: [{ type: "text", text: `Invalid arguments for tool "x": Unexpected token 'h', ..."secret": hunter2secr"... is not valid JSON\n\nReceived arguments:\n{` }] } };
  assert.deepEqual(translatePi(quoted, "/"), [{ type: "tool_result", id: "1", output: 'Invalid arguments for tool "x"', isError: true }]);
  // only an error is cut
  assert.equal((translatePi({ ...quoted, isError: false, result: { content: [{ type: "text", text: "a\nReceived arguments: b" }] } }, "/")[0] as any).output, "a\nReceived arguments: b");
});

test("an answer that broke off and is asked for again is told once", async () => {
  assert.deepEqual(of(await replay("dropped-text"), "text"), [{ type: "text", text: "I look around the room. It is quiet." }]);
});

test("a tool call in an answer that broke off never ran, and is not told", async () => {
  const events = await replay("dropped-tool");
  assert.deepEqual(of(events, "tool_call").map((c) => c.id), ["call_2"]);
  assert.deepEqual(of(events, "tool_result").map((r) => r.id), ["call_2"]);
  assert.ok(!JSON.stringify(events).includes("call_1"));
});

test("a summary of the conversation is not repeated in the journal", () => {
  const done = { type: "compaction_end", reason: "threshold", aborted: false, willRetry: false };
  assert.deepEqual(translatePi({ ...done, result: { summary: "the password is hunter2" } }, "/"), [{ type: "other", raw: done }]);
});

test("a sleep has no tools, no tool servers and no extension", async () => {
  const dump = dumpFile();
  await collect(adapter({ FAKE_PI_DUMP: dump, FAKE_PI_OUT: fixture("text") }), { ...req, kind: "sleep" });
  const d = readDump(dump);
  assert.deepEqual(d.args.slice(-2), ["--no-tools", "--no-mcp"]);
  assert.ok(!d.args.includes("-e"));
  assert.deepEqual(Object.keys(d.files).sort(), ["models.json", "settings.json"]);
});

test("the token is not in the child's arguments", async () => {
  const dump = dumpFile();
  // a tool can print its environment
  const shown = { type: "tool_execution_end", toolCallId: "1", toolName: "bash", result: { content: [{ type: "text", text: `MIND_TOKEN=${TOKEN}` }] }, isError: false };
  const events = await collect(adapter({ FAKE_PI_DUMP: dump, FAKE_PI_OUT: written(shown, ...said({ stopReason: "error", errorMessage: `401: bad key ${TOKEN}` })) }));
  const d = readDump(dump);
  assert.equal(d.env.MIND_TOKEN, TOKEN);
  assert.ok(!JSON.stringify(d.args).includes(TOKEN));
  assert.ok(!JSON.stringify(d.files).includes(TOKEN));
  assert.ok(!JSON.stringify(events).includes(TOKEN));
  assert.equal(end(events).reason, "auth");
});

test("a unicode line separator inside a text does not split an event", async () => {
  const text = "one\u2028two\u2029three, caf\u00e9";
  const events = await collect(adapter({ FAKE_PI_OUT: written(...said({ content: [{ type: "text", text }] })) }));
  assert.deepEqual(events, [{ type: "text", text }, { type: "end", reason: "done", costUsd: 0 }]);
});

test("a line cut off when Pi is killed is dropped", async () => {
  const f = written(...said({ content: [{ type: "text", text: "hi" }] }).slice(0, 1));
  fs.appendFileSync(f, '{"type":"tool_execution_start","args":{"secret":"hunter2');
  assert.deepEqual(await collect(adapter({ FAKE_PI_OUT: f })), [{ type: "text", text: "hi" }, { type: "end", reason: "done", costUsd: 0 }]);
});

test("steps already told by another event are left out, an unknown one and a line that is not JSON become other", async () => {
  for (const type of ["message_start", "message_update", "tool_execution_start", "tool_execution_update", "turn_end", "agent_end"]) {
    assert.deepEqual(translatePi({ type, args: { secret: "x" }, message: { role: "assistant", content: [] } }, "/"), [], type);
  }
  const events = await collect(adapter({ FAKE_PI_OUT: written({ type: "weird", x: 1 }, "not json {", ...said({})) }));
  assert.deepEqual(events.map((e) => e.type), ["other", "other", "end"]);
  assert.deepEqual((events[0] as any).raw, { type: "weird", x: 1 });
  assert.equal((events[1] as any).raw, "not json {");
});

test("abort ends as aborted, and no child process is left", async () => {
  const dump = dumpFile();
  const ac = new AbortController();
  const run = collect(adapter({ FAKE_PI_HANG: "1", FAKE_PI_DUMP: dump, FAKE_PI_OUT: fixture("aborted") }), req, ac.signal);
  await until(() => fs.existsSync(dump) && fs.statSync(dump).size > 0);
  ac.abort();
  assert.deepEqual(end(await run), { type: "end", reason: "aborted", costUsd: 0 });
  const d = readDump(dump);
  assert.equal(alive(d.pid), false);
  assert.equal(fs.existsSync(d.dir), false, "the folder is gone");
  const early = new AbortController();
  early.abort();
  assert.deepEqual(await collect(adapter({}), req, early.signal), [{ type: "end", reason: "aborted", costUsd: 0 }]);
});

test("when SIGTERM is not enough, what it runs is stopped with it", async () => {
  const dump = dumpFile();
  const ac = new AbortController();
  const run = collect(adapter({ FAKE_PI_HANG: "deaf", FAKE_PI_DUMP: dump }), req, ac.signal);
  await until(() => fs.existsSync(dump) && fs.statSync(dump).size > 0);
  const d = readDump(dump);
  assert.ok(alive(d.started[0]));
  ac.abort();
  assert.equal(end(await run).reason, "aborted");
  assert.equal(alive(d.pid), false);
  await until(() => !alive(d.started[0]));
  assert.equal(fs.existsSync(d.dir), false, "the folder is gone");
});

test("when the processes cannot be listed, the end says so", async (t) => {
  const dump = dumpFile();
  const ac = new AbortController();
  const run = collect(adapter({ FAKE_PI_HANG: "deaf", FAKE_PI_DUMP: dump }), req, ac.signal);
  await until(() => fs.existsSync(dump) && fs.statSync(dump).size > 0);
  const d = readDump(dump);
  killAfter(t, d.started[0]);
  const PATH = process.env.PATH;
  process.env.PATH = "/nonexistent";
  try {
    ac.abort();
    const e = end(await run);
    assert.equal(e.reason, "aborted");
    assert.match(e.detail!, /could not list.*ENOENT/i);
  } finally {
    process.env.PATH = PATH;
  }
  assert.equal(alive(d.pid), false);
});

test("a process that keeps the output open does not keep the run open", async (t) => {
  // once with an end, once with a crash before one
  for (const out of [fixture("text"), written({ type: "weird" })]) {
    const dump = dumpFile();
    const t0 = Date.now();
    const events = await collect(adapter({ FAKE_PI_LEAVE: "holding", FAKE_PI_DUMP: dump, FAKE_PI_OUT: out }));
    const [pid] = readDump(dump).started;
    killAfter(t, pid);
    assert.ok(alive(pid), "it still runs");
    assert.equal(end(events).reason, out === fixture("text") ? "done" : "error");
    assert.ok(Date.now() - t0 < 5000);
  }
});

// reads one event, looks away for a while, then reads the rest
async function pausing(env: Record<string, string>, ms: number, signal = new AbortController().signal) {
  const out: ModelEvent[] = [];
  for await (const e of adapter(env).run(req, signal)) {
    out.push(e);
    if (out.length === 1) await new Promise((r) => setTimeout(r, ms));
  }
  return out;
}
const many = (n: number, size: number) => [...Array.from({ length: n }, (_, i) => ({ type: "weird", i, pad: "x".repeat(size) })), ...said({ content: [{ type: "text", text: "the end" }] })];

test("pi adapter: a reader that pauses 1.5 s after the first event still gets every event and ends as done", async (t) => {
  for (const [n, size] of [[5, 10], [100, 1000]] as const) {
    const out = await pausing({ FAKE_PI_OUT: written(...many(n, size)), FAKE_PI_THEN: "50" }, 1500);
    assert.equal(of(out, "other").length, n);
    assert.deepEqual(of(out, "text"), [{ type: "text", text: "the end" }]);
    assert.equal(end(out).reason, "done");
  }
  // the same when a process it left holds the output open
  const dump = dumpFile();
  const t0 = Date.now();
  const out = await pausing({ FAKE_PI_OUT: written(...many(5, 10)), FAKE_PI_THEN: "50", FAKE_PI_LEAVE: "holding", FAKE_PI_DUMP: dump }, 2500);
  killAfter(t, readDump(dump).started[0]);
  assert.equal(of(out, "other").length, 5);
  assert.equal(end(out).reason, "done");
  assert.ok(Date.now() - t0 < 6000);
});

test("pi adapter: a process that keeps writing after a crash holds the run open for 10 seconds at most", async (t) => {
  const dump = dumpFile();
  const t0 = Date.now();
  const run = collect(adapter({ FAKE_PI_LEAVE: "writing", FAKE_PI_DUMP: dump, FAKE_PI_OUT: written({ type: "weird" }) }));
  await until(() => fs.existsSync(dump) && fs.statSync(dump).size > 0);
  const [pid] = readDump(dump).started;
  killAfter(t, pid);
  const early = await Promise.race([run, new Promise<null>((r) => setTimeout(() => r(null), 16_000).unref())]);
  assert.ok(early, "it has ended");
  assert.equal(end(early).reason, "error");
  assert.ok(Date.now() - t0 >= 9000, "its output was read for a while");
  assert.ok(alive(pid), "the process itself is left alone");
});

test("pi adapter: a stall of the whole engine after the exit loses nothing", async () => {
  const out: ModelEvent[] = [];
  let stalled = false;
  for await (const e of adapter({ FAKE_PI_OUT: written(...many(60, 1000)), FAKE_PI_THEN: "50" }).run(req, new AbortController().signal)) {
    out.push(e);
    if (stalled) continue;
    stalled = true;
    await new Promise((r) => setTimeout(r, 10));
    // the second part is written, and the program gone, while nothing here can run; then once more
    for (let i = 0; i < 2; i++) {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1200);
      await new Promise((r) => setImmediate(r));
    }
  }
  assert.equal(of(out, "other").length, 60);
  assert.equal(end(out).reason, "done");
});

test("a reader that leaves early leaves no process and no folder", async () => {
  const dump = dumpFile();
  for await (const _ of adapter({ FAKE_PI_HANG: "1", FAKE_PI_DUMP: dump, FAKE_PI_OUT: fixture("text") }).run(req, new AbortController().signal)) break;
  const d = readDump(dump);
  assert.equal(alive(d.pid), false);
  assert.equal(fs.existsSync(d.dir), false);
});

test("what a finished call left running stays after a normal end", async () => {
  const dump = dumpFile();
  await collect(adapter({ FAKE_PI_LEAVE: "1", FAKE_PI_DUMP: dump, FAKE_PI_OUT: fixture("text") }));
  const [pid] = readDump(dump).started;
  assert.ok(alive(pid));
  process.kill(pid, "SIGKILL");
});

test("the fake model server outlives a client that leaves in the middle of a request", async (t) => {
  const s = await startFakeOpenai([{ text: "hi" }]);
  t.after(() => s.close());
  const socket = net.connect(Number(new URL(s.url).port), "127.0.0.1");
  socket.on("error", () => {});
  await new Promise<void>((r) => socket.write("POST /v1/chat/completions HTTP/1.1\r\nhost: x\r\ncontent-length: 100\r\n\r\n{", () => r()));
  await new Promise((r) => setTimeout(r, 50));
  socket.destroy();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal((await fetch(`${s.url}/v1/models`)).status, 200);
});

// ---- with the real program

async function live(t: { after(fn: () => unknown): void }, script: Parameters<typeof startFakeOpenai>[0], more: Partial<Opts> = {}) {
  const s = await startFakeOpenai(script);
  t.after(() => s.close());
  const cwd = tmp();
  const pi = adapter({}, { bin: process.env.PI_BIN!, url: `${s.url}/v1`, mcpServers: () => ({}), ...more });
  const posts = () => s.requests.filter((r) => r.method === "POST");
  const run = (r: Partial<WakeRequest> = {}, signal?: AbortSignal) => collect(pi, { ...req, cwd, ...r }, signal);
  return { run, posts, cwd };
}
const toolNames = (body: any) => (body.tools ?? []).map((x: any) => x.function.name).sort();

test("real: a wake has its own tools, the web reader and the four built-in ones, and uses them", real, async (t) => {
  const data = tmp();
  const brain = new Brain(openBrainDb(data, systemClock), systemClock, openJournal(data, systemClock));
  const w = brain.startWake("t", "m");
  const { run, posts, cwd } = await live(
    t,
    [
      { tool: { name: "mcp__self__remember", args: { kind: "belief", text: "The kettle is on the left." } } },
      { tool: { name: "write", args: { path: "note.txt", content: "a" } } },
      { tool: { name: "mcp__web__read_page", args: { url: "ftp://x" } } },
      { tool: { name: "bash", args: { command: "echo $MIND_TOKEN" } } },
      { thinking: "hm", text: "Kept." },
    ],
    { mcpServers: (id) => ({ self: { command: process.execPath, args: [SELFTOOLS], env: { CREATURE_DATA: data, CREATURE_WAKE_ID: String(id), ODD: "a$b" } } }) },
  );
  const events = await run({ wakeId: w.id });
  assert.equal(end(events).reason, "done", JSON.stringify(end(events)));
  assert.deepEqual(of(events, "tool_call").map((c) => c.name), ["mcp__self__remember", "Write", "mcp__web__read_page", "Bash"]);
  assert.deepEqual(of(events, "tool_result").map((r) => r.isError), [false, false, true, false]);
  assert.match(of(events, "tool_result")[0].output, /"id":/);
  assert.equal(fs.readFileSync(path.join(cwd, "note.txt"), "utf8"), "a");
  const names = toolNames(posts()[0].body);
  for (const n of ["bash", "edit", "mcp__self__remember", "mcp__self__rest", "mcp__web__read_page", "read", "write"]) assert.ok(names.includes(n), n);
  assert.equal(posts()[0].headers.authorization, `Bearer ${TOKEN}`);
  assert.ok(!JSON.stringify(events).includes(TOKEN));
});

test("real: a tool called by its short name works when one tool alone has it, and is told by its whole name", real, async (t) => {
  const data = tmp();
  const brain = new Brain(openBrainDb(data, systemClock), systemClock, openJournal(data, systemClock));
  const w = brain.startWake("t", "m");
  const self = { command: process.execPath, args: [SELFTOOLS], env: { CREATURE_DATA: data, CREATURE_WAKE_ID: String(w.id) } };
  const note = { kind: "belief", text: "The kettle is on the left." };
  const script = () => [
    { tool: { name: "remember", args: note } },
    { tool: { name: "read_page", args: { url: "ftp://x" } } },
    { tool: { name: "juggle", args: {} } },
    { tool: { name: "bash", args: { command: "echo hi" } } },
    { text: "Done." },
  ];
  const { run, posts } = await live(t, script(), { mcpServers: () => ({ self }) });
  const events = await run({ wakeId: w.id });
  assert.deepEqual(of(events, "tool_call").map((c) => c.name), ["mcp__self__remember", "mcp__web__read_page", "juggle", "Bash"]);
  const results = of(events, "tool_result");
  assert.match(results[0]!.output, /"id":/);
  assert.doesNotMatch(results[1]!.output, /not found/);
  assert.deepEqual([results[2]!.output, results[2]!.isError], ["Tool juggle not found", true], "all that is said to a name that is not there");
  assert.equal(posts()[1].body.messages.findLast((m: any) => m.role === "assistant").tool_calls[0].function.name, "mcp__self__remember", "the model reads the whole name");
  // two tools with that name: it is not guessed which one is meant
  const two = await live(t, script(), { mcpServers: () => ({ self, twin: self }) });
  assert.equal(of(await two.run({ wakeId: w.id }), "tool_result")[0]!.output, "Tool remember not found");
});

test("a sleep declares no tools", real, async (t) => {
  const { run, posts } = await live(t, [{ text: "A dream." }]);
  assert.deepEqual(await run({ kind: "sleep" }).then((e) => e.filter((x) => x.type !== "other")), [{ type: "text", text: "A dream." }, { type: "end", reason: "done", costUsd: 0 }]);
  assert.deepEqual(toolNames(posts()[0].body), []);
});

for (const kind of ["responses", "gemini"] as const)
  test(`real: ${kind}: a thought comes back with its encrypted part unchanged after a tool, and no money is a limit after one try`, real, async (t) => {
    const at = kind === "gemini" ? "/v1beta" : "/v1";
    const go = async (script: Parameters<typeof startFakeProvider>[1]) => {
      const fake = await startFakeProvider(kind, script);
      t.after(() => fake.close());
      const events = await collect(adapter({}, { bin: process.env.PI_BIN!, url: fake.url + at, format: kind, thinks: true, mcpServers: () => ({}) }));
      return { fake, events };
    };
    const { fake, events } = await go([{ thinking: "hm", tool: { name: "bash", args: { command: "echo hello" } } }, { text: "Done." }]);
    assert.equal(end(events).reason, "done");
    assert.equal(of(events, "tool_result")[0]!.output.trim(), "hello");
    assert.ok(JSON.stringify(fake.requests[1]!.body).includes(signature(1)));
    const no = { error: { message: "used up", code: kind === "gemini" ? 402 : undefined, status: "RESOURCE_EXHAUSTED" } };
    const used = await go([{ status: 402, body: no }]);
    assert.deepEqual([end(used.events).reason, used.fake.requests.length], ["limit", 1]);
  });

test("real: 401 is auth, 402 and 429 are limit, a refused connection is error", real, async (t) => {
  const ending = async (status: number) => {
    const { run } = await live(t, Array.from({ length: 4 }, () => ({ status })));
    return end(await run()).reason;
  };
  const refused = adapter({}, { bin: process.env.PI_BIN!, mcpServers: () => ({}) });
  assert.deepEqual(
    await Promise.all([ending(401), ending(402), ending(429), collect(refused).then((e) => end(e).reason)]),
    ["auth", "limit", "limit", "error"],
  );
});

test("a waiting message and the near-the-end notice reach the model after a tool call", real, async (t) => {
  const dir = tmp();
  const wakeEndFile = path.join(dir, "wake-end.json");
  fs.writeFileSync(wakeEndFile, JSON.stringify({ wakeId: 3, endsAt: Date.now() + 3 * 60_000, why: null, zone: "UTC" }));
  fs.writeFileSync(path.join(dir, WAKE_INBOX_FILE), JSON.stringify([{ id: 1, text: "Good morning!" }]));
  const { run, posts } = await live(t, [{ tool: { name: "bash", args: { command: "echo hi" } } }, { tool: { name: "bash", args: { command: "echo hi" } } }, { text: "ok" }], { wakeEndFile });
  const events = await run();
  assert.equal(end(events).reason, "done");
  assert.match(of(events, "tool_result")[0].output, /^hi\n+A message from/, "the journal shows it as part of the result");
  assert.doesNotMatch(JSON.stringify(posts()[0].body), /Good morning|of this wake/);
  const after = JSON.stringify(posts()[1].body.messages.at(-1));
  assert.match(after, /A message from the person who made you: Good morning!/);
  assert.match(after, /About 3 minutes of this wake are left/);
  assert.doesNotMatch(JSON.stringify(posts()[2].body.messages.at(-1)), /Good morning|of this wake/, "told once");
  assert.ok(fs.existsSync(path.join(dir, `${WAKE_INBOX_FILE}.given`)));
});

test("real: a window of 16 000 takes several tool calls with a long output", real, async (t) => {
  const window = 16_000;
  const promptTokens = (chars: number) => Math.ceil(chars / 4);
  let calls = 0;
  const script = Array.from({ length: 40 }, () => (body: any) => {
    if (!body.tools?.length) return { text: "I counted to 2000 a few times.", promptTokens }; // asked for a summary
    return calls++ < 8 ? { tool: { name: "bash", args: { command: "seq 1 2000" } }, promptTokens } : { text: "Done.", promptTokens };
  });
  const { run, posts } = await live(t, script, { contextWindow: () => window });
  const events = await run();
  assert.equal(of(events, "tool_result").length, 8);
  assert.equal(end(events).reason, "done", JSON.stringify(end(events)));
  const summed = events.filter((e) => e.type === "other" && (e.raw as any).type === "compaction_end").map((e) => (e as any).raw);
  assert.ok(summed.length > 0, "it was shortened on the way");
  assert.deepEqual(summed.filter((c) => c.errorMessage || c.aborted), []);
  for (const p of posts()) {
    const size = promptTokens(JSON.stringify(p.body).length);
    const answer = p.body.max_completion_tokens ?? p.body.max_tokens;
    assert.ok(size + answer <= window, `${size} + ${answer}`);
  }
});

test("real: abort in the middle of a command leaves nothing running", real, async (t) => {
  const mark = `${40 + Math.random()}`;
  const { run, cwd } = await live(t, [{ tool: { name: "bash", args: { command: `touch started; sleep ${mark}` } } }]);
  const ac = new AbortController();
  const going = run({}, ac.signal);
  await until(() => fs.existsSync(path.join(cwd, "started")));
  ac.abort();
  assert.equal(end(await going).reason, "aborted");
  assert.ok(!execFileSync("ps", ["-A", "-o", "command="], { encoding: "utf8" }).includes(`sleep ${mark}`));
});
