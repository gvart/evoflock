#!/usr/bin/env node
// Stand-in for the claude binary. Replays FAKE_CLAUDE_JSONL, optionally hangs or crashes.
import fs from "node:fs";
let stdin = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => (stdin += d));
process.stdin.on("end", () => {
  if (process.env.FAKE_CLAUDE_DUMP) {
    fs.writeFileSync(
      process.env.FAKE_CLAUDE_DUMP,
      JSON.stringify({ args: process.argv.slice(2), env: process.env, stdin, cwd: process.cwd() }),
    );
  }
  if (process.env.FAKE_CLAUDE_JSONL) process.stdout.write(process.env.FAKE_CLAUDE_JSONL + "\n");
  if (process.env.FAKE_CLAUDE_HANG) {
    setInterval(() => {}, 1000);
    return;
  }
  process.exit(Number(process.env.FAKE_CLAUDE_EXIT ?? 0));
});
