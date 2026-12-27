import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { Brain } from "./brain.ts";

// Agents here that come only for a task: whoever may call one gives it the task, goes on, and is told what came of it.
// Without anybody to call it is told nothing of this and has no tool for it.
const TOLD_MS = 3_000;
const ACT_MS = 30_000;
const MAX_SHOWN = 10;

type Task = { task: number; who: string | null; asked: string; /** what came of it */ text: string; state: string; files: { id: string; name: string }[] };
export type MyCalls = { agents: { id: number; name: string | null; can: string[] }[]; tasks: Task[] };
export type CallClient = {
  /** null when there is nobody to call; undefined when that cannot be asked: a wake never waits on it */
  mine(): Promise<MyCalls | null | undefined>;
  /** throws when it cannot be asked */
  read(): Promise<MyCalls>;
  call(a: { who: string | number; text: string; files?: string[] }): Promise<{ task: number }>;
};
/** state: "1" while there is somebody it can call, or a task it gave */
export const CALLS_KEY = "calls";

const isMine = (v: any): v is MyCalls =>
  Array.isArray(v?.agents) && v.agents.every((a: any) => typeof a?.id === "number" && Array.isArray(a.can)) && Array.isArray(v.tasks) && v.tasks.every((t: any) => typeof t?.task === "number" && typeof t.asked === "string" && typeof t.state === "string");

export function callsFrom(url: string | undefined, token: string | undefined): CallClient | null {
  if (!url || !token) return null;
  const ask = async (p: string, ms: number, body?: unknown): Promise<any> => {
    const r = await fetch(`${url}/job/${p}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(ms),
    });
    const v: any = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(typeof v?.error === "string" ? v.error : `no answer (${r.status})`), { status: r.status });
    return v;
  };
  const read = async (): Promise<MyCalls> => {
    const v = await ask("agents", TOLD_MS);
    if (!isMine(v)) throw new Error("the answer could not be read");
    return v;
  };
  return {
    read,
    async mine() {
      try {
        return await read();
      } catch (e) {
        // nobody, or a host from before there were any
        return (e as { status?: number }).status === 404 ? null : undefined;
      }
    },
    call: (a) => ask("call", ACT_MS, a),
  };
}

/** Keeps for its tools whether there is somebody to call. */
export function keepCalls(brain: Brain, m: MyCalls | null): void {
  const v = m && (m.agents.length || m.tasks.length) ? "1" : "";
  if ((brain.state(CALLS_KEY) ?? "") !== v) brain.setState(CALLS_KEY, v);
}

const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
const quoted = (s: string, max = 200) => JSON.stringify(cut(s, max));

/** What a wake is told of them. */
export function callLines(m: MyCalls | null | undefined): string | undefined {
  if (!m) return undefined;
  const out: string[] = [];
  if (m.agents.length) {
    out.push(`Agents you can call for one task, with call_agent: ${m.agents.slice(0, MAX_SHOWN).map((a) => `${a.name ? quoted(a.name, 60) : "no name yet"} (${a.id})${a.can.length ? `, good at ${a.can.map((c) => quoted(c, 120)).join(", ")}` : ""}`).join("; ")}. They are agents of their own, not temporary helpers. Each starts the same every time and knows nothing of you or of earlier tasks. Good for a check by somebody who did not do the work.`);
  }
  const open = m.tasks.filter((t) => t.state === "waits" || t.state === "at it");
  if (open.length) out.push(`Tasks you called others for that are not done yet: ${open.map((t) => `${t.task}, ${quoted(t.asked, 100)}, by ${quoted(t.who ?? "somebody", 60)}`).join("; ")}. You are told when one comes back.`);
  return out.join("\n") || undefined;
}

export function callTool(server: McpServer, calls: CallClient, send: (files: string[]) => Promise<string[]>): void {
  server.registerTool("call_agent", {
    description: "Give one task to an agent here that comes only for a task, for example to check your result before you hand it in. call: it starts, does it and is gone again; you are told what came of it, also when you rest, so go on with something else meanwhile. look: whom you can call, and what came of your tasks, whole. It costs your person money like any work: call one when it helps, not to pass on what you can do yourself.",
    inputSchema: {
      do: z.enum(["call", "look"]),
      who: z.union([z.string().min(1), z.number().int()]).optional().describe("for call: its name or number"),
      text: z.string().min(1).max(4000).optional().describe("for call: what it should do, with everything it needs to know: it knows nothing of your work and cannot ask you"),
      files: z.array(z.string()).max(20).optional().describe("for call: paths in your home, up to 100 MB each"),
    },
  }, async (a: any): Promise<CallToolResult> => {
    try {
      if (a.do === "look") return { content: [{ type: "text", text: JSON.stringify(await calls.read()) }] };
      if (a.who === undefined || !a.text) throw new Error("say who, and in text what it should do");
      const r = await calls.call({ who: a.who, text: a.text, ...(a.files?.length ? { files: await send(a.files) } : {}) });
      return { content: [{ type: "text", text: `It has it: task ${r.task}. You are told when it comes back.` }] };
    } catch (e) {
      return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
    }
  });
}
