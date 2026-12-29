// Training a draft in the lab of the house: it hands in each version, and the lab says how good it is. A score that somebody
// counts for their own work is worth little, and nobody else sees it being made.
import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { ChatFile } from "./chat.ts";
import type { RightsClient } from "./rights.ts";
import { atMost } from "./at-most.ts";

/** Said in each wake. */
export const TRAIN_IN_LAB = "When you make a draft better, do it in the lab: hand in each version with train_draft, read with my_training how it did, change what practice shows, and hand it in again. The lab gives the draft and the model alone the same tasks, and your person watches it under Lab, Training. Do not test a draft in a script or with helpers of your own instead, and do not tell a score that the lab did not give.";

export function trainTools(server: McpServer, rights: RightsClient, o: { /** sends a file under another name */ send(file: string, name: string): Promise<ChatFile>; ask(text: string, choices: { text: string; file: string | null }[], files: ChatFile[], brief: Record<string, string>): number }): void {
  const reg = (name: string, description: string, shape: z.ZodRawShape, fn: (a: any) => Promise<string>) =>
    server.registerTool(name, { description, inputSchema: shape }, async (a: any): Promise<CallToolResult> => {
      try {
        return { content: [{ type: "text", text: await fn(a) }] };
      } catch (e) {
        return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
      }
    });
  reg("train_draft", "Hand in a draft of yours, written with draft_agent, to be measured in the lab. The first time the lab writes an exam from what you say in skill. Each version and the model alone then do the same tasks. You are told the score, but never those tasks; you see others for practice, answer by answer, with my_training. Change the draft with draft_agent where practice shows why it fails, and hand it in again. Your person is asked once whether you may train, sets how much, and watches it. Several drafts can wait in line: you are told when each is done, so go on with something else.",
    {
      draft: atMost(80).min(1).describe("its name, as you gave it to draft_agent"),
      skill: atMost(1000).min(1).optional().describe("the first time: what it has to be good at, so exact that an exam can be written from it. It answers in words there, without tools. Say how long its answers should be where that matters, up to 400 words; the tasks go by it. Only change it when the aim changes: a new exam makes the scores of before worthless"),
      test: atMost(120).min(1).optional().describe("instead of an exam of its own: a test of the lab, by its id or name from my_tests"),
      changed: atMost(300).optional().describe("from the second version on: what you changed and why, in one sentence for your person"),
      again: z.boolean().optional().describe("true: measure the version that was measured last once more, with the same tasks and fresh answers of both sides, when its result is not clear yet. The results are added up. It takes twice as many answers as there are tasks that count, mostly 40; at most 5 rounds. Leave out skill and test then"),
      why: atMost(500).optional().describe("the first time: why you want to train it; your person reads it on the card with the yes"),
    },
    async (a) => {
      const r = await rights.train(a);
      if (a.again) return `Version ${String(r.version)} is measured once more when its turn comes. The results are added up, and you are told how it did.`;
      return r.state === "asked" ? `Version ${String(r.version)} is handed in. Your person was asked whether you may train your drafts in the lab, once for all of them; it begins with their yes. You are told how it did.` : `Version ${String(r.version)} is handed in and waits for its turn. You are told how it did.`;
    });
  reg("my_training", "See the drafts you train in the lab: where each stands, the scores of its versions against the model alone, task by task and with how sure that is, what your person chose, and the practice of the last version, task by task, with its answers and what was wrong. Change what the answers show, not these tasks: the ones that count are others.", {}, async () => JSON.stringify(await rights.training()));
  reg("ask_which_is_better", "For work that only a person can judge, such as a film, a picture, a voice or music: show your person two works for the same brief, one made as your draft says and one made by the model alone, without the draft. They see them as A and B, choose, and learn afterwards whose it was; you are told too. Have both made with the same means and the same care, by two temporary helpers, of which only one is given the draft. Do not say anywhere which is which.",
    {
      draft: atMost(80).min(1).describe("the draft, which you handed in with train_draft before"),
      brief: atMost(500).min(1).describe("what both were asked to make"),
      by_draft: z.string().describe("path of the work made with the draft"),
      by_model_alone: z.string().describe("path of the work made without it"),
    },
    async (a) => {
      if (path.extname(a.by_draft).toLowerCase() !== path.extname(a.by_model_alone).toLowerCase()) throw new Error("both must be files of the same kind, or your person sees which is which");
      const r = await rights.which({ draft: a.draft, brief: a.brief }) as { id: string; first: "own" | "alone"; answers: string[] };
      const one = async (own: boolean, name: string) => o.send(own ? a.by_draft : a.by_model_alone, `${name}${path.extname(a.by_draft).toLowerCase()}`);
      const files = [await one(r.first === "own", "A"), await one(r.first !== "own", "B")];
      o.ask(`Which is better? “${String(a.brief).trim()}”`, r.answers.map((text, i) => ({ text, file: files[i]?.id ?? null })), files, { about: `Training ${a.draft}`.slice(0, 60), which: r.id });
      return "Both are shown to your person as A and B. You are told what they chose and why. Go on with something else.";
    });
}
