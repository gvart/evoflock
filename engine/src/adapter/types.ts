import type { Mind } from "../mind.ts";

// mind: what this wake or sleep thinks with; absent without a mind.json
export type WakeRequest = { kind: "wake" | "sleep"; wakeId: number; model: string; system: string; prompt: string; cwd: string; mind?: Mind; /** what its person wrote meanwhile, taken by asking; for one that waits without calling a tool */ words?: () => string | null };
export type EndReason = "done" | "limit" | "auth" | "aborted" | "error";
/** helper: said or done by a subagent that it started. */
export type ModelEvent = { helper?: true } & (
  | { type: "text" | "thinking"; text: string }
  | { type: "tool_call"; id: string; name: string; input: unknown }
  | { type: "tool_result"; id: string; output: string; isError: boolean }
  | { type: "usage"; info: unknown }
  | { type: "other"; raw: unknown }
  | { type: "end"; reason: EndReason; costUsd: number; detail?: string }
);

// Always ends with exactly one 'end' event.
export interface ModelAdapter {
  run(req: WakeRequest, signal: AbortSignal): AsyncIterable<ModelEvent>;
}
