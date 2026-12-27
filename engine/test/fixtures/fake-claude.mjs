#!/usr/bin/env node
// Stand-in for the claude binary. Replays FAKE_CLAUDE_JSONL, optionally hangs or crashes.
import fs from "node:fs";
let stdin = "";
process.stdin.setEncoding("utf8");
// with its input as JSON lines it begins at the first one, as the real one does: that input stays open
const lines = process.argv.includes("--input-format");
let begun = false;
process.stdin.on("data", (d) => {
  stdin += d;
  if (!lines || begun || !stdin.includes("\n")) return;
  stdin = JSON.parse(stdin.split("\n")[0]).message.content;
  begin();
});
process.stdin.on("end", () => lines || begin());
function begin() {
  begun = true;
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
}
