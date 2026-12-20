// Reality probe: one short headless `claude -p` call, prints facts the engine depends on.
// Never prints the OAuth token (only whether it is set).
import { spawn, execFileSync } from "node:child_process";

const prompt =
  "Run these three commands as three separate Bash tool calls, one after another: `echo one`, `echo two`, `echo three`. Then reply with the single word done.";

const env = { ...process.env };
delete env.ANTHROPIC_API_KEY;
const tokenSet = Boolean(env.CLAUDE_CODE_OAUTH_TOKEN);

const child = spawn(
  "claude",
  [
    "-p", prompt,
    "--model", "haiku",
    "--allowedTools", "Bash",
    "--output-format", "stream-json",
    "--verbose",
    "--no-session-persistence",
    "--setting-sources", "",
    "--strict-mcp-config",
  ],
  { env, stdio: ["ignore", "pipe", "pipe"] },
);

let peakKb = 0;
const sampler = setInterval(() => {
  try {
    const out = execFileSync("ps", ["-o", "rss=", "-p", String(child.pid)], { encoding: "utf8" });
    peakKb = Math.max(peakKb, Number(out.trim()) || 0);
  } catch {}
}, 200);

const counts = new Map<string, number>();
const windows: unknown[] = [];
let thinkingBlocks = 0;
let thinkingWithText = 0;
let cost: unknown;
let buf = "";
let stderr = "";

function handle(line: string) {
  if (!line.trim()) return;
  let ev: any;
  try { ev = JSON.parse(line); } catch { return; }
  const key = ev.subtype ? `${ev.type}/${ev.subtype}` : String(ev.type);
  counts.set(key, (counts.get(key) ?? 0) + 1);
  if (ev.type === "rate_limit_event") windows.push(ev.rate_limit_info?.unifiedWindows);
  if (ev.type === "assistant") {
    for (const b of ev.message?.content ?? []) {
      if (b.type === "thinking") {
        thinkingBlocks++;
        if (typeof b.thinking === "string" && b.thinking.length > 0) thinkingWithText++;
      }
    }
  }
  if (ev.type === "result") cost = ev.total_cost_usd;
}

child.stdout.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    handle(buf.slice(0, i));
    buf = buf.slice(i + 1);
  }
});
child.stderr.on("data", (d) => (stderr += d));

child.on("close", (code) => {
  clearInterval(sampler);
  handle(buf);
  console.log("exit code:", code);
  console.log("event types:", Object.fromEntries(counts));
  console.log("rate_limit unifiedWindows:", JSON.stringify(windows, null, 2));
  console.log(`thinking blocks: ${thinkingBlocks}, with text: ${thinkingWithText}`);
  console.log("total_cost_usd:", cost);
  console.log("peak child RSS (MB):", (peakKb / 1024).toFixed(1));
  console.log("login via CLAUDE_CODE_OAUTH_TOKEN:", tokenSet ? "yes" : "no");
  if (stderr.trim()) console.log("stderr (first 500):", stderr.slice(0, 500));
});
