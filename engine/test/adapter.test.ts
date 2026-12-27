import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { claudeAdapter } from "../src/adapter/claude.ts";
import type { ModelEvent, WakeRequest } from "../src/adapter/types.ts";

const FAKE = path.join(import.meta.dirname, "fixtures", "fake-claude.mjs");
const req: WakeRequest = { kind: "wake", wakeId: 3, model: "sonnet", system: "you are", prompt: "hello", cwd: os.tmpdir() };

function adapter(env: Record<string, string>) {
  return claudeAdapter({
    bin: FAKE,
    mcpConfig: (id) => ({ mcpServers: { self: { command: "x", args: [String(id)] } } }),
    env: { ...process.env, ...env },
  });
}
async function collect(a: ReturnType<typeof adapter>, signal = new AbortController().signal) {
  const out: ModelEvent[] = [];
  for await (const e of a.run(req, signal)) out.push(e);
  return out;
}
const jsonl = (...evs: unknown[]) => evs.map((e) => (typeof e === "string" ? e : JSON.stringify(e))).join("\n");
const result = (extra: object = {}) => ({ type: "result", subtype: "success", is_error: false, total_cost_usd: 0.25, ...extra });

test("maps text, thinking, tool calls, results, usage and result events in order", async () => {
  const events = await collect(
    adapter({
      FAKE_CLAUDE_JSONL: jsonl(
        { type: "system", subtype: "init" },
        { type: "assistant", message: { content: [{ type: "thinking", thinking: "hm" }, { type: "text", text: "hi" }] } },
        { type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "remember", input: { a: 1 } }] } },
        { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "ok", is_error: false }] } },
        { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t2", content: [{ type: "text", text: "a" }, { type: "text", text: "b" }], is_error: true }] } },
        { type: "rate_limit_event", rate_limit_info: { status: "allowed" } },
        result(),
      ),
    }),
  );
  assert.deepEqual(events.map((e) => e.type), ["other", "thinking", "text", "tool_call", "tool_result", "tool_result", "usage", "end"]);
  assert.deepEqual(events[3], { type: "tool_call", id: "t1", name: "remember", input: { a: 1 } });
  assert.deepEqual(events[4], { type: "tool_result", id: "t1", output: "ok", isError: false });
  assert.deepEqual(events[5], { type: "tool_result", id: "t2", output: "ab", isError: true });
  assert.deepEqual(events[6], { type: "usage", info: { status: "allowed" } });
  assert.deepEqual(events[7], { type: "end", reason: "done", costUsd: 0.25 });
});

test("passes the documented arguments, the prompt on stdin and the cwd", async () => {
  const dump = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ad-")), "dump.json");
  await collect(adapter({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_JSONL: jsonl(result()) }));
  const d = JSON.parse(fs.readFileSync(dump, "utf8"));
  assert.deepEqual(d.args, [
    "-p", "--output-format", "stream-json", "--verbose", "--no-session-persistence",
    "--setting-sources", "", "--strict-mcp-config", "--dangerously-skip-permissions",
    "--model", "sonnet", "--system-prompt", "you are",
    "--mcp-config", JSON.stringify({ mcpServers: { self: { command: "x", args: ["3"] } } }),
  ]);
  assert.equal(d.stdin, "hello");
  assert.equal(fs.realpathSync(d.cwd), fs.realpathSync(os.tmpdir()));
});

test("a wake gets the tool hook settings, a sleep does not", async () => {
  const hooks = { hooks: { PostToolUse: [{ matcher: "", hooks: [{ type: "command", command: "nudge" }] }] } };
  const withHooks = (env: Record<string, string>) =>
    claudeAdapter({ bin: FAKE, mcpConfig: () => ({}), settings: () => hooks, env: { ...process.env, ...env } });
  const dump = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ad-")), "dump.json");
  for await (const _ of withHooks({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_JSONL: jsonl(result()) }).run(req, new AbortController().signal));
  const d = JSON.parse(fs.readFileSync(dump, "utf8"));
  assert.deepEqual(d.args.slice(-2), ["--settings", JSON.stringify(hooks)]);
  for await (const _ of withHooks({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_JSONL: jsonl(result()) }).run({ ...req, kind: "sleep" }, new AbortController().signal));
  assert.ok(!JSON.parse(fs.readFileSync(dump, "utf8")).args.includes("--settings"));
});

test("the adapter passes --tools \"\" and no --mcp-config for a sleep", async () => {
  const dump = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ad-")), "dump.json");
  const a = adapter({ FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_JSONL: jsonl(result()) });
  for await (const _ of a.run({ ...req, kind: "sleep" }, new AbortController().signal));
  const d = JSON.parse(fs.readFileSync(dump, "utf8"));
  assert.deepEqual(d.args, [
    "-p", "--output-format", "stream-json", "--verbose", "--no-session-persistence",
    "--setting-sources", "", "--strict-mcp-config", "--dangerously-skip-permissions",
    "--model", "sonnet", "--system-prompt", "you are",
    "--tools", "",
  ]);
  assert.ok(!d.args.includes("--mcp-config"));
});

test("status 429 ends with limit and 401 ends with auth", async () => {
  const a = await collect(adapter({ FAKE_CLAUDE_JSONL: jsonl(result({ is_error: true, api_error_status: 429, result: "x" })) }));
  assert.equal(a.at(-1)?.type === "end" && a.at(-1)!.type === "end" && (a.at(-1) as any).reason, "limit");
  const b = await collect(adapter({ FAKE_CLAUDE_JSONL: jsonl(result({ is_error: true, api_error_status: 401, result: "x" })) }));
  assert.equal((b.at(-1) as any).reason, "auth");
  // as the program says it when it has no login at all
  const none = await collect(adapter({ FAKE_CLAUDE_JSONL: jsonl(result({ is_error: true, api_error_status: null, result: "Not logged in · Please run /login" })) }));
  assert.equal((none.at(-1) as any).reason, "auth");
  const c = await collect(adapter({ FAKE_CLAUDE_JSONL: jsonl(result({ is_error: true, result: "Claude AI usage limit reached" })) }));
  assert.equal((c.at(-1) as any).reason, "limit");
  const d = await collect(adapter({ FAKE_CLAUDE_JSONL: jsonl(result({ is_error: true, api_error_status: 500, result: "boom" })) }));
  assert.equal((d.at(-1) as any).reason, "error");
  assert.match((d.at(-1) as any).detail, /boom/);
});

test("a crash with no result event still yields one end with reason error", async () => {
  const events = await collect(adapter({ FAKE_CLAUDE_JSONL: jsonl({ type: "assistant", message: { content: [{ type: "text", text: "x" }] } }), FAKE_CLAUDE_EXIT: "2" }));
  assert.equal(events.filter((e) => e.type === "end").length, 1);
  assert.equal((events.at(-1) as any).reason, "error");
  assert.equal((events.at(-1) as any).costUsd, 0);
  const missing = await collect(claudeAdapter({ bin: "/nonexistent/claude", mcpConfig: () => ({}), env: {} }));
  assert.deepEqual(missing.map((e) => e.type), ["end"]);
  assert.equal((missing[0] as any).reason, "error");
});

test("abort stops the child and ends with aborted", async () => {
  const ac = new AbortController();
  const a = adapter({ FAKE_CLAUDE_HANG: "1", FAKE_CLAUDE_JSONL: jsonl({ type: "system", subtype: "init" }) });
  const out: ModelEvent[] = [];
  const t0 = Date.now();
  for await (const e of a.run(req, ac.signal)) {
    out.push(e);
    if (e.type === "other") ac.abort();
  }
  assert.equal((out.at(-1) as any).reason, "aborted");
  assert.equal(out.filter((e) => e.type === "end").length, 1);
  assert.ok(Date.now() - t0 < 5000);
});

test("with a subscription token the child never receives ANTHROPIC_API_KEY", async () => {
  const dump = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ad-")), "dump.json");
  await collect(adapter({ CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-x", ANTHROPIC_API_KEY: "sk-secret", FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_JSONL: jsonl(result()) }));
  const d = JSON.parse(fs.readFileSync(dump, "utf8"));
  assert.equal("ANTHROPIC_API_KEY" in d.env, false);
  assert.equal(d.env.CLAUDE_CODE_OAUTH_TOKEN, "sk-ant-oat01-x");
});

test("with only an API key the child thinks with that key", async () => {
  const dump = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ad-")), "dump.json");
  await collect(adapter({ ANTHROPIC_API_KEY: "sk-secret", FAKE_CLAUDE_DUMP: dump, FAKE_CLAUDE_JSONL: jsonl(result()) }));
  const d = JSON.parse(fs.readFileSync(dump, "utf8"));
  assert.equal(d.env.ANTHROPIC_API_KEY, "sk-secret");
});

test("an unknown event type becomes other, and a non-JSON line does not throw", async () => {
  const events = await collect(adapter({ FAKE_CLAUDE_JSONL: jsonl({ type: "weird", x: 1 }, "not json {", result()) }));
  assert.deepEqual(events.map((e) => e.type), ["other", "other", "end"]);
  assert.deepEqual((events[0] as any).raw, { type: "weird", x: 1 });
  assert.equal((events[1] as any).raw, "not json {");
});

// recorded from Claude Code 2.1.357 with a dummy key: a closed port, then a server that answers 401 and 429
const recorded = (name: string) => fs.readFileSync(path.join(import.meta.dirname, "fixtures", "claude", `${name}.jsonl`), "utf8").trim();

test("an error the program words as an answer is not the model speaking, and its words are kept", async () => {
  for (const [name, reason, words] of [["error-refused", "error", /Connection refused/], ["error-401", "auth", /Invalid API key/], ["error-429", "limit", /Request rejected \(429\)/]] as const) {
    const events = await collect(adapter({ FAKE_CLAUDE_JSONL: recorded(name), FAKE_CLAUDE_EXIT: "1" }));
    assert.deepEqual(events.map((e) => e.type), ["other", "other", "other", "end"], name);
    assert.match(JSON.stringify(events[2]), words);
    const e = events[3] as Extract<ModelEvent, { type: "end" }>;
    assert.equal(e.reason, reason);
    assert.match(e.detail!, words);
  }
});

test("what the model said before such an error is still its own", async () => {
  const lines = recorded("error-refused").split("\n");
  const spoken = { type: "assistant", message: { model: "claude-sonnet-5-6", content: [{ type: "text", text: "hi" }] } };
  const events = await collect(adapter({ FAKE_CLAUDE_JSONL: jsonl(spoken, ...lines) }));
  assert.deepEqual(events.filter((e) => e.type === "text"), [{ type: "text", text: "hi" }]);
});

test("an answer that ends while a command still runs is not the end: it takes its person's words meanwhile, and goes on", async () => {
  const bin = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "claude-")), "claude.mjs");
  const program = (own: boolean, rest: boolean) => `#!/usr/bin/env node
import readline from "node:readline";
const out = (o) => console.log(JSON.stringify(o));
const say = (...content) => out({ type: "assistant", message: { content } });
const result = (n) => out({ type: "result", is_error: false, total_cost_usd: n });
let n = 0;
readline.createInterface({ input: process.stdin }).on("line", (l) => {
  if (n++) {
    say({ type: "text", text: "heard: " + JSON.parse(l).message.content });
    result(2);
    out({ type: "system", subtype: "background_tasks_changed", tasks: [] });
    say({ type: "text", text: "it is done" });
    return result(3);
  }
  say({ type: "tool_use", id: "t1", name: "Bash", input: { command: "make"${own ? ", run_in_background: true" : ""} } }${rest ? ', { type: "tool_use", id: "t2", name: "mcp__self__rest", input: {} }' : ""});
  out({ type: "system", subtype: "background_tasks_changed", tasks: [{ task_id: "b1", task_type: "local_bash" }] });
  out({ type: "system", subtype: "task_started", task_id: "b1", tool_use_id: "t1" });
  result(1);
});
`;
  const go = async (own: boolean, rest: boolean) => {
    fs.writeFileSync(bin, program(own, rest), { mode: 0o755 });
    const words = ["are you there?"], out: ModelEvent[] = [];
    for await (const e of claudeAdapter({ bin, mcpConfig: () => ({}), env: process.env }).run({ kind: "wake", wakeId: 1, model: "opus", system: "s", prompt: "p", cwd: os.tmpdir(), words: () => words.shift() ?? null }, new AbortController().signal)) out.push(e);
    const end = out.at(-1)!;
    return [out.flatMap((e) => (e.type === "text" ? [e.text] : [])), end.type === "end" && end.costUsd];
  };
  assert.deepEqual(await go(false, false), [["heard: are you there?", "it is done"], 3]);
  // a program it put there itself, or rest, ends the wake as ever
  assert.deepEqual(await go(true, false), [[], 1]);
  assert.deepEqual(await go(false, true), [[], 1]);
});
