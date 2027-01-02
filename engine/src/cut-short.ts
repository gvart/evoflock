import fs from "node:fs";
import path from "node:path";

/** What a wake did last before it was cut off, from the journal: whoever wakes after a power cut does not remember that a mail
 *  is out or a deploy is on its way, and would do it once more. */
const TAIL = 4 * 1024 * 1024, MOST = 8, LONG = 220, DAY = 86_400_000;
/** These only look. */
const LOOKS = /^(Read|Grep|Glob|LS|WebSearch|WebFetch|TodoWrite|ToolSearch|BashOutput|recall|rest|look|connection_guide|connection_answers)$|_look$|^(find|get|list|read|search)_/;
const bare = (name: string) => name.replace(/^mcp__[^_]+(?:_[^_]+)*__/, "");

/** The end of a file, in whole lines. */
function tail(file: string): string[] {
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, "r");
    const size = fs.fstatSync(fd).size, n = Math.min(size, TAIL), b = Buffer.alloc(n);
    fs.readSync(fd, b, 0, n, size - n);
    const lines = b.toString("utf8").split("\n");
    return n < size ? lines.slice(1) : lines;
  } catch {
    return [];
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/** undefined when it did nothing that could be done twice. `from`: when that wake began. */
export function cutShort(dataDir: string, wakeId: number, from: number, until: number): string | undefined {
  const acts: { id: string; name: string; input: string; how: "open" | "done" | "wrong" }[] = [];
  // a wake is never longer than a day: it stands in the file of the day it began, or of the next
  for (const at of [from, from + DAY]) {
    if (at - DAY > until) break;
    for (const line of tail(path.join(dataDir, "journal", `${new Date(at).toISOString().slice(0, 10)}.jsonl`))) {
      if (!line.includes('"model-tool_')) continue;
      try {
        const e = JSON.parse(line) as { wakeId: number; type: string; payload: { id: string; name: string; input: unknown; isError?: boolean; helper?: true } };
        if (e.wakeId !== wakeId) continue;
        if (e.type === "model-tool_call") acts.push({ id: e.payload.id, name: bare(e.payload.name), input: JSON.stringify(e.payload.input ?? {}), how: "open" });
        else if (e.type === "model-tool_result") {
          const a = acts.find((x) => x.id === e.payload.id && x.how === "open");
          if (a) a.how = e.payload.isError ? "wrong" : "done";
        }
      } catch { /* a line that was cut off too */ }
    }
  }
  const last = acts.filter((a) => !LOOKS.test(a.name)).slice(-MOST);
  if (!last.length) return undefined;
  const cut = (s: string) => (s.length > LONG ? `${s.slice(0, LONG)}…` : s), SAYS = { done: "answered", wrong: "went wrong", open: "no answer came: it may have been done, or not" };
  return `What you did last in it, the newest last. Look what came of it before you do any of it again:\n${last.map((a) => `- ${a.name} ${cut(a.input)}: ${SAYS[a.how]}`).join("\n")}`;
}
