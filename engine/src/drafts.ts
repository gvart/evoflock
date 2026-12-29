// A draft of an agent: a .genome file that its person can wake with one press. Until then it is a file, and nobody.
import fs from "node:fs";
import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { atMost } from "./at-most.ts";
import { freeze, sweep } from "./draft-files.ts";

/** Said in each wake, so that nobody is taken for an agent who is none. */
export const WHO_IS_AN_AGENT = "Only somebody who was woken here is an agent. A file that describes one is a draft: make it with draft_agent, tell your person its name, and call it a draft until your person has woken it. Helpers that you start for a part of your work are temporary: they are gone after it, so call them temporary helpers, never agents.";

const DIR = "drafts";
/** Whether it wrote some that are still there. */
export function hasDrafts(homeDir: string): boolean { try { return fs.readdirSync(path.join(homeDir, DIR)).some((f) => f.endsWith(".genome")); } catch { return false; } }
const line = (v: string) => v.replace(/\s+/g, " ").trim();
const text = (max: number) => atMost(max).transform((v) => v.trim()).refine((v) => v.length > 0, "say something");
const items = (l: string[]) => l.map((t) => ({ text: t, strength: 0.7, valence: 0 }));

/** What agents are for, as on evoflock.com. */
const CATEGORIES = ["team", "office", "research", "writing", "code", "travel", "home", "learning", "customers", "video", "music", "games", "other"] as const;

const SHAPE = {
  name: atMost(60).transform(line).refine((v) => v.length > 0, "give it a name"),
  self: text(4000).describe("who it is and what it is for, told to itself: You are ..."),
  category: z.enum(CATEGORIES).optional().describe("what it is for; your person tells agents apart by it. team: leads others. office: numbers, invoices, mail. video: pictures and video. music: music, voice and sound. other: when none fits"),
  voice: z.array(text(120)).max(4).optional().describe("how it speaks: up to 4 short lines"),
  skills: z.array(text(2000)).max(50).optional().describe("how it does things, one skill each, so exact that it can work by it"),
  beliefs: z.array(text(2000)).max(50).optional().describe("what it holds to be true, or its rules, one each"),
  likes: z.array(text(2000)).max(20).optional(),
  needs: z.object({
    connections: z.array(z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/)).max(20).optional().describe("kinds of connections it cannot work without, by their short names, such as elevenlabs, replicate, youtube, buffer (Instagram and TikTok), mail"),
    programs: z.array(text(60)).max(20).optional().describe("programs it uses on its computer, such as ffmpeg"),
    references: z.array(text(200)).max(20).optional().describe("what whoever gives it work has to bring, one each: a recording of the voice, an example to follow"),
    internet: text(200).optional().describe("only when its work needs the internet: why, in one short line your person can judge, such as: finds free pictures for the film. It is a request: your person reads it and allows it, or not"),
    memory: z.number().int().min(3).max(64).optional().describe("GB of memory, only when its work needs more than the 2 an agent gets, such as a program that makes a voice"),
  }).optional().describe("what it has to have before it can do its work. A plan it is part of says what is missing before anything begins. Say the same in its skills, so that it asks for it itself"),
  files: z.array(z.object({ path: text(300).describe("a file or a whole folder in your home folder, such as tools/filming"), about: text(200).optional().describe("what it is, in a few words your person understands: films the window of a tool") })).max(200).optional()
    .describe("programs you made and what they read, when its work needs them: it gets a copy, as they are now, so it need not write them anew. In its home they lie under files/, with the same path: files/tools/filming/record.mjs. Name them so in its skills, and say there how to start them and which packages they need. Up to 200 files and 10 MB. Links, hidden files, installed packages, archives and keys never come along; leave out results and anything private, above all recordings of your person. Your person sees the list, can read each file, and allows them before it wakes. When you write the draft again, name the files again"),
};
export type Draft = z.infer<z.ZodObject<typeof SHAPE>>;

/** Lays the one that is there aside under another name, with the time it was written, unless the new one says the same. */
function keepEarlier(file: string, genome: { made: number }): void {
  let was: string;
  try { was = fs.readFileSync(file, "utf8"); } catch { return; }
  try { if (JSON.stringify({ ...JSON.parse(was), made: 0, category: undefined }) === JSON.stringify({ ...genome, made: 0, category: undefined })) return; } catch { /* no draft: it is kept as it is */ }
  const base = file.slice(0, -".genome".length);
  for (let n = 1; ; n++) {
    const to = `${base} (earlier ${n}).genome`;
    if (!fs.existsSync(to)) return fs.renameSync(file, to);
  }
}

/** Writes it into the home of whoever made it, and says where. One of the same name that says something else stays beside it, so that
 *  nothing of it is lost; the app shows the newest, with the earlier ones behind it. */
export function writeDraft(homeDir: string, d: Draft, now: number, said: { left?: string[]; files?: number } = {}): string {
  const name = d.name.replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 60) || "agent", dir = path.join(homeDir, DIR), file = path.join(dir, `${name}.genome`);
  const genes = { self: d.self, ...(d.voice?.length ? { voice: d.voice } : {}), ...(d.skills?.length ? { skills: items(d.skills) } : {}), ...(d.beliefs?.length ? { beliefs: items(d.beliefs) } : {}), ...(d.likes?.length ? { likes: items(d.likes) } : {}) };
  fs.mkdirSync(dir, { recursive: true });
  const needs = Object.fromEntries(Object.entries({ ...d.needs, ...(d.needs?.internet ? { may: ["internet"] } : {}) }).flatMap(([k, l]): [string, unknown][] => (Array.isArray(l) ? (l.length ? [[k, [...new Set(l)]]] : []) : l === undefined ? [] : [[k, l]])));
  const frozen = d.files?.length ? freeze(homeDir, dir, d.files) : null;
  if (frozen) { said.left = frozen.left; said.files = frozen.files.length; }
  const genome = { format: "evoflock-genome", v: 1, name: d.name, made: now, day: null, generation: 1, ...(d.category ? { category: d.category } : {}), genes, ...(Object.keys(needs).length ? { needs } : {}), ...(frozen?.files.length ? { files: frozen.files } : {}) };
  keepEarlier(file, genome);
  fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(genome, null, 1)}\n`);
  fs.renameSync(`${file}.tmp`, file);
  sweep(dir);
  return path.join(DIR, `${name}.genome`);
}

export function draftTool(server: McpServer, homeDir: string, now: () => number): void {
  server.registerTool("draft_agent", {
    description: "Write a draft of a new agent. It stands in your person's app by itself, in the side menu, under Agents and in the Lab, where they read, test, train, wake or publish it. Write it again under the same name for a better one: the app shows the newest and keeps the earlier ones. To find out how good it is and make it better, hand it in with train_draft. Until they wake it nobody lives there, and it can do no work.",
    inputSchema: SHAPE,
  }, async (a): Promise<CallToolResult> => {
    try {
      const said: { left?: string[]; files?: number } = {}, file = writeDraft(homeDir, a, now(), said), left = said.left ?? [];
      const brings = said.files ? ` It brings ${said.files} ${said.files === 1 ? "file" : "files"}, and your person allows them before it wakes.${left.length ? ` These stayed behind: ${left.slice(0, 20).join(", ")}${left.length > 20 ? ` and ${left.length - 20} more` : ""}.` : ""}` : "";
      return { content: [{ type: "text", text: `The draft is written, and stands in your person's app under Drafts within a minute. Tell them its name; you need not send the file. It is not an agent until they wake it. Its file, for a team or a change: ${file}${brings && `.${brings}`}` }] };
    } catch (e) {
      return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
    }
  });
}
