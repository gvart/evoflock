import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { claudeAdapter } from "../src/adapter/claude.ts";
import { gatewayEnv } from "../src/adapter/gateway.ts";
import type { ModelEvent } from "../src/adapter/types.ts";
import type { Mind } from "../src/mind.ts";
import { signature, startFakeProvider } from "./fixtures/fake-providers.mjs";

const mind = (over: Partial<Mind> = {}): Mind => ({ via: "relay", name: "claude-sonnet-5-6", model: "claude-sonnet-5-6", deep: null, contextWindow: 64_000, limit: { kind: "money" }, format: "messages", ...over });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "gateway-"));
const real = { skip: process.env.CLAUDE_REAL_BIN ? false : "needs the real program: set CLAUDE_REAL_BIN to claude 2.1.357" };

test("its environment: one address, one model for every name, and nothing of a login it had", () => {
  const env = gatewayEnv({ PATH: "/bin", HOME: "/h", BOARD_TOKEN: "b", MIND_URL: "m", MIND_TOKEN: "m", ANTHROPIC_API_KEY: "sk-ant-a", CLAUDE_CODE_OAUTH_TOKEN: "c", CLAUDE_BIN: "c" }, "http://10.0.0.1:7700/v1", "tok-1", mind(), "/data/claude");
  assert.deepEqual(env, {
    PATH: "/bin", HOME: "/h", ANTHROPIC_BASE_URL: "http://10.0.0.1:7700", ANTHROPIC_AUTH_TOKEN: "tok-1", CLAUDE_CONFIG_DIR: "/data/claude",
    ANTHROPIC_DEFAULT_HAIKU_MODEL: "claude-sonnet-5-6", ANTHROPIC_DEFAULT_SONNET_MODEL: "claude-sonnet-5-6", ANTHROPIC_DEFAULT_OPUS_MODEL: "claude-sonnet-5-6", ANTHROPIC_DEFAULT_FABLE_MODEL: "claude-sonnet-5-6",
    CLAUDE_CODE_AUTO_COMPACT_WINDOW: "100000", CLAUDE_CODE_MAX_OUTPUT_TOKENS: "16000", FORCE_PROMPT_CACHING_5M: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  });
  assert.equal(gatewayEnv({}, "u", "t", mind({ contextWindow: 200_000 }), "/d").CLAUDE_CODE_AUTO_COMPACT_WINDOW, "200000");
});

const RESULT = JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "ok", total_cost_usd: 0 });
/** One wake of the engine itself, with a stand-in for Claude Code: how that was started. */
async function wake(t: { after(fn: () => Promise<void>): void }, port: number, m: Mind | null, more: Record<string, string>) {
  const dir = tmp(), home = tmp(), dump = path.join(dir, "dump.json");
  fs.mkdirSync(path.join(dir, "control"), { recursive: true });
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ homeDir: home, faceDir: path.join(home, "face"), accountsFile: path.join(home, "accounts.json"), facePort: port, timeZone: "UTC" }));
  if (m) fs.writeFileSync(path.join(dir, "control", "mind.json"), JSON.stringify(m));
  const env = { PATH: process.env.PATH, HOME: home, CREATURE_DATA: dir, CLAUDE_BIN: path.join(import.meta.dirname, "fixtures", "fake-claude.mjs"), PI_BIN: "/nonexistent", FAKE_CLAUDE_JSONL: RESULT, FAKE_CLAUDE_DUMP: dump, ...more };
  const engine = spawn(process.execPath, [path.join(import.meta.dirname, "..", "src", "main.ts")], { env, stdio: "ignore" });
  const gone = new Promise((r) => engine.once("exit", r));
  t.after(async () => {
    engine.kill("SIGTERM");
    await gone;
  });
  const read = () => {
    try {
      return JSON.parse(fs.readFileSync(dump, "utf8"));
    } catch {
      return null;
    }
  };
  for (let i = 0; i < 200 && !read(); i++) await new Promise((r) => setTimeout(r, 50));
  const d = read();
  assert.ok(d, "it was started");
  return { d, dir, home, settings: JSON.parse(d.args[d.args.indexOf("--settings") + 1]) };
}

test("the engine starts Claude Code for such a mind, without a search that costs extra and with no key anywhere", async (t) => {
  const { d, dir, settings } = await wake(t, 27_000 + (process.pid % 5000), mind({ limit: { kind: "time", minutesPerDay: 60 } }), { MIND_URL: "http://127.0.0.1:9/v1", MIND_TOKEN: "tok-1", ANTHROPIC_API_KEY: "sk-ant-SENTINEL", CLAUDE_CODE_OAUTH_TOKEN: "SENTINEL" });
  assert.equal(d.args[d.args.indexOf("--model") + 1], "claude-sonnet-5-6");
  assert.deepEqual([d.env.ANTHROPIC_BASE_URL, d.env.ANTHROPIC_AUTH_TOKEN, d.env.CLAUDE_CONFIG_DIR], ["http://127.0.0.1:9", "tok-1", path.join(dir, "claude")]);
  assert.deepEqual(settings.permissions, { deny: ["WebSearch"] });
  assert.equal(settings.hooks.PostToolUse.length, 1);
  assert.deepEqual(settings.attribution, { commit: "", pr: "" });
  assert.doesNotMatch(JSON.stringify(d), /SENTINEL/);
});

test("a creature with a login of its own is started as before", async (t) => {
  const { d, settings } = await wake(t, 32_000 + (process.pid % 5000), null, { CLAUDE_CODE_OAUTH_TOKEN: "login", MIND_URL: "http://127.0.0.1:9/v1", MIND_TOKEN: "tok-1" });
  assert.deepEqual(Object.keys(settings), ["hooks", "attribution", "includeCoAuthoredBy"]);
  assert.deepEqual([settings.attribution, settings.includeCoAuthoredBy], [{ commit: "", pr: "" }, false], "it names itself in no commit");
  assert.equal(d.env.CLAUDE_CODE_OAUTH_TOKEN, "login");
  assert.deepEqual(Object.keys(d.env).filter((k) => /^(ANTHROPIC_|MIND_|CLAUDE_CONFIG|FORCE_)/.test(k)), []);
});

test("real: a wake with a tool: every call has the one model and a cap of 16,000, a thought comes back unchanged; no money is a limit after one try", real, async (t) => {
  const run = async (script: Parameters<typeof startFakeProvider>[1]) => {
    const fake = await startFakeProvider("messages", script), dir = tmp();
    t.after(() => fake.close());
    const env = gatewayEnv({ PATH: process.env.PATH, HOME: dir, HTTPS_PROXY: "http://127.0.0.1:9", NO_PROXY: "127.0.0.1" }, `${fake.url}/v1`, "tok-1", mind(), path.join(dir, "claude"));
    const a = claudeAdapter({ bin: process.env.CLAUDE_REAL_BIN!, env, mcpConfig: () => ({ mcpServers: {} }), settings: () => ({ permissions: { deny: ["WebSearch"] } }) });
    const events: ModelEvent[] = [];
    for await (const e of a.run({ kind: "wake", wakeId: 1, model: "claude-sonnet-5-6", system: "you are", prompt: "hello", cwd: dir }, AbortSignal.timeout(60_000))) events.push(e);
    const end = events.at(-1)!;
    assert.equal(end.type, "end");
    return { fake, end: end as Extract<ModelEvent, { type: "end" }> };
  };
  const { fake, end } = await run([{ thinking: "hm", tool: { name: "Bash", args: { command: "echo hello", description: "x" } } }, { text: "Done." }]);
  assert.equal(end.reason, "done");
  assert.equal(fake.requests.length, 2);
  for (const { body, path: p } of fake.requests) {
    assert.deepEqual([p, body.model, body.max_tokens], ["/v1/messages?beta=true", "claude-sonnet-5-6", 16_000]);
    assert.deepEqual(body.tools.filter((x: { type?: string; name: string }) => (x.type && x.type !== "custom") || x.name === "WebSearch"), []);
    assert.doesNotMatch(JSON.stringify(body), /"ttl":"1h"/);
  }
  assert.ok(JSON.stringify(fake.requests[1]!.body).includes(signature(1)));
  const used = await run([{ status: 429, headers: { "x-should-retry": "false" }, body: { type: "error", error: { type: "rate_limit_error", message: "The money for today is used up. More comes at midnight." } } }]);
  assert.deepEqual([used.end.reason, used.fake.requests.length], ["limit", 1]);
  assert.match(used.end.detail!, /used up/);
});
