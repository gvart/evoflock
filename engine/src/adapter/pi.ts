import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { EndReason, ModelAdapter, ModelEvent, WakeRequest } from "./types.ts";

const KILL_AFTER_MS = 10_000;
const EXTENSION = path.join(import.meta.dirname, "pi-extension.ts");
const WEBTOOLS = path.join(import.meta.dirname, "..", "webtools.ts");

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);

// the built-in tools take Claude Code's names and inputs, so a wake reads the same whatever it thinks with
function toolCall(name: string, args: unknown): { name: string; input: unknown } {
  if (!isObj(args)) return { name, input: args };
  if (name === "bash") return { name: "Bash", input: args };
  const { path: file_path, ...rest } = args;
  if (name === "read") return { name: "Read", input: { file_path, ...rest } };
  if (name === "write") return { name: "Write", input: { file_path, ...rest } };
  if (name === "edit") {
    const edits: any[] = Array.isArray(args.edits) ? args.edits : [args];
    const joined = (key: string) => edits.map((e) => String(e?.[key] ?? "")).join("\n\n");
    return { name: "Edit", input: { file_path, old_string: joined("oldText"), new_string: joined("newText") } };
  }
  return { name, input: args };
}

const resultText = (content: unknown): string =>
  Array.isArray(content) ? content.flatMap((p) => (isObj(p) && typeof p.text === "string" ? [p.text] : [])).join("\n") : "";

// Pi tells each step several times. These repeat what another event says in full.
const REPEATS = new Set([
  "message_start", "message_update", "tool_execution_start", "tool_execution_update",
  "turn_start", "turn_end", "agent_start", "agent_end", "agent_settled",
]);

export function translatePi(ev: Record<string, unknown>): ModelEvent[] {
  if (REPEATS.has(String(ev.type))) return [];
  if (ev.type === "tool_execution_end") {
    return [{ type: "tool_result", id: String(ev.toolCallId), output: resultText(isObj(ev.result) ? ev.result.content : null), isError: ev.isError === true }];
  }
  if (ev.type !== "message_end") return [{ type: "other", raw: ev }];
  const m = ev.message;
  if (!isObj(m) || m.role !== "assistant" || !Array.isArray(m.content)) return [];
  return m.content.filter(isObj).map((b): ModelEvent => {
    if (b.type === "text") return { type: "text", text: String(b.text ?? "") };
    if (b.type === "thinking") return { type: "thinking", text: String(b.thinking ?? "") };
    if (b.type === "toolCall") return { type: "tool_call", id: String(b.id), ...toolCall(String(b.name), b.arguments) };
    return { type: "other", raw: b };
  });
}

// the exit code says nothing: Pi exits with 0 after a model error too
function endFrom(last: Record<string, any>): ModelEvent {
  if (last.stopReason === "stop" || last.stopReason === "length") return { type: "end", reason: "done", costUsd: 0 };
  const detail = String(last.errorMessage ?? `stopped before an answer (${last.stopReason})`);
  const status = /^\d{3}\b/.exec(detail)?.[0];
  let reason: EndReason = "error";
  if (status === "402" || status === "429") reason = "limit";
  else if (status === "401" || status === "403") reason = "auth";
  return { type: "end", reason, costUsd: 0, detail };
}

// Pi reads $NAME in a value as a variable and a leading ! as a command
const literal = (v: string) => v.replaceAll("$", "$$$$").replace(/^!/, "$!");

function writeConfig(dir: string, file: string, content: object): void {
  fs.writeFileSync(path.join(dir, file), JSON.stringify(content), { mode: 0o600 });
}

// Each command Pi starts is a process group of its own, which outlives a SIGKILL to Pi. So Pi is halted
// first, to start nothing new, then the group of each of its descendants goes, then Pi.
function killTree(pid: number): void {
  const signal = (p: number, s: NodeJS.Signals) => {
    try {
      process.kill(p, s);
    } catch {}
  };
  signal(pid, "SIGSTOP");
  let rows: number[][] = [];
  try {
    rows = execFileSync("ps", ["-A", "-o", "pid=,ppid=,pgid="], { encoding: "utf8" }).trim().split("\n").map((l) => l.trim().split(/\s+/).map(Number));
  } catch {}
  const ownGroup = rows.find((r) => r[0] === process.pid)?.[2];
  const family = [pid];
  for (const parent of family) for (const [p, pp] of rows) if (pp === parent) family.push(p);
  for (const [p, , group] of rows) {
    if (p === pid || !family.includes(p)) continue;
    // Pi itself runs in our group: never signal that one
    signal(ownGroup === undefined || group === ownGroup ? p : -group, "SIGKILL");
  }
  signal(pid, "SIGKILL");
}

export function piAdapter(opts: {
  bin: string;
  url: string; // ends in /v1
  token: string;
  contextWindow(): number;
  mcpServers(wakeId: number): Record<string, object>;
  wakeEndFile: string;
  env: NodeJS.ProcessEnv;
}): ModelAdapter {
  // the token is in Pi's environment, so a tool can print it and a server can echo it
  const scrub = (s: string) => (opts.token ? s.replaceAll(opts.token, "[secret]") : s);

  function configure(dir: string, req: WakeRequest): void {
    writeConfig(dir, "models.json", {
      providers: {
        mind: { baseUrl: opts.url, api: "openai-completions", apiKey: "$MIND_TOKEN", models: [{ id: req.model, contextWindow: opts.contextWindow() }] },
      },
    });
    if (req.kind === "sleep") return;
    const servers: Record<string, any> = { ...opts.mcpServers(req.wakeId), web: { command: process.execPath, args: [WEBTOOLS] } };
    const mcpServers = Object.fromEntries(
      Object.entries(servers).map(([name, s]) => {
        const env = s.env && { env: Object.fromEntries(Object.entries(s.env).map(([k, v]) => [k, literal(String(v))])) };
        return [name, { ...s, ...env, exposure: "direct" }];
      }),
    );
    writeConfig(dir, "mcp.json", { autoEnableCodemode: false, mcpServers });
  }

  async function* think(req: WakeRequest, signal: AbortSignal, dir: string): AsyncGenerator<ModelEvent, ModelEvent> {
    const args = [
      "--mode", "json", "--agent-dir", dir, "--no-session", "--offline", "-nc", "-ns", "-np", "-na", "-ne",
      "--model", `mind/${req.model}`, "--system-prompt", req.system,
      // a sleep has no tools at all
      ...(req.kind === "sleep" ? ["--no-tools", "--no-mcp"] : ["-e", "builtin:mcp", "-e", EXTENSION]),
    ];
    const env = { ...opts.env, MIND_TOKEN: opts.token, CREATURE_WAKE_END: opts.wakeEndFile };
    const child = spawn(opts.bin, args, { cwd: req.cwd, env, stdio: ["pipe", "pipe", "pipe"] });

    let spawnError: Error | null = null;
    let exited = false;
    let aborted = false;
    let stderr = "";
    let killTimer: NodeJS.Timeout | undefined;
    let settleTimer: NodeJS.Timeout | undefined;
    const exitCode = new Promise<number | null>((resolve) => {
      const done = (code: number | null) => {
        exited = true;
        clearTimeout(killTimer);
        clearTimeout(settleTimer);
        resolve(code);
      };
      child.once("error", (e) => {
        spawnError = e;
        done(null);
      });
      child.once("close", done);
    });
    child.stderr.setEncoding("utf8").on("data", (d) => {
      stderr = scrub(stderr + d).slice(-2000);
    });
    child.stdin.on("error", () => {});
    const stop = () => {
      if (exited || killTimer) return;
      child.kill("SIGTERM");
      killTimer = setTimeout(() => killTree(child.pid!), KILL_AFTER_MS);
    };
    const onAbort = () => {
      aborted = true;
      stop();
    };
    signal.addEventListener("abort", onAbort, { once: true });
    child.stdin.end(req.prompt);

    let last: Record<string, any> | null = null; // the newest assistant message, once it is finished
    try {
      for await (const line of lines(child.stdout)) {
        if (!line.trim()) continue;
        let ev: unknown;
        try {
          ev = JSON.parse(scrub(line));
        } catch {
          yield { type: "other", raw: scrub(line) };
          continue;
        }
        if (!isObj(ev)) {
          yield { type: "other", raw: ev };
          continue;
        }
        if (isObj(ev.message) && ev.message.role === "assistant") {
          if (ev.type === "message_start") last = null;
          else if (ev.type === "message_end") last = ev.message;
        }
        yield* translatePi(ev);
        if (ev.type === "agent_settled") {
          // nothing more comes; it exits by itself, unless something holds it
          settleTimer = setTimeout(stop, KILL_AFTER_MS);
          break;
        }
      }
      const code = await exitCode;
      if (aborted) return { type: "end", reason: "aborted", costUsd: 0 };
      if (last) return endFrom(last);
      const why: string = spawnError ? (spawnError as Error).message : `exited with code ${code} before an answer${stderr ? `: ${stderr.trim()}` : ""}`;
      return { type: "end", reason: "error", costUsd: 0, detail: why };
    } finally {
      signal.removeEventListener("abort", onAbort);
      stop();
      await exitCode;
    }
  }

  return {
    async *run(req: WakeRequest, signal: AbortSignal): AsyncGenerator<ModelEvent> {
      if (signal.aborted) {
        yield { type: "end", reason: "aborted", costUsd: 0 };
        return;
      }
      let dir: string | null = null;
      let end: ModelEvent;
      try {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), "mind-")); // mode 0700
        configure(dir, req);
        end = yield* think(req, signal, dir);
      } catch (e) {
        end = { type: "end", reason: "error", costUsd: 0, detail: scrub(e instanceof Error ? e.message : String(e)) };
      } finally {
        if (dir) fs.rmSync(dir, { recursive: true, force: true });
      }
      yield end;
    },
  };
}

// readline also splits on the unicode line separators, which are allowed inside a JSON string.
// A last line without its end was cut off, and could show half of a secret: it is dropped.
async function* lines(stream: NodeJS.ReadableStream): AsyncGenerator<string> {
  let rest = "";
  for await (const chunk of stream.setEncoding("utf8")) {
    const parts = (chunk as string).split("\n");
    parts[0] = rest + parts[0];
    rest = parts.pop()!;
    yield* parts;
  }
}
