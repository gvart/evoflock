import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { Brain } from "./brain.ts";
import { moved } from "./projects.ts";

// Jobs its person gave it to do alone. What was said about each is kept on the host, so a job goes on with nothing lost
// also when it remembers none of it. One that has none is told nothing of this and has no tool for it.
const TOLD_MS = 3_000;
const ACT_MS = 30_000;
const MAX_SHOWN = 10; // jobs told whole in a wake; of the others only the first words
const MAX_TEXT = 2_000;
const MAX_ASKED = 4_000; // what a job is about: a text to speak or to put into a film stands there
const MAX_EARLIER = 500;
const MAX_TOLD = 5_000; // of all jobs together, or they push the rest out of a wake

type File = { id: string; name: string; size: number };
type Turn = { by: "person" | "you" | "another"; kind: string; text: string; options?: string[]; files?: File[] };
export type Job = { job: number; text: string; files: File[]; state: string; turns: Turn[]; repeats?: boolean; wanted?: string[]; before?: string };
export type MyJobs = { jobs: Job[]; /** there is one to go on with now */ working: boolean };
export type JobClient = {
  /** null when it has none; undefined when that cannot be asked: a wake never waits on it */
  mine(): Promise<MyJobs | null | undefined>;
  /** throws when it cannot be asked */
  read(): Promise<MyJobs>;
  act(a: Record<string, unknown>): Promise<{ say: string; working: boolean }>;
};
/** state: "1" while it has a job */
export const JOBS_KEY = "jobs";
/** state: "1" while there is a job to go on with: then a clock wakes it, also on call */
export const AT_JOB_KEY = "atJob";

const isMine = (v: any): v is MyJobs =>
  Array.isArray(v?.jobs) && v.jobs.every((j: any) => typeof j?.job === "number" && typeof j.text === "string" && typeof j.state === "string" && Array.isArray(j.files) && Array.isArray(j.turns) && j.turns.every((t: any) => typeof t?.kind === "string" && typeof t.text === "string"));

export function jobsFrom(url: string | undefined, token: string | undefined): JobClient | null {
  if (!url || !token) return null;
  const ask = async (p: string, ms: number, body?: unknown): Promise<any> => {
    const r = await fetch(`${url}/job${p}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(ms),
    });
    const v: any = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(typeof v?.error === "string" ? v.error : `no answer (${r.status})`), { status: r.status });
    return v;
  };
  const read = async (): Promise<MyJobs> => {
    const v = await ask("", TOLD_MS);
    if (!isMine(v)) throw new Error("the answer could not be read");
    return v;
  };
  return {
    read,
    async mine() {
      try {
        return await read();
      } catch (e) {
        // it has none, or a host from before there were any
        return (e as { status?: number }).status === 404 ? null : undefined;
      }
    },
    act: (a) => ask("/do", ACT_MS, a),
  };
}

/** Keeps what a wake was told, for its tools and for when it wakes. */
export function keepJobs(brain: Brain, m: MyJobs | null): void {
  const set = (k: string, v: string) => (brain.state(k) ?? "") !== v && brain.setState(k, v);
  set(JOBS_KEY, m?.jobs.length ? "1" : "");
  set(AT_JOB_KEY, m?.working ? "1" : "");
}

const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
const MORE = " (look shows all of it)";
const quoted = (s: string, max = MAX_TEXT) => `${JSON.stringify(cut(s, max))}${s.length > max && max === MAX_TEXT ? MORE : ""}`;
const filesText = (f: File[] | undefined) => (f?.length ? ` [files, get_file brings one to your home: ${f.map((x) => `${JSON.stringify(x.name)} (id ${x.id})`).join(", ")}]` : "");
const SAID: Record<string, (t: Turn) => string> = {
  question: (t) => `${t.by === "you" ? "You" : "Whoever did it before you"} asked: ${quoted(t.text)}${t.options?.length ? ` (${t.options.map((o) => quoted(o)).join(" or ")})` : ""}`,
  cannot: (t) => `${t.by === "you" ? "You" : "Whoever did it before you"} said why it can't be done: ${quoted(t.text)}`,
  answer: (t) => `Your person answered: ${quoted(t.text)}`,
  result: (t) => `${t.by === "you" ? "You" : "Whoever did it before you"} handed in: ${quoted(t.text)}`,
  change: (t) => `Your person wants something different: ${quoted(t.text)}`,
};

function jobText(j: Job): string {
  const out = [`- Job ${j.job}: ${JSON.stringify(cut(j.text, MAX_ASKED))}${j.text.length > MAX_ASKED ? MORE : ""}${filesText(j.files)}`];
  if (j.repeats) {
    out.push("  Your person has this done again and again; this is one more time, and your last one is over.");
    if (j.wanted?.length) out.push(`  What they wanted to be different before, and it still holds: ${j.wanted.map((w) => quoted(w, MAX_EARLIER)).join("; ")}`);
    if (j.before) out.push(`  What came of it the last time: ${quoted(j.before, MAX_EARLIER)}`);
  }
  // of a long talk the newest counts
  for (const t of j.turns.slice(-12)) if (SAID[t.kind]) out.push(`  ${SAID[t.kind]!(t)}${filesText(t.files)}`);
  out.push(j.state === "asks" ? "  It waits for your person's answer. Leave it until then." : j.state === "working" ? "  You are at it." : "  Yours to do now.");
  return out.join("\n");
}
/** The whole of it, in order. */
const wholeJob = (j: Job): string => JSON.stringify({ ...j, turns: j.turns.map((t) => ({ ...t, by: t.by === "person" ? "your person" : t.by })) });

/** What a wake is told of its jobs. */
export function jobLines(m: MyJobs | null | undefined): string | undefined {
  if (!m?.jobs.length) return undefined;
  const out = ["Jobs your person gave you:"];
  let size = 0;
  for (const [i, j] of m.jobs.entries()) {
    const whole = jobText(j);
    size += whole.length;
    out.push(i === 0 || (i < MAX_SHOWN && size <= MAX_TOLD) ? (whole.length > MAX_TOLD ? `${cut(whole, MAX_TOLD)}${MORE}` : whole) : `- Job ${j.job}: ${quoted(j.text, 200)} More of it with look.`);
  }
  out.push("Do these before anything of your own. Take a job up with the job tool before you begin, and hand it in there when it is done: your person reads the result, not your messages, so all they need must be in it. If only they can decide something, ask there; decide small things yourself.");
  return out.join("\n");
}

/** What it is told the moment something happens with a job; null for what this engine does not know. */
export function jobNews(e: Record<string, unknown>): string | null {
  const job = `job ${Number(e.job)}, ${quoted(typeof e.name === "string" ? e.name : "")}`;
  const words = typeof e.words === "string" ? ` In their words: ${quoted(e.words)}` : "";
  switch (e.what) {
    case "job": return `Your person has a job for you: ${job}.`;
    case "answer": return `Your person answered what you asked about ${job}.${words}`;
    case "change": return `Your person wants something different in ${job}.${words}`;
    case "changed": return `Your person changed what they want in ${job}. How it is now stands with your jobs.`;
    case "wait": return `Your person took back what they said last about ${job}. Leave it until they say more.`;
    case "good": return `Your person is happy with what you did in ${job}.`;
    case "taken": return `${job[0]!.toUpperCase()}${job.slice(1)} is not yours to do any more. Leave it as it is.`;
    // it called another agent for a task
    case "returned": return `${typeof e.who === "string" ? quoted(e.who, 100) : "Another agent"} ${e.done === true ? "handed in the task" : "did not do the task"} you called it for, task ${Number(e.job)}, ${quoted(typeof e.name === "string" ? e.name : "")}.${typeof e.words === "string" && e.words ? ` In its words: ${quoted(e.words)}` : ""} call_agent with look shows all of it.`;
    default: return null;
  }
}

export function jobTools(server: McpServer, brain: Brain, jobs: JobClient, send: (files: string[]) => Promise<string[]>): void {
  server.registerTool("job", {
    description: "Work on a job your person gave you. look: all that was said about it, whole. take: you begin with it. progress: how far you are, in text, or with done and of when you can count it. ask: something only your person can decide, in text, with options when it is a choice; then leave the job until they answer. hand_in: it is done; give what came of it as text, as a list of items or as files, whatever fits, and in how the 2 to 6 steps you really took, short and in plain words. The text is shown formatted, from simple Markdown such as lists, **bold**, headings and tables. cannot: it can't be done; say why in text.",
    inputSchema: {
      do: z.enum(["look", "take", "progress", "ask", "hand_in", "cannot"]),
      job: z.number().int().optional().describe("its number; needed only when you have more than one"),
      text: z.string().max(60_000).optional(),
      title: z.string().max(120).optional().describe("for hand_in: what it is, in a few words"),
      about: z.string().max(500).optional().describe("for hand_in: one line on how you went about it"),
      items: z.array(z.object({ title: z.string().min(1).max(200), about: z.string().max(1000).optional(), note: z.string().max(60).optional().describe("very short: a price, a time") })).max(50).optional().describe("for hand_in: things to choose from or to look at one by one"),
      files: z.array(z.string()).max(20).optional().describe("for hand_in: paths in your home, up to 1 GB each"),
      how: z.array(z.string().min(1).max(300)).max(12).optional().describe("for hand_in"),
      options: z.array(z.string().min(1).max(100)).max(6).optional().describe("for ask"),
      done: z.number().int().optional(),
      of: z.number().int().optional(),
    },
  }, async (a: any): Promise<CallToolResult> => {
    try {
      if (a.do !== "hand_in" && a.files?.length) throw new Error("files go with hand_in");
      if (a.do === "look") {
        const { jobs: all } = await jobs.read();
        const j = a.job === undefined && all.length === 1 ? all[0] : all.find((x) => x.job === a.job);
        if (!j) throw new Error(`say which: ${all.map((x) => `${x.job} ${quoted(x.text, 100)}`).join(", ")}`);
        return { content: [{ type: "text", text: wholeJob(j) }] };
      }
      const r = await jobs.act({ ...a, ...(a.files ? { files: await send(a.files) } : {}) });
      moved(brain);
      if ((brain.state(AT_JOB_KEY) === "1") !== r.working) brain.setState(AT_JOB_KEY, r.working ? "1" : "");
      return { content: [{ type: "text", text: r.say }] };
    } catch (e) {
      return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
    }
  });
}
