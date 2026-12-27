import { spawn } from "node:child_process";
import readline from "node:readline";
import type { EndReason, ModelAdapter, ModelEvent, WakeRequest } from "./types.ts";

const KILL_AFTER_MS = 10_000;

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);

function resultText(c: unknown): string {
  if (typeof c === "string") return c;
  if (Array.isArray(c)) return c.map((p) => (isObj(p) && typeof p.text === "string" ? p.text : "")).join("");
  return "";
}

function translate(ev: Record<string, any>): ModelEvent[] {
  const content = ev.message?.content;
  // written by the program itself, such as "API Error: Connection refused": the model did not speak
  if (ev.type === "assistant" && ev.message?.model === "<synthetic>") return [{ type: "other", raw: ev }];
  if (ev.type === "assistant" && Array.isArray(content)) {
    const out: ModelEvent[] = [];
    for (const b of content) {
      if (!isObj(b)) continue;
      if (b.type === "text") out.push({ type: "text", text: String(b.text ?? "") });
      else if (b.type === "thinking") out.push({ type: "thinking", text: String(b.thinking ?? "") });
      else if (b.type === "tool_use") out.push({ type: "tool_call", id: String(b.id), name: String(b.name), input: b.input });
      else out.push({ type: "other", raw: b });
    }
    return out;
  }
  if (ev.type === "user" && Array.isArray(content)) {
    const out: ModelEvent[] = [];
    for (const b of content) {
      if (isObj(b) && b.type === "tool_result") {
        out.push({ type: "tool_result", id: String(b.tool_use_id), output: resultText(b.content), isError: b.is_error === true });
      }
    }
    return out.length > 0 ? out : [{ type: "other", raw: ev }];
  }
  if (ev.type === "rate_limit_event") return [{ type: "usage", info: ev.rate_limit_info }];
  return [{ type: "other", raw: ev }];
}

function endFromResult(ev: Record<string, any>): ModelEvent {
  const costUsd = typeof ev.total_cost_usd === "number" ? ev.total_cost_usd : 0;
  if (ev.is_error !== true) return { type: "end", reason: "done", costUsd };
  const status = ev.api_error_status;
  const detail = [resultText(ev.result), Array.isArray(ev.errors) ? ev.errors.join("; ") : ""].filter(Boolean).join(" ") || String(ev.subtype ?? "error");
  let reason: EndReason = "error";
  if (status === 429 || /usage limit|rate limit|limit reached/i.test(detail)) reason = "limit";
  // without any login it stops before it asks anyone, so there is no status
  else if (status === 401 || status === 403 || /^Not logged in\b/.test(detail)) reason = "auth";
  return { type: "end", reason, costUsd, detail };
}

export function claudeAdapter(opts: {
  bin: string;
  mcpConfig(wakeId: number): object;
  settings?(wakeId: number): object; // more settings for a wake, such as hooks
  env: NodeJS.ProcessEnv;
  tools?: string[]; // options that say which of its own tools a wake has; all of them without
}): ModelAdapter {
  return {
    async *run(req: WakeRequest, signal: AbortSignal): AsyncGenerator<ModelEvent> {
      if (signal.aborted) {
        yield { type: "end", reason: "aborted", costUsd: 0 };
        return;
      }
      const env = { ...opts.env };
      // a subscription token wins; an API key is used only when it is the one way in
      if (env.CLAUDE_CODE_OAUTH_TOKEN) delete env.ANTHROPIC_API_KEY;
      const args = [
        "-p", "--output-format", "stream-json", "--verbose", "--no-session-persistence",
        "--setting-sources", "", "--strict-mcp-config", "--dangerously-skip-permissions",
        "--model", req.model, "--system-prompt", req.system,
        // a sleep has no tools at all
        ...(req.kind === "sleep" ? ["--tools", ""] : ["--mcp-config", JSON.stringify(opts.mcpConfig(req.wakeId))]),
        ...(req.kind === "wake" ? (opts.tools ?? []) : []),
        ...(req.kind === "wake" && opts.settings ? ["--settings", JSON.stringify(opts.settings(req.wakeId))] : []),
      ];
      const child = spawn(opts.bin, args, { cwd: req.cwd, env, stdio: ["pipe", "pipe", "pipe"] });

      let spawnError: Error | null = null;
      let exited = false;
      let aborted = false;
      let stderr = "";
      let killTimer: NodeJS.Timeout | undefined;
      const exitCode = new Promise<number | null>((resolve) => {
        child.once("error", (e) => {
          spawnError = e;
          exited = true;
          resolve(null);
        });
        child.once("close", (code) => {
          exited = true;
          resolve(code);
        });
      });
      child.stderr.on("data", (d) => {
        stderr = (stderr + d).slice(-2000);
      });
      child.stdin.on("error", () => {});
      const stop = () => {
        if (exited) return;
        child.kill("SIGTERM");
        killTimer ??= setTimeout(() => {
          if (!exited) child.kill("SIGKILL");
        }, KILL_AFTER_MS);
        killTimer.unref();
      };
      const onAbort = () => {
        aborted = true;
        stop();
      };
      signal.addEventListener("abort", onAbort, { once: true });
      child.stdin.end(req.prompt);

      let end: ModelEvent | null = null;
      try {
        const rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
        for await (const line of rl) {
          if (!line.trim()) continue;
          let ev: unknown;
          try {
            ev = JSON.parse(line);
          } catch {
            yield { type: "other", raw: line };
            continue;
          }
          if (!isObj(ev)) {
            yield { type: "other", raw: ev };
            continue;
          }
          if (ev.type === "result") {
            end = endFromResult(ev);
            break;
          }
          for (const e of translate(ev)) yield e;
        }
        if (end) stop();
        const code = await exitCode;
        if (aborted) end = { type: "end", reason: "aborted", costUsd: 0 };
        else if (!end) {
          const why: string = spawnError ? (spawnError as Error).message : `exited with code ${code} before a result${stderr ? `: ${stderr.trim()}` : ""}`;
          end = { type: "end", reason: "error", costUsd: 0, detail: why };
        }
      } finally {
        signal.removeEventListener("abort", onAbort);
        stop(); // the SIGKILL timer is unref'd and stays armed until the child exits
      }
      yield end;
    },
  };
}
