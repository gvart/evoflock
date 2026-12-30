// Preparing what the page of a draft says on evoflock.com. Whoever wrote and trained a draft knows best what it is good at,
// so it may write the words. Its person reads them in the steps that publish, changes what they like, and publishes:
// nothing here reaches evoflock.com, and nobody but the person can send it there.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { RightsClient } from "./rights.ts";
import { atMost } from "./at-most.ts";

const CATEGORIES = ["team", "office", "research", "writing", "code", "travel", "home", "learning", "customers", "video", "music", "games", "other"] as const;

export function publishTools(server: McpServer, rights: RightsClient): void {
  const reg = (name: string, description: string, shape: z.ZodRawShape, fn: (a: any) => Promise<string>) =>
    server.registerTool(name, { description, inputSchema: shape }, async (a: any): Promise<CallToolResult> => {
      try {
        return { content: [{ type: "text", text: await fn(a) }] };
      } catch (e) {
        return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
      }
    });
  reg("prepare_publication", "Write what the page of a draft of yours says on evoflock.com, for your person to read. You cannot publish, and nothing leaves this home: your person opens the draft, sees the steps that publish filled in with your words and marked as written by you, changes what they like, and publishes or sends it back with a word. Use it when a draft is good enough to share, best after the lab measured it. Write only what is true of the draft, and nothing private: no names of people, no addresses, no keys. Handing it in again under the same draft takes the place of what was there.",
    {
      draft: atMost(80).min(1).describe("its name, as you gave it to draft_agent"),
      tagline: atMost(120).min(1).describe("one line: what it is good at, as somebody who looks for such an agent would say it"),
      category: z.enum(CATEGORIES).optional().describe("where people find it; leave it out to keep what the draft says"),
      about: atMost(8000).optional().describe("the text of its page, in Markdown: what it is for, how to ask it, where it is weak. Headings, lists, links, **bold**. A line with only ::skills, ::nature, ::example, ::tests or ::family shows that part of the agent there"),
      example: z.object({
        job: atMost(300).min(1).describe("a job it was really given, in one or two sentences"),
        answer: atMost(2000).min(1).describe("what it answered, as it came"),
        model: atMost(60).optional().describe("the model it thought with then"),
      }).optional().describe("one real example of its work, from the lab or from practice. Never one you made up"),
      notes: atMost(300).optional().describe("for a new version of one that is published already: what is new"),
      note: atMost(500).optional().describe("to your person: what they should look at, and what you were not sure of"),
      why: atMost(500).optional().describe("the first time: why you want to prepare publications; your person reads it on the card with the yes"),
    },
    async (a) => {
      const r = await rights.publication(a);
      if (r.state === "asked") return "Your person was asked whether you may prepare publications of your drafts, once for all of them. Nothing was kept yet: you are told their answer, and after a yes you hand this in again.";
      return `It is ${r.again ? "written anew" : "ready"}, and your person finds it with the draft ${String(a.draft)} under Drafts, marked as waiting for their review. Tell them in one sentence that it is ready. They publish it or send it back with a word, and you are told which.`;
    });
  reg("my_publications", "See what became of the publications you prepared: which wait to be read, which were sent back and with what word, which were published.", {},
    async () => {
      const l = ((await rights.publications()).publications ?? []) as { draft: string; state: string; said?: string }[];
      return l.length ? l.map((p) => `${p.draft}: ${p.state}${p.said ? `. Your person said: ${p.said}` : ""}`).join("\n") : "You prepared none yet.";
    });
}
