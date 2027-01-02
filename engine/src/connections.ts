import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { lookedAt } from "./film-tools.ts";

// What it was given to use outside: a service, a tool server. It says what to call, and the password or key is added on
// the way, so it never has one. Where to ask, and with which token, is in control/connect.json once it was given something.
const LIST_MS = 3_000;
const CALL_MS = 70_000;
const FILE_MS = 15 * 60_000;
const MAX_FILE = 5 * 1024 * 1024;
const MAX_SENT = 3 * 1024 * 1024;
const MAX_LARGE = 1024 * 1024 * 1024;
const MAX_TEXT = 40_000;
const MAX_TOLD = 20;

export type Connection = { id: string; name: string; kind: string; may: "look" | "alone"; /** what changes something waits for a yes from its person */ asks?: boolean; /** it offers tools, such as those of a mailbox */ tools?: boolean; /** git itself goes over it, for what belongs to these at GitHub */ git?: { names: string[]; email: string; /** these projects get another address on what is committed there */ other?: { email: string; projects: string[] } } };
/** What it asked its person for, and what became of it. */
export type Asked = { id: string; name: string; method: string; path: string; state: string; answeredAt: number | null; status: number | null; say: string | null };
type Reply = { status: number; headers: Record<string, string>; body: string; waits?: string };
export type Connections = {
  /** null when they cannot be asked for: a wake never waits on them */
  list(): Promise<Connection[] | null>;
  about(id: string): Promise<Record<string, unknown>>;
  use(id: string, call: { method: string; path: string; headers?: Record<string, string>; body?: string; why?: string; /** its own number of the project it is for */ project?: number; /** where the answer is kept */ file?: string }): Promise<Reply>;
  /** Hands over a large file before the call that names it; the id it has there. */
  hand(file: string): Promise<{ name: string; held: string }>;
  /** null when it cannot be asked for */
  asked(): Promise<Asked[] | null>;
  answer(id: string): Promise<Asked & { answer?: Reply }>;
  /** says under which name an answer to a question was kept; it matters to nobody here when that fails */
  kept(id: string, file: string): Promise<void>;
};

const isConnection = (v: any): v is Connection => typeof v?.id === "string" && typeof v.name === "string" && typeof v.kind === "string" && (v.may === "look" || v.may === "alone");

/** What git reads first of all, below whatever the agent sets for itself. While it is not there, git does without. */
const gitFile = (dataDir: string) => path.join(dataDir, "control", "git.config");
export const gitEnv = (dataDir: string): NodeJS.ProcessEnv => ({ GIT_CONFIG_SYSTEM: gitFile(dataDir), GIT_TERMINAL_PROMPT: "0" });

/** null when it was never given one. `name`: whose name stands on what it commits where the address says none */
export function connectionsFrom(dataDir: string, name = ""): Connections | null {
  let at: { url: string; token: string };
  try {
    at = JSON.parse(fs.readFileSync(path.join(dataDir, "control", "connect.json"), "utf8"));
    if (typeof at?.url !== "string" || typeof at.token !== "string") return null;
  } catch {
    return null;
  }
  /** So that git knows the way: what belongs to an account it was given goes over the relay, which adds the key. All else goes as before. */
  const tellGit = (list: Connection[]) => {
    const file = gitFile(dataDir), all = list.filter((c) => /^[a-z0-9]{1,40}$/.test(c.id) && Array.isArray(c.git?.names) && typeof c.git.email === "string");
    const word = (s: string) => `"${s.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/["\\]/g, "\\$&")}"`;
    // the name belongs to the address, such as 99+evoflock[bot]@users.noreply.github.com: at GitHub nobody else is named
    const user = (email: string) => `[user]\n\tname = ${word(/^\d+\+(.+)@users\.noreply\.github\.com$/.exec(email)?.[1] ?? (name || "An agent"))}\n\temail = ${word(email)}\n`;
    const base = `${at.url}/connections/git/`, taken = new Set<string>(), out: string[] = [];
    for (const c of all) for (const o of c.git!.names) {
      // of two that may work there, the first one is taken
      if (typeof o !== "string" || !/^[\w-]{1,100}$/.test(o) || taken.has(o.toLowerCase())) continue;
      taken.add(o.toLowerCase());
      out.push(`[url ${word(`${base}${c.id}/${o}/`)}]`, ...[...new Set([o, o.toLowerCase()])].flatMap((n) => ["https://github.com/", "http://github.com/", "git@github.com:", "ssh://git@github.com/"].map((s) => `\tinsteadOf = ${word(`${s}${n}/`)}`)));
    }
    // the first project a copy came from decides which address its commits carry (git 2.36 and later; an older one takes the first for all)
    const other = all.map((c) => c.git!.other).filter((o) => typeof o?.email === "string" && Array.isArray(o.projects)), more: string[] = [], files = new Map<string, string>();
    for (const [i, o] of other.entries()) {
      const its = `${file}.${i}`;
      for (const p of o!.projects) if (typeof p === "string" && /^[\w-]{1,100}\/[\w.-]{1,100}$/.test(p)) for (const s of ["https://github.com/", "git@github.com:", "ssh://git@github.com/"]) for (const end of ["", ".git"]) more.push(`[includeIf ${word(`hasconfig:remote.*.url:${s}${p}${end}`)}]\n\tpath = ${word(its)}`);
      files.set(its, user(o!.email));
    }
    try {
      if (!out.length) return fs.rmSync(file, { force: true });
      for (const [f, text] of files) if (!fs.existsSync(f) || fs.readFileSync(f, "utf8") !== text) fs.writeFileSync(f, text, { mode: 0o600 });
      const text = `[include]\n\tpath = /etc/gitconfig\n${user(all[0]!.git!.email)}[http ${word(base)}]\n\textraHeader = ${word(`Authorization: Bearer ${at.token}`)}\n${[...out, ...more].join("\n")}\n`;
      if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === text) return;
      fs.writeFileSync(`${file}.tmp`, text, { mode: 0o600 });
      fs.renameSync(`${file}.tmp`, file);
    } catch { /* git goes on as it was */ }
  };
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
        const list: Connection[] | null = Array.isArray(v?.connections) ? v.connections.filter(isConnection) : null;
        if (list) tellGit(list);
        return list;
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
    async hand(file) {
      const { size } = fs.statSync(file), name = path.basename(file);
      const r = await fetch(`${at.url}/connections/files?${new URLSearchParams({ name, size: String(size) })}`, {
        method: "POST", redirect: "error", duplex: "half", signal: AbortSignal.timeout(FILE_MS),
        headers: { authorization: `Bearer ${at.token}`, "content-type": "application/octet-stream" },
        body: Readable.toWeb(fs.createReadStream(file)) as any,
      } as RequestInit);
      const v: any = await r.json().catch(() => ({}));
      if (!r.ok || typeof v?.id !== "string") throw new Error(typeof v?.error?.message === "string" ? v.error.message : `the file could not be handed over (${r.status})`);
      return { name, held: v.id };
    },
    use: (id, call) => ask(`/${encodeURIComponent(id)}`, CALL_MS, call),
  };
}

/** "1" while it has one, as far as it knows: only then does it have the tools */
export const CONNECTIONS_KEY = "connections";

const quoted = (s: string) => JSON.stringify(s);
const mayOf = (c: Connection) => (c.may === "look" ? "you may only look" : c.asks ? "you may look; your person has to say yes to each change first" : "you may change things");
const became = (a: Asked) => {
  const what = `${a.id}, ${a.method} ${quoted(a.path)} with ${quoted(a.name)}`;
  if (a.state === "done") return `${what}: they said yes, and it answered ${a.status}${a.say ? `: ${a.say}` : ""}`;
  if (a.state === "no") return `${what}: they said no${a.say ? `: ${quoted(a.say)}` : ""}`;
  if (a.state === "waiting" || a.state === "running") return `${what}: ${a.state === "waiting" ? "it still waits for their yes" : "it is being made"}`;
  return `${what}: it was not made${a.say ? `: ${a.say}` : ""}`;
};
/** What became of what it asked for since it was last told. undefined when there is nothing to say. */
export function askedLines(list: Asked[] | null | undefined, since: number): string | undefined {
  const news = (list ?? []).filter((a) => a.answeredAt !== null && a.answeredAt > since).slice(0, MAX_TOLD);
  if (!news.length) return undefined;
  return `What became of the calls you asked your person about:\n${news.map((a) => `- ${became(a)}`).join("\n")}\nconnection_answers shows what a service answered.${news.some((a) => a.state === "done") ? " If such a call was all that a step of a project had to do, hand the step in with its id in yes_to: then your person is not asked about it again." : ""}`;
}
/** What a wake is told; names are quoted as data. undefined when there is nothing to say. */
export function connectionLines(list: Connection[] | null | undefined): string | undefined {
  if (list === null) return "What you were given to use outside could not be looked up just now.";
  if (!list?.length) return undefined;
  const lines = list.slice(0, MAX_TOLD).map((c) => `- ${c.id}: ${quoted(c.name)} (${quoted(c.kind)}), ${mayOf(c)}`);
  if (list.length > MAX_TOLD) lines.push(`- and ${list.length - MAX_TOLD} more`);
  return `Connections you were given, to use outside:\n${lines.join("\n")}\nRead the guide of one with connection_guide before you use it, then call it with connection_use${list.some((c) => c.tools) ? ", or with connection_tool where the guide shows tools" : ""}. Its password or key is added for you: you don't have it and don't need it.`;
}

/** A form with files, as a page in a browser sends it. The same form has the same bytes each time: a call that waits for a yes is known by them. */
export function formOf(fields: Record<string, string>, files: { field: string; name: string; data: Buffer }[]): { type: string; body: Buffer } {
  const word = (s: string) => s.replace(/[\r\n]+/g, " ").replace(/"/g, "%22"), end = "\r\n";
  const parts = [
    ...Object.entries(fields).map(([k, v]) => ({ head: `name="${word(k)}"`, data: Buffer.from(v, "utf8") })),
    ...files.map((f) => ({ head: `name="${word(f.field)}"; filename="${word(f.name)}"${end}content-type: ${TYPES[path.extname(f.name).toLowerCase()] ?? "application/octet-stream"}`, data: f.data })),
  ];
  const mark = createHash("sha256");
  for (const p of parts) mark.update(p.head).update(p.data);
  const edge = `form-${mark.digest("hex").slice(0, 40)}`;
  return { type: `multipart/form-data; boundary=${edge}`, body: Buffer.concat([...parts.flatMap((p) => [Buffer.from(`--${edge}${end}content-disposition: form-data; ${p.head}${end}${end}`), p.data, Buffer.from(end)]), Buffer.from(`--${edge}--${end}`)]) };
}

const fail = (e: unknown): CallToolResult => ({ isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] });
/** Words and files in one answer, as the relay gives them for a tool: {text, parts: [{type, data in base64}]} */
const PARTS = "application/vnd.evoflock.parts+json";
const ENDS: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/svg+xml": "svg", "audio/mpeg": "mp3", "audio/wav": "wav", "audio/ogg": "ogg", "video/mp4": "mp4", "application/pdf": "pdf", "text/plain": "txt", "text/csv": "csv", "application/json": "json", "application/zip": "zip" };
const TYPES: Record<string, string> = { ".jpeg": "image/jpeg", ".m4a": "audio/mp4", ".flac": "audio/flac", ".webm": "audio/webm", ".mov": "video/quicktime", ...Object.fromEntries(Object.entries(ENDS).map(([type, end]) => [`.${end}`, type])) };
const RECEIVED = "received";
const inHome = (home: string, file: string) => path.resolve(home, file.replace(/^~(?=\/|$)/, home));

/** as it is named from its home */
const named = (home: string, file: string) => {
  const at = inHome(home, file), below = path.relative(home, at);
  return below.startsWith("..") ? at : below;
};

export function connectionTools(server: McpServer, connections: Connections, home: string, /** something waits for a yes of its person now */ asked = () => {}): void {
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
      const text = `${JSON.stringify(rest)}\n\n${typeof guide === "string" ? guide : ""}`;
      if (rest.tools !== true) return text;
      let tools: string;
      try {
        tools = Buffer.from((await connections.use(a.connection, { method: "GET", path: "/tools" })).body, "base64").toString("utf8");
      } catch (e) {
        tools = `They cannot be read right now: ${e instanceof Error ? e.message : String(e)}`;
      }
      return `${text}\n\n# Its tools, for connection_tool\n${tools}`;
    });
  reg("connection_tool", "Use a tool of a connection, such as sending a mail or adding an event. connection_guide shows its tools and their inputs. Where your person has to say yes first, the call waits for them and is made just as you gave it when they do.",
    {
      connection: which,
      tool: z.string().describe("the name of the tool, such as find_mail"),
      inputs: z.record(z.string(), z.unknown()).optional().describe("the inputs of the tool, by their names"),
      files: z.array(z.string()).max(20).optional().describe("files of yours to send with it, where the tool takes files; together up to 3 MB, or up to 1 GB each where the tool takes large files"),
      save_as: z.string().optional().describe("where to keep the answer or the file it gives, a path in your home"),
      why: z.string().max(500).optional().describe("why, in a few words, where your person has to say yes: they read it"),
      project: z.number().int().positive().optional().describe("the number of your project this is for, where it is for one and your person has to say yes: they read its name on the card, and nothing of a project waits for them any more once it has ended"),
    },
    async (a) => {
      const given = ((a.files ?? []) as string[]).map((f) => {
        const st = fs.statSync(inHome(home, f), { throwIfNoEntry: false });
        if (!st?.isFile()) throw new Error(`there is no file ${f}`);
        if (st.size > MAX_LARGE) throw new Error("a file may be up to 1 GB");
        return { at: inHome(home, f), size: st.size };
      });
      // what goes to YouTube is looked at first, like what goes to its person
      lookedAt(given.map((f) => f.at), home);
      const files: ({ name: string; data: string } | { name: string; held: string })[] = [];
      if (given.reduce((n, f) => n + f.size, 0) <= MAX_SENT) for (const f of given) files.push({ name: path.basename(f.at), data: fs.readFileSync(f.at).toString("base64") });
      else {
        // asked first, so that nothing large is handed over for nothing
        const tool = JSON.parse(Buffer.from((await connections.use(a.connection, { method: "GET", path: `/tools/${encodeURIComponent(a.tool)}` })).body, "base64").toString("utf8")) as { takes_large_files?: boolean };
        if (!tool.takes_large_files) throw new Error("the files may be up to 3 MB together");
        for (const f of given) files.push(f.size ? await connections.hand(f.at) : { name: path.basename(f.at), data: "" });
      }
      const body = Buffer.from(JSON.stringify({ ...a.inputs, ...(files.length ? { $files: files } : {}) })).toString("base64");
      const r = await connections.use(a.connection, { method: "POST", path: `/tools/${encodeURIComponent(a.tool)}`, body, ...(a.why ? { why: a.why } : {}), ...(a.project ? { project: a.project } : {}), ...(a.save_as ? { file: named(home, a.save_as) } : {}) });
      if (r.waits) asked();
      return r.waits ? Buffer.from(r.body, "base64").toString("utf8") : shown(r, a.save_as, a.tool);
    });
  reg("connection_use", "Make a call to a service over a connection you were given. The password or key is added for you, and the call always goes to that service. Give the method, and the path with anything after a ?. For something to send, give body, or file to send a file of yours. Give save_as to keep the answer in a file, for a picture, a sound or anything long. Where your person has to say yes first, the call waits for them and is made just as you gave it when they do.",
    {
      connection: which,
      method: z.enum(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]),
      path: z.string().describe("starts with /, or empty for the address itself"),
      headers: z.record(z.string(), z.string()).optional().describe("more headers, such as content-type; a body is JSON unless you say otherwise"),
      body: z.string().optional(),
      file: z.string().optional().describe("a file to send instead of body, up to 5 MB"),
      form: z.record(z.string(), z.string()).optional().describe("instead of body, where the service wants a form (multipart/form-data): its fields by name. The content-type is set for you"),
      form_files: z.array(z.object({ field: z.string().min(1), file: z.string().min(1) })).max(10).optional().describe("files in that form: the name of the field, and a path in your home; together up to 5 MB"),
      save_as: z.string().optional().describe("where to keep the answer, a path in your home"),
      why: z.string().max(500).optional().describe("why, in a few words, where your person has to say yes: they read it"),
    },
    async (a) => {
      if (a.body !== undefined && a.file !== undefined) throw new Error("give body or file, not both");
      const isForm = a.form !== undefined || a.form_files !== undefined;
      if (isForm && (a.body !== undefined || a.file !== undefined)) throw new Error("give a form, or body or file, not both");
      let sent: Buffer | undefined = a.body === undefined ? undefined : Buffer.from(a.body, "utf8"), headers: Record<string, string> | undefined = a.headers;
      if (isForm) {
        const files = ((a.form_files ?? []) as { field: string; file: string }[]).map((f) => {
          const st = fs.statSync(inHome(home, f.file), { throwIfNoEntry: false });
          if (!st?.isFile()) throw new Error(`there is no file ${f.file}`);
          return { ...f, size: st.size };
        });
        if (files.reduce((n, f) => n + f.size, 0) > MAX_FILE - 64 * 1024) throw new Error("the files of a form may be up to 5 MB together");
        const made = formOf(a.form ?? {}, files.map((f) => ({ field: f.field, name: path.basename(f.file), data: fs.readFileSync(inHome(home, f.file)) })));
        sent = made.body;
        headers = { ...Object.fromEntries(Object.entries(headers ?? {}).filter(([k]) => k.toLowerCase() !== "content-type")), "content-type": made.type };
      }
      if (a.file !== undefined) {
        const st = fs.statSync(inHome(home, a.file), { throwIfNoEntry: false });
        if (!st?.isFile()) throw new Error(`there is no file ${a.file}`);
        if (st.size > MAX_FILE) throw new Error("a file may be up to 5 MB");
        sent = fs.readFileSync(inHome(home, a.file));
      }
      const r = await connections.use(a.connection, { method: a.method, path: a.path, ...(headers ? { headers } : {}), ...(sent ? { body: sent.toString("base64") } : {}), ...(a.why ? { why: a.why } : {}), ...(a.save_as ? { file: named(home, a.save_as) } : {}) });
      if (r.waits) asked();
      if (r.waits) return Buffer.from(r.body, "base64").toString("utf8");
      return shown(r, a.save_as);
    });
  const cut = (text: string) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n\n[cut here; give save_as to keep all of it]` : text);
  /** Keeps the files a tool gave beside its words. Without a name they get one, so that it never has to be called again for them. */
  const withFiles = (bytes: Buffer, saveAs: string | undefined, tool: string): string => {
    const v = JSON.parse(bytes.toString("utf8")) as { text?: string; parts: { type: string; data: string }[] };
    const kept = v.parts.map((p, i) => {
      const end = ENDS[p.type.split(";")[0]!.trim().toLowerCase()] ?? "bin";
      let name = saveAs;
      if (name !== undefined && i > 0) { const e = path.extname(name); name = `${name.slice(0, name.length - e.length)}-${i + 1}${e}`; }
      for (let n = 1; name === undefined; n++) { const x = path.join(RECEIVED, `${tool.replace(/[^\w-]+/g, "-").slice(0, 60)}-${n}.${end}`); if (!fs.existsSync(inHome(home, x))) name = x; }
      const to = inHome(home, name);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      const data = Buffer.from(p.data, "base64");
      fs.writeFileSync(to, data);
      return `Saved ${data.length} bytes (${p.type}) as ${name}.`;
    });
    return [v.text ? cut(v.text) : "", ...kept].filter(Boolean).join("\n\n");
  };
  /** `tool`: it was a tool that answered, and then only its words count. */
  const shown = (r: Reply, saveAs: string | undefined, tool?: string): string => {
    const bytes = Buffer.from(r.body, "base64");
    const head = tool === undefined ? `${r.status} ${JSON.stringify(r.headers)}` : r.status < 400 ? "" : "It did not work:";
    const say = (s: string) => (head ? `${head}\n\n${s}` : s);
    if (r.headers["content-type"] === PARTS) return say(withFiles(bytes, saveAs, tool ?? "answer"));
    if (saveAs !== undefined && r.status < 400) {
      const to = inHome(home, saveAs);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to, bytes);
      return say(`Saved ${bytes.length} bytes as ${saveAs}.`);
    }
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return say(`The answer is not text (${bytes.length} bytes). Give save_as to keep it in a file.`);
    }
    return say(cut(text));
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
      const said = shown(one.answer, a.save_as, /^\/tools\/(.+)$/.exec(one.path)?.[1]);
      if (a.save_as && one.answer.status < 400) await connections.kept(a.id, named(home, a.save_as));
      return said;
    });
}
