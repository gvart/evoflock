import fs from "node:fs";
import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

// What it was given to use outside: a service, a tool server. It says what to call, and the password or key is added on
// the way, so it never has one. Where to ask, and with which token, is in control/connect.json once it was given something.
const LIST_MS = 3_000;
const CALL_MS = 70_000;
const MAX_FILE = 5 * 1024 * 1024;
const MAX_TEXT = 40_000;
const MAX_TOLD = 20;

export type Connection = { id: string; name: string; kind: string; may: "look" | "alone"; /** what changes something waits for a yes from its person */ asks?: boolean };
/** What it asked its person for, and what became of it. */
export type Asked = { id: string; name: string; method: string; path: string; state: string; answeredAt: number | null; status: number | null; say: string | null };
type Reply = { status: number; headers: Record<string, string>; body: string; waits?: string };
export type Connections = {
  /** null when they cannot be asked for: a wake never waits on them */
  list(): Promise<Connection[] | null>;
  about(id: string): Promise<Record<string, unknown>>;
  use(id: string, call: { method: string; path: string; headers?: Record<string, string>; body?: string; why?: string; /** where the answer is kept */ file?: string }): Promise<Reply>;
  /** null when it cannot be asked for */
  asked(): Promise<Asked[] | null>;
  answer(id: string): Promise<Asked & { answer?: Reply }>;
  /** says under which name an answer to a question was kept; it matters to nobody here when that fails */
  kept(id: string, file: string): Promise<void>;
};

const isConnection = (v: any): v is Connection => typeof v?.id === "string" && typeof v.name === "string" && typeof v.kind === "string" && (v.may === "look" || v.may === "alone");

/** null when it was never given one */
export function connectionsFrom(dataDir: string): Connections | null {
  let at: { url: string; token: string };
  try {
    at = JSON.parse(fs.readFileSync(path.join(dataDir, "control", "connect.json"), "utf8"));
    if (typeof at?.url !== "string" || typeof at.token !== "string") return null;
  } catch {
    return null;
  }
  const ask = async (p: string, ms: number, body?: unknown): Promise<any> => {
    const r = await fetch(`${at.url}/connections${p}`, {
      method: body === undefined ? "GET" : "POST",
      redirect: "error",
      headers: { authorization: `Bearer ${at.token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(ms),
    });
    const v: any = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(typeof v?.error?.message === "string" ? v.error.message : `no answer (${r.status})`);
    return v;
  };
  return {
    async list() {
      try {
        const v = await ask("", LIST_MS);
        return Array.isArray(v?.connections) ? v.connections.filter(isConnection) : null;
      } catch {
        return null;
      }
    },
    async asked() {
      try {
        const v = await ask("/asks", LIST_MS);
        return Array.isArray(v?.asks) ? v.asks.filter((a: any) => typeof a?.id === "string" && typeof a.name === "string" && typeof a.state === "string") : null;
      } catch {
        return null;
      }
    },
    answer: (id) => ask(`/asks/${encodeURIComponent(id)}`, LIST_MS * 3),
    kept: async (id, file) => {
      await ask(`/asks/${encodeURIComponent(id)}/kept`, LIST_MS, { file }).catch(() => {});
    },
    about: (id) => ask(`/${encodeURIComponent(id)}`, LIST_MS * 3),
    use: (id, call) => ask(`/${encodeURIComponent(id)}`, CALL_MS, call),
  };
}

/** "1" while it has one, as far as it knows: only then does it have the tools */
export const CONNECTIONS_KEY = "connections";

const quoted = (s: string) => JSON.stringify(s);
const mayOf = (c: Connection) => (c.may === "look" ? "you may only look" : c.asks ? "you may look; your person has to say yes to each change first" : "you may change things");
const became = (a: Asked) => {
  const what = `${a.id}, ${a.method} ${quoted(a.path)} with ${quoted(a.name)}`;
  if (a.state === "done") return `${what}: they said yes, and it answered ${a.status}`;
  if (a.state === "no") return `${what}: they said no${a.say ? `: ${quoted(a.say)}` : ""}`;
  if (a.state === "waiting" || a.state === "running") return `${what}: ${a.state === "waiting" ? "it still waits for their yes" : "it is being made"}`;
  return `${what}: it was not made${a.say ? `: ${a.say}` : ""}`;
};
/** What became of what it asked for since it was last told. undefined when there is nothing to say. */
export function askedLines(list: Asked[] | null | undefined, since: number): string | undefined {
  const news = (list ?? []).filter((a) => a.answeredAt !== null && a.answeredAt > since).slice(0, MAX_TOLD);
  if (!news.length) return undefined;
  return `What became of the calls you asked your person about:\n${news.map((a) => `- ${became(a)}`).join("\n")}\nconnection_answers shows what a service answered.`;
}
/** What a wake is told; names are quoted as data. undefined when there is nothing to say. */
export function connectionLines(list: Connection[] | null | undefined): string | undefined {
  if (list === null) return "What you were given to use outside could not be looked up just now.";
  if (!list?.length) return undefined;
  const lines = list.slice(0, MAX_TOLD).map((c) => `- ${c.id}: ${quoted(c.name)} (${quoted(c.kind)}), ${mayOf(c)}`);
  if (list.length > MAX_TOLD) lines.push(`- and ${list.length - MAX_TOLD} more`);
  return `Connections you were given, to use outside:\n${lines.join("\n")}\nRead the guide of one with connection_guide before you use it, then call it with connection_use. Its password or key is added for you: you don't have it and don't need it.`;
}

const fail = (e: unknown): CallToolResult => ({ isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] });
const inHome = (home: string, file: string) => path.resolve(home, file.replace(/^~(?=\/|$)/, home));

/** as it is named from its home */
const named = (home: string, file: string) => {
  const at = inHome(home, file), below = path.relative(home, at);
  return below.startsWith("..") ? at : below;
};

export function connectionTools(server: McpServer, connections: Connections, home: string): void {
  const reg = (name: string, description: string, shape: z.ZodRawShape, fn: (a: any) => Promise<string>) =>
    server.registerTool(name, { description, inputSchema: shape }, async (a: any): Promise<CallToolResult> => {
      try {
        return { content: [{ type: "text", text: await fn(a) }] };
      } catch (e) {
        return fail(e);
      }
    });
  const which = z.string().describe("the id of the connection, such as c1a2b3");
  reg("connection_guide", "Read about a connection you were given: what it is, how to use it, and what you may do with it.", { connection: which },
    async (a) => {
      const { guide, ...rest } = await connections.about(a.connection);
      return `${JSON.stringify(rest)}\n\n${typeof guide === "string" ? guide : ""}`;
    });
  reg("connection_use", "Make a call to a service over a connection you were given. The password or key is added for you, and the call always goes to that service. Give the method, and the path with anything after a ?. For something to send, give body, or file to send a file of yours. Give save_as to keep the answer in a file, for a picture, a sound or anything long. Where your person has to say yes first, the call waits for them and is made just as you gave it when they do.",
    {
      connection: which,
      method: z.enum(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]),
      path: z.string().describe("starts with /, or empty for the address itself"),
      headers: z.record(z.string(), z.string()).optional().describe("more headers, such as content-type; a body is JSON unless you say otherwise"),
      body: z.string().optional(),
      file: z.string().optional().describe("a file to send instead of body, up to 5 MB"),
      save_as: z.string().optional().describe("where to keep the answer, a path in your home"),
      why: z.string().max(500).optional().describe("why, in a few words, where your person has to say yes: they read it"),
    },
    async (a) => {
      if (a.body !== undefined && a.file !== undefined) throw new Error("give body or file, not both");
      let sent: Buffer | undefined = a.body === undefined ? undefined : Buffer.from(a.body, "utf8");
      if (a.file !== undefined) {
        const st = fs.statSync(inHome(home, a.file), { throwIfNoEntry: false });
        if (!st?.isFile()) throw new Error(`there is no file ${a.file}`);
        if (st.size > MAX_FILE) throw new Error("a file may be up to 5 MB");
        sent = fs.readFileSync(inHome(home, a.file));
      }
      const r = await connections.use(a.connection, { method: a.method, path: a.path, ...(a.headers ? { headers: a.headers } : {}), ...(sent ? { body: sent.toString("base64") } : {}), ...(a.why ? { why: a.why } : {}), ...(a.save_as ? { file: named(home, a.save_as) } : {}) });
      if (r.waits) return Buffer.from(r.body, "base64").toString("utf8");
      return shown(r, a.save_as);
    });
  const shown = (r: Reply, saveAs: string | undefined): string => {
    const bytes = Buffer.from(r.body, "base64");
    const head = `${r.status} ${JSON.stringify(r.headers)}`;
    if (saveAs !== undefined && r.status < 400) {
      const to = inHome(home, saveAs);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to, bytes);
      return `${head}\n\nSaved ${bytes.length} bytes as ${saveAs}.`;
    }
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return `${head}\n\nThe answer is not text (${bytes.length} bytes). Give save_as to keep it in a file.`;
    }
    return `${head}\n\n${text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n\n[cut here; give save_as to keep all of it]` : text}`;
  };
  reg("connection_answers", "See what you asked your person about before a call was made, and what became of it. Give id to read what the service answered to one, and save_as to keep that in a file.",
    { id: z.string().optional().describe("such as c1a2b3c4d5e6"), save_as: z.string().optional() },
    async (a) => {
      if (a.id === undefined) {
        const list = await connections.asked();
        if (!list) throw new Error("that could not be looked up just now");
        return list.length ? list.map((x) => `- ${became(x)}`).join("\n") : "You have asked for nothing lately.";
      }
      const one = await connections.answer(a.id);
      if (!one.answer) return became(one);
      const said = shown(one.answer, a.save_as);
      if (a.save_as && one.answer.status < 400) await connections.kept(a.id, named(home, a.save_as));
      return said;
    });
}
