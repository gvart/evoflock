import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

// A role: it looks after others. Its person gives it, and what it may do is decided and checked on the host, at every act;
// what is told and offered here only says so. One without a role is told nothing of this and has none of these tools.
const TOLD_MS = 3_000;
const ACT_MS = 125_000; // a version of a whole brain can take that long
const MAX_NAMED = 40;
const MAX_ANSWERS = 20;

const DO = ["remind", "wake", "pause", "go", "rest", "energy", "restart", "save"] as const;
type Mode = "asks" | "alone";
type Answer = { id: number; do: string; creature: string; percent?: number; state: string; say: string | null; answered: number | null };
export type Role = {
  role: { name: string; job: string };
  may: Record<string, Mode>;
  most: { percent: number; dollars: number };
  stopped: boolean;
  over: { id: number; name: string }[];
  answers: Answer[];
};
export type RoleClient = {
  /** null without a role; undefined when that cannot be asked: a wake never waits on it */
  mine(): Promise<Role | null | undefined>;
  read(): Promise<Role>;
  how(): Promise<unknown>;
  act(a: Record<string, unknown>): Promise<Record<string, unknown>>;
};
/** "1" while it has one, as far as it knows: only then does it have the tools */
export const ROLE_KEY = "role";

const isRole = (v: any): v is Role => typeof v?.role?.name === "string" && typeof v.role.job === "string" && !!v.may && !!v.most && Array.isArray(v.over) && Array.isArray(v.answers);

export function rolesFrom(url: string | undefined, token: string | undefined): RoleClient | null {
  if (!url || !token) return null;
  const ask = async (p: string, ms: number, body?: unknown): Promise<any> => {
    const r = await fetch(`${url}/role${p}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(ms),
    });
    const v: any = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(typeof v?.error === "string" ? v.error : `no answer (${r.status})`), { status: r.status });
    return v;
  };
  const read = async (): Promise<Role> => {
    const v = await ask("", TOLD_MS);
    if (!isRole(v)) throw new Error("the answer could not be read");
    return v;
  };
  return {
    read,
    async mine() {
      try {
        return await read();
      } catch (e) {
        // no role, or a host from before there were any
        return (e as { status?: number }).status === 404 ? null : undefined;
      }
    },
    how: () => ask("/how", TOLD_MS * 5),
    act: (a) => ask("/do", ACT_MS, a),
  };
}

const quoted = (s: string) => JSON.stringify(s);
const WORDS: Record<string, string> = {
  how: "see how they are",
  remind: "remind one of something",
  wake: "wake one early",
  pause: "pause one, and let it go on after",
  rest: "send one to rest",
  energy: "give one more energy for today",
  restart: "start one again when its program is stuck",
  save: "save a version of one",
};
const did = (a: Answer) => `${a.do === "energy" ? `${a.percent}% more energy for` : a.do} ${quoted(a.creature)}`;
const became = (a: Answer) =>
  a.state === "done" ? "they said yes, and it is done"
    : a.state === "undone" ? "it was done, and your person has undone it"
      : a.state === "no" ? `they said no${a.say ? `: ${quoted(a.say)}` : ""}`
        : a.state === "waiting" ? "it still waits for their yes"
          : a.state === "running" ? "it is being done"
            : `it was not done${a.say ? `: ${a.say}` : ""}`;

/** What a wake is told of its role. `since`: answers from before that were told already. */
export function roleLines(r: Role | null | undefined, since: number): string | undefined {
  if (!r) return undefined;
  const list = (mode: Mode) => Object.entries(r.may).filter(([k, m]) => m === mode && WORDS[k]).map(([k]) => WORDS[k]);
  const alone = list("alone");
  const asks = list("asks");
  const names = r.over.slice(0, MAX_NAMED).map((c) => quoted(c.name)).join(", ");
  const out = [`You have a role here, given by your person: ${quoted(r.role.name)}.${r.role.job ? ` In their words: ${quoted(r.role.job)}` : ""}`];
  out.push(r.over.length ? `You look after ${names}${r.over.length > MAX_NAMED ? ` and ${r.over.length - MAX_NAMED} more` : ""}.` : "There is nobody to look after just now.");
  if (r.stopped) out.push("Your person has stopped all helpers for now: you can do nothing for them until they let you go on.");
  else {
    if (alone.length) out.push(`You may do this by yourself: ${alone.join(", ")}.`);
    if (asks.length) out.push(`For this your person has to say yes first, each time: ${asks.join(", ")}.`);
    out.push("Use team_how to see how they are and team_do to do something. Each of them has a life of its own and decides what it does: help, and change as little as you can. Your person reads everything you do, with the reason you give. The rest of your time is yours.");
  }
  const news = r.answers.filter((a) => a.answered !== null && a.answered > since).slice(0, MAX_ANSWERS);
  if (news.length) out.push(`What became of what you asked your person for:\n${news.map((a) => `- ${did(a)}: ${became(a)}`).join("\n")}`);
  return out.join("\n");
}

export function roleTools(server: McpServer, roles: RoleClient): void {
  const reg = (name: string, description: string, shape: z.ZodRawShape, fn: (a: any) => Promise<string>) =>
    server.registerTool(name, { description, inputSchema: shape }, async (a: any): Promise<CallToolResult> => {
      try {
        return { content: [{ type: "text", text: await fn(a) }] };
      } catch (e) {
        return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
      }
    });
  reg("team_how", "See how those you look after are: awake, asleep or paused, since when, when they wake next, how their last wake ended, and what today cost.", {}, async () => JSON.stringify(await roles.how()));
  reg("team_do", "Do something for one of those you look after, as your role allows: remind it of something (give words), wake it early, pause it, let it go on after a pause of yours, send it to rest, give it more energy until midnight (give percent), restart its program when it is stuck, or save a version of it. Where your person has to say yes first, it waits for them and you are told later.",
    {
      do: z.enum(DO),
      creature: z.union([z.string(), z.number().int()]).describe("its name or number"),
      why: z.string().min(1).describe("why, in a few words; your person reads it"),
      words: z.string().optional().describe("for remind: what to say to it"),
      percent: z.number().int().optional().describe("for energy: how much more, in percent of its own day"),
    },
    async (a) => {
      const r = await roles.act(a);
      return r.state === "waiting" ? "This waits for a yes from your person. Nothing was done yet, and you need not ask again: you are told what they say." : "Done.";
    });
  reg("team_answers", "See what you asked your person for in your role, and what became of it.", {}, async () => {
    const { answers } = await roles.read();
    return answers.length ? answers.map((a) => `- ${did(a)}: ${became(a)}`).join("\n") : "You have asked for nothing lately.";
  });
}
