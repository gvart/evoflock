// A draft of an agent: a .genome file that its person can wake with one press. Until then it is a file, and nobody.
import fs from "node:fs";
import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

/** Said in each wake, so that nobody is taken for an agent who is none. */
export const WHO_IS_AN_AGENT = "Only somebody who was woken here is an agent. A file that describes one is a draft: make it with draft_agent, send it, and call it a draft until your person has woken it. Helpers that you start for a part of your work are temporary: they are gone after it, so call them temporary helpers, never agents.";

const DIR = "drafts";
const line = (v: string) => v.replace(/\s+/g, " ").trim();
const text = (max: number) => z.string().max(max).transform((v) => v.trim()).refine((v) => v.length > 0, "say something");
const items = (l: string[]) => l.map((t) => ({ text: t, strength: 0.7, valence: 0 }));

const SHAPE = {
  name: z.string().max(60).transform(line).refine((v) => v.length > 0, "give it a name"),
  self: text(4000).describe("who it is and what it is for, told to itself: You are ..."),
  voice: z.array(text(120)).max(4).optional().describe("how it speaks: up to 4 short lines"),
  skills: z.array(text(2000)).max(50).optional().describe("how it does things, one skill each, so exact that it can work by it"),
  beliefs: z.array(text(2000)).max(50).optional().describe("what it holds to be true, or its rules, one each"),
  likes: z.array(text(2000)).max(20).optional(),
  needs: z.object({
    connections: z.array(z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/)).max(20).optional().describe("kinds of connections it cannot work without, by their short names, such as elevenlabs, replicate, youtube, buffer (Instagram and TikTok), mail"),
    programs: z.array(text(60)).max(20).optional().describe("programs it uses on its computer, such as ffmpeg"),
    references: z.array(text(200)).max(20).optional().describe("what whoever gives it work has to bring, one each: a recording of the voice, an example to follow"),
    memory: z.number().int().min(3).max(64).optional().describe("GB of memory, only when its work needs more than the 2 an agent gets, such as a program that makes a voice"),
  }).optional().describe("what it has to have before it can do its work. A plan it is part of says what is missing before anything begins. Say the same in its skills, so that it asks for it itself"),
};
export type Draft = z.infer<z.ZodObject<typeof SHAPE>>;

/** Writes it into the home of whoever made it, and says where. One of the same name is replaced. */
export function writeDraft(homeDir: string, d: Draft, now: number): string {
  const name = d.name.replace(/[^\p{L}\p{N} _-]/gu, "").trim().slice(0, 60) || "agent", dir = path.join(homeDir, DIR), file = path.join(dir, `${name}.genome`);
  const genes = { self: d.self, ...(d.voice?.length ? { voice: d.voice } : {}), ...(d.skills?.length ? { skills: items(d.skills) } : {}), ...(d.beliefs?.length ? { beliefs: items(d.beliefs) } : {}), ...(d.likes?.length ? { likes: items(d.likes) } : {}) };
  fs.mkdirSync(dir, { recursive: true });
  const needs = Object.fromEntries(Object.entries(d.needs ?? {}).flatMap(([k, l]): [string, unknown][] => (Array.isArray(l) ? (l.length ? [[k, [...new Set(l)]]] : []) : l === undefined ? [] : [[k, l]])));
  fs.writeFileSync(`${file}.tmp`, `${JSON.stringify({ format: "evoflock-genome", v: 1, name: d.name, made: now, day: null, generation: 1, genes, ...(Object.keys(needs).length ? { needs } : {}) }, null, 1)}\n`);
  fs.renameSync(`${file}.tmp`, file);
  return path.join(DIR, `${name}.genome`);
}

export function draftTool(server: McpServer, homeDir: string, now: () => number): void {
  server.registerTool("draft_agent", {
    description: "Write a draft of a new agent, as a file in your home. Send it to your person with say and files: there it is a card with a button to wake it. Until they press it nobody lives there, and it can do no work.",
    inputSchema: SHAPE,
  }, async (a): Promise<CallToolResult> => {
    try {
      const file = writeDraft(homeDir, a, now());
      return { content: [{ type: "text", text: `The draft is in ${file}. It is a file, not an agent yet: send it with say and files: [${JSON.stringify(file)}], and tell your person that they can wake it there.` }] };
    } catch (e) {
      return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
    }
  });
}
