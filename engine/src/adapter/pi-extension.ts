// Loaded by Pi: after each tool call, adds what is waiting to the result, so the model reads it mid-wake.
// And it lets a model call a tool of a server by its short name, as the texts it reads call them ("call rest"): to a name
// it does not have, Pi only answers that the tool was not found.
import path from "node:path";
import { WAKE_INBOX_FILE, deliver, nudge } from "../nudge.ts";

type ToolResult = { content: object[] };
type Message = { role: string; content: unknown };
type Pi = {
  on(event: "tool_result", fn: (e: ToolResult) => ToolResult | undefined): void;
  on(event: "message_end", fn: (e: { message: Message }) => { message: Message } | undefined): void;
  getActiveTools(): string[];
};

/** The whole name of the tool `name` is short for; `name` itself when there is such a tool, or not exactly one. */
export function wholeName(name: string, tools: string[]): string {
  if (tools.includes(name)) return name;
  const those = tools.filter((t) => t.replace(/^mcp__[^_]+__/, "") === name);
  return those.length === 1 ? those[0]! : name;
}

export default function (pi: Pi): void {
  // before its tools run, and before the message is told or kept
  pi.on("message_end", ({ message }) => {
    if (message.role !== "assistant" || !Array.isArray(message.content)) return;
    const tools = pi.getActiveTools();
    return { message: { ...message, content: message.content.map((b) => (b?.type === "toolCall" ? { ...b, name: wholeName(String(b.name), tools) } : b)) } };
  });
  pi.on("tool_result", (e) => {
    const file = process.env.CREATURE_WAKE_END;
    if (!file) return;
    const said = [deliver(path.join(path.dirname(file), WAKE_INBOX_FILE)), nudge(file, Date.now())].filter(Boolean);
    if (said.length > 0) return { content: [...e.content, { type: "text", text: said.join("\n\n") }] };
  });
}
