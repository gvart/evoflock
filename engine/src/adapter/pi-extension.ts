// Loaded by Pi: after each tool call, adds what is waiting to the result, so the model reads it mid-wake.
import path from "node:path";
import { WAKE_INBOX_FILE, deliver, nudge } from "../nudge.ts";

type ToolResult = { content: object[] };
type Pi = { on(event: "tool_result", fn: (e: ToolResult) => ToolResult | undefined): void };

export default function (pi: Pi): void {
  pi.on("tool_result", (e) => {
    const file = process.env.CREATURE_WAKE_END;
    if (!file) return;
    const said = [deliver(path.join(path.dirname(file), WAKE_INBOX_FILE)), nudge(file, Date.now())].filter(Boolean);
    if (said.length > 0) return { content: [...e.content, { type: "text", text: said.join("\n\n") }] };
  });
}
