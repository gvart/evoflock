import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import type { Socket } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { piTools } from "../bounds.ts";
import type { Bounds } from "../bounds.ts";
import type { EndReason, ModelAdapter, ModelEvent, WakeRequest } from "./types.ts";

const KILL_AFTER_MS = 10_000;
const CLOSE_WITHIN_MS = 1000;
const MAX_CLOSE_TRIES = 10;
const MAX_TOKENS = 16_000; // the longest answer: what a call with a limit in money may have
const EXTENSION = path.join(import.meta.dirname, "pi-extension.ts");
const WEBTOOLS = path.join(import.meta.dirname, "..", "webtools.ts");

// how Pi calls the ways a model is spoken to
const APIS = { chat: "openai-completions", responses: "openai-responses", gemini: "google-generative-ai" };

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);

// Pi takes a path as the model wrote it, from the working folder, the home (~) or as file://. Claude Code
// names the whole path, and so does this.
function wholePath(p: unknown, cwd: string): unknown {
  if (typeof p !== "string") return p;
  try {
    return p.startsWith("file://") ? fileURLToPath(p) : path.resolve(cwd, p.replace(/^~(?=\/|$)/, () => os.homedir()));
  } catch {
    return p; // no path at all: the call fails too
  }
}

const only = (args: Record<string, unknown>, ...keys: string[]) => Object.fromEntries(keys.filter((k) => k in args).map((k) => [k, args[k]]));

// the forms Pi takes an edit in: a list, a list or one edit as JSON text, one edit, and the texts beside it
function editsOf(args: Record<string, unknown>): { oldText: unknown; newText: unknown }[] | null {
  const one = (v: unknown) => isObj(v) && typeof v.oldText === "string" && typeof v.newText === "string";
  let edits = args.edits;
  if (typeof edits === "string") {
    try {
      const parsed: unknown = JSON.parse(edits);
      if (Array.isArray(parsed) || one(parsed)) edits = parsed;
    } catch {}
  }
  const beside = one(args); // with these, anything but a list or one whole edit is dropped
  const list: unknown[] = Array.isArray(edits) ? [...edits] : one(edits) || (isObj(edits) && !beside) ? [edits] : [];
  if (beside) list.push({ oldText: args.oldText, newText: args.newText });
  const text = (v: unknown) => v !== undefined && (v === null || typeof v !== "object"); // Pi makes a text of a number too
  return list.length > 0 && list.every((e) => isObj(e) && text(e.oldText) && text(e.newText)) ? (list as { oldText: unknown; newText: unknown }[]) : null;
}

// the built-in tools take Claude Code's names and inputs, so a wake reads the same whatever it thinks with.
// Only the tool's own inputs are told: Pi ignores any other, and one named file_path would pass for the file it used.
function toolCall(name: string, args: unknown, cwd: string): { name: string; input: unknown } {
  if (!isObj(args)) return { name, input: args };
  if (name === "bash") return { name: "Bash", input: only(args, "command", "timeout") };
  const file_path = wholePath(args.path, cwd);
  if (name === "read") return { name: "Read", input: { file_path, ...only(args, "offset", "limit") } };
  if (name === "write") return { name: "Write", input: { file_path, ...only(args, "content") } };
  if (name === "edit") {
    const edits = editsOf(args);
    if (!edits) return { name: "Edit", input: { file_path, ...only(args, "edits", "oldText", "newText") } };
    const joined = (key: "oldText" | "newText") => edits.map((e) => String(e[key])).join("\n\n");
    return { name: "Edit", input: { file_path, old_string: joined("oldText"), new_string: joined("newText") } };
  }
  return { name, input: args };
}

const resultText = (content: unknown): string =>
  Array.isArray(content) ? content.flatMap((p) => (isObj(p) && typeof p.text === "string" ? [p.text] : [])).join("\n") : "";

// Pi answers a call it rejects with the arguments it got, and what the JSON parser says can quote them too.
// They may hold a secret, which is kept out of the journal only in the tool call itself.
const withoutArguments = (error: string): string =>
  error.replace(/^(Invalid arguments for tool "[^"]*"):.*/s, "$1").replace(/\s*Received arguments:.*/s, "");

// Pi tells each step several times. These repeat what another event says in full.
const REPEATS = new Set([
  "message_start", "message_update", "tool_execution_start", "tool_execution_update",
  "turn_start", "turn_end", "agent_start", "agent_end", "agent_settled",
]);

export function translatePi(ev: Record<string, unknown>, cwd: string): ModelEvent[] {
  if (REPEATS.has(String(ev.type))) return [];
  if (ev.type === "tool_execution_end") {
    const output = resultText(isObj(ev.result) ? ev.result.content : null);
    const isError = ev.isError === true;
    return [{ type: "tool_result", id: String(ev.toolCallId), output: isError ? withoutArguments(output) : output, isError }];
  }
  if (ev.type === "compaction_end") {
    const { result: _, ...raw } = ev; // a summary of all that was said, secrets too
    return [{ type: "other", raw }];
  }
  if (ev.type !== "message_end") return [{ type: "other", raw: ev }];
  const m = ev.message;
  if (!isObj(m) || m.role !== "assistant" || !Array.isArray(m.content)) return [];
  // it broke off: its tool calls never ran, and Pi may ask for the whole answer again
  if (m.stopReason === "error" || m.stopReason === "aborted") return [];
  return m.content.filter(isObj).map((b): ModelEvent => {
    if (b.type === "text") return { type: "text", text: String(b.text ?? "") };
    if (b.type === "thinking") return { type: "thinking", text: String(b.thinking ?? "") };
    if (b.type === "toolCall") return { type: "tool_call", id: String(b.id), ...toolCall(String(b.name), b.arguments, cwd) };
    return { type: "other", raw: b };
  });
}

// the status an error text of Pi starts with, in each of its ways: "402 …", "mind API error (402): …" and Google's JSON
function statusIn(detail: string): string | undefined {
  const plain = /^(?:mind API error \()?(\d{3})\b/.exec(detail)?.[1];
  if (plain || !detail.startsWith("{")) return plain;
  try {
    const { error } = JSON.parse(detail);
    return isObj(error) && Number.isInteger(error.code) ? String(error.code) : undefined;
  } catch {
    return undefined;
  }
}

// the exit code says nothing: Pi exits with 0 after a model error too
function endFrom(last: Record<string, any>, exit: string): Extract<ModelEvent, { type: "end" }> {
  if (last.stopReason === "stop" || last.stopReason === "length") return { type: "end", reason: "done", costUsd: 0 };
  const detail = String(last.errorMessage ?? `stopped before an answer (${last.stopReason}), ${exit}`);
  const status = statusIn(detail);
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

// Pi keeps code that it made ready in /tmp and runs it from there the next time: whoever writes files there writes programs.
const NO_CACHE = { JITI_FS_CACHE: "false", NODE_DISABLE_COMPILE_CACHE: "1" };
// For one that may start no program: in each of these a value can be a command, and Pi may read them again during a wake. Its
// tool that writes files cannot change them then.
function seal(dir: string): void {
  for (const f of ["auth.json", "mcp-auth.json"]) writeConfig(dir, f, {});
  for (const f of fs.readdirSync(dir)) fs.chmodSync(path.join(dir, f), 0o400);
}

// Each command Pi starts is a process group of its own, which outlives a SIGKILL to Pi. So Pi is halted
// first, to start nothing new, then the group of each of its descendants goes, then Pi.
// Returns what went wrong, if the descendants could not be found.
function killTree(pid: number): string {
  const signal = (p: number, s: NodeJS.Signals) => {
    try {
      process.kill(p, s);
    } catch {}
  };
  signal(pid, "SIGSTOP");
  let problem = "";
  let rows: number[][] = [];
  try {
    rows = execFileSync("ps", ["-A", "-o", "pid=,ppid=,pgid="], { encoding: "utf8" }).trim().split("\n").map((l) => l.trim().split(/\s+/).map(Number));
  } catch (e) {
    problem = `could not list the processes it started, some may still run: ${e instanceof Error ? e.message : String(e)}`;
  }
  const ownGroup = rows.find((r) => r[0] === process.pid)?.[2];
  const family = [pid];
  for (const parent of family) for (const [p, pp] of rows) if (pp === parent) family.push(p);
  for (const [p, , group] of rows) {
    if (p === pid || !family.includes(p)) continue;
    // Pi itself runs in our group: never signal that one
    signal(ownGroup === undefined || group === ownGroup ? p : -group, "SIGKILL");
  }
  signal(pid, "SIGKILL");
  return problem;
}

export function piAdapter(opts: {
  bin: string;
  url: string; // ends in /v1
  token: string;
  format?: keyof typeof APIS; // absent is chat
  thinks?: boolean;
  contextWindow(): number;
  mcpServers(wakeId: number): Record<string, object>;
  wakeEndFile: string;
  bounds?: Bounds; // what it may use; all without
  env: NodeJS.ProcessEnv;
}): ModelAdapter {
  // the token is in Pi's environment, so a tool can print it and a server can echo it
  const scrub = (s: string) => (opts.token ? s.replaceAll(opts.token, "[secret]") : s);

  function configure(dir: string, req: WakeRequest): void {
    const format = opts.format ?? "chat";
    // without it no thoughts are asked for, and then none can be given back for the next step
    const reasoning = opts.thinks && format !== "chat" ? { reasoning: true } : {};
    writeConfig(dir, "models.json", {
      providers: {
        mind: { baseUrl: opts.url, api: APIS[format], apiKey: "$MIND_TOKEN", models: [{ id: req.model, contextWindow: opts.contextWindow(), maxTokens: MAX_TOKENS, ...reasoning }] },
      },
    });
    const quarter = Math.floor(opts.contextWindow() / 4);
    writeConfig(dir, "settings.json", {
      // when to shorten a long wake, and how much to keep: Pi's own numbers do not fit a small window.
      // Pi also keeps 4096 free itself, so without them no room for an answer would be left
      compaction: { reserveTokens: Math.min(16_384, 4096 + quarter), keepRecentTokens: Math.min(20_000, quarter) },
      httpIdleTimeoutMs: "disabled", // a slow model may be silent for long; the wake's own end is the limit
      cacheWarming: "off", // no call that nobody asked for
    });
    if (req.kind === "sleep") return;
    const servers: Record<string, any> = { ...opts.mcpServers(req.wakeId), ...(opts.bounds?.internet === false ? {} : { web: { command: process.execPath, args: [WEBTOOLS] } }) };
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
      ...(req.kind === "sleep" ? ["--no-tools", "--no-mcp"] : ["-e", "builtin:mcp", "-e", EXTENSION, ...(opts.bounds ? piTools(opts.bounds) : [])]),
    ];
    const env = { ...opts.env, MIND_TOKEN: opts.token, CREATURE_WAKE_END: opts.wakeEndFile, ...(opts.bounds?.commands === false ? NO_CACHE : {}) };
    const child = spawn(opts.bin, args, { cwd: req.cwd, env, stdio: ["pipe", "pipe", "pipe"] });

    const reader = { busy: false };
    let spawnError: Error | null = null;
    let exited = false;
    let aborted = false;
    let stderr = "";
    let problem = "";
    let killTimer: NodeJS.Timeout | undefined;
    let settleTimer: NodeJS.Timeout | undefined;
    const ended = new Promise<string>((resolve) => {
      let how = "";
      // from here on its pid may belong to another process: nothing signals it again
      const gone = () => {
        exited = true;
        clearTimeout(killTimer);
        clearTimeout(settleTimer);
      };
      child.once("error", (e) => {
        spawnError = e;
        gone();
        resolve(e.message);
      });
      child.once("exit", (code, signal) => {
        gone();
        how = `exited with ${code === null ? signal : `code ${code}`}`;
        // a process it left behind can hold its output open: it is closed once nothing came for a while and
        // all that came was read. After a stall what Pi wrote may still wait in the pipe, so the check comes
        // one turn after the timer, when that was taken in. One that keeps writing is given ten tries, not
        // counting those at which our reader is still busy with what came before.
        const out = child.stdout as Socket;
        let t: NodeJS.Timeout;
        let tries = 0;
        const closeWhenQuiet = () => {
          const had = out.bytesRead;
          t = setTimeout(() => setImmediate(() => {
            if (!reader.busy) tries++;
            if (!aborted && !out.destroyed && tries < MAX_CLOSE_TRIES && (out.bytesRead > had || out.readableLength > 0)) return closeWhenQuiet();
            out.destroy();
            child.stderr.destroy();
          }), CLOSE_WITHIN_MS);
        };
        closeWhenQuiet();
        child.once("close", () => clearTimeout(t));
      });
      child.once("close", () => resolve(how));
    });
    child.stderr.setEncoding("utf8").on("data", (d) => {
      stderr = scrub(stderr + d).slice(-2000);
    });
    child.stdin.on("error", () => {});
    const stop = () => {
      if (exited || killTimer) return;
      child.kill("SIGTERM");
      killTimer = setTimeout(() => (problem = killTree(child.pid!)), KILL_AFTER_MS);
    };
    const onAbort = () => {
      aborted = true;
      stop();
    };
    signal.addEventListener("abort", onAbort, { once: true });
    child.stdin.end(req.prompt);

    let last: Record<string, any> | null = null; // the newest assistant message, once it is finished
    try {
      for await (const line of lines(child.stdout, reader)) {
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
        yield* translatePi(ev, req.cwd);
        if (ev.type === "agent_settled") {
          // nothing more comes; it exits by itself, unless something holds it
          settleTimer = setTimeout(stop, KILL_AFTER_MS);
          break;
        }
      }
      const how = await ended;
      if (aborted) return { type: "end", reason: "aborted", costUsd: 0, ...(problem && { detail: problem }) };
      const exit = [how, stderr.trim()].filter(Boolean).join(": ");
      const end = last ? endFrom(last, exit) : { type: "end" as const, reason: "error" as const, costUsd: 0, detail: spawnError ? how : `stopped before an answer, ${exit}` };
      return problem ? { ...end, detail: [end.detail, problem].filter(Boolean).join("; ") } : end;
    } finally {
      signal.removeEventListener("abort", onAbort);
      stop();
      await ended;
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
        if (opts.bounds?.commands === false) seal(dir);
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
// `reader` is busy while a line is out and the next was not asked for.
async function* lines(stream: NodeJS.ReadableStream, reader: { busy: boolean }): AsyncGenerator<string> {
  let rest = "";
  try {
    for await (const chunk of stream.setEncoding("utf8")) {
      const parts = (chunk as string).split("\n");
      parts[0] = rest + parts[0];
      rest = parts.pop()!;
      for (const line of parts) {
        reader.busy = true;
        yield line;
        reader.busy = false;
      }
    }
  } catch (e) {
    // closed from our side, after Pi was gone
    if ((e as NodeJS.ErrnoException).code !== "ERR_STREAM_PREMATURE_CLOSE") throw e;
  }
}
