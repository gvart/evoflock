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
export const TRAIN_IN_LAB = "When you make a draft better, do it in the lab: hand in each version with train_draft, read with my_training how it did, and with part: practice where it fails, change that, and hand it in again. The lab gives the draft and the model alone the same tasks, and your person watches it under Lab, Training. For a draft that makes films, pictures or sounds give work: the lab then has the works made on both sides and shows them to your person, who chooses without knowing whose is whose. Do not test a draft in a script or with helpers of your own instead, and do not tell a score that the lab did not give. The lab says when it goes on, and tells you when a result is there: do not look again and again. A step of a project that needs the result rests until then with project_step, do wait.";

/** What was asked for, of all that the lab tells of a draft. */
export function partOf(all: unknown, part: "score" | "pairs" | "practice" | "both" | undefined): unknown {
  const drafts = (all as { drafts?: unknown } | null)?.drafts;
  if (part === undefined || !Array.isArray(drafts)) return all;
  return { ...(all as object), drafts: drafts.map((d: Record<string, any>) => {
    const { draft, state, for: aim, versions, practice, chosen, ...rest } = d;
    const list = (Array.isArray(versions) ? versions : []) as Record<string, unknown>[];
    if (part === "practice") return { draft, state, practice: practice ?? [], ...(practice ? {} : { why: "there is no practice of it: it was not measured yet, or it is judged by its work" }) };
    if (part === "pairs") return { draft, state, versions: list.map((v) => ({ version: v.version, pairs: v.pairs ?? [] })), ...(chosen ? { chosen } : {}) };
    const score = { draft, for: aim, state, ...rest, versions: part === "both" ? list : list.map(({ pairs, ...v }) => (Array.isArray(pairs) ? { ...v, your_draft_chosen: pairs.filter((p) => p.result === "your draft").length, model_alone_chosen: pairs.filter((p) => p.result === "the model alone").length, pairs: pairs.length } : v)) };
    return { ...score, ...(part === "both" && chosen ? { chosen } : {}), ...(practice ? { more: `my_training with part: practice shows its ${practice.length} tasks for practice, with the answers` } : {}) };
  }) };
}

export function trainTools(server: McpServer, rights: RightsClient, o: { /** sends a file under another name */ send(file: string, name: string): Promise<ChatFile>; ask(text: string, choices: { text: string; file: string | null }[], files: ChatFile[], brief: Record<string, string>): number }): void {
  const reg = (name: string, description: string, shape: z.ZodRawShape, fn: (a: any) => Promise<string>) =>
    server.registerTool(name, { description, inputSchema: shape }, async (a: any): Promise<CallToolResult> => {
      try {
        return { content: [{ type: "text", text: await fn(a) }] };
      } catch (e) {
        return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
      }
    });
  reg("train_draft", "Hand in a draft of yours, written with draft_agent, to be measured in the lab. The first time the lab writes an exam from what you say in skill. Each version and the model alone then do the same tasks. You are told the score, but never those tasks; you see others for practice, answer by answer, with my_training and part: practice. Change the draft with draft_agent where practice shows why it fails, and hand it in again. What only a person can judge, a film, a picture or a sound, is trained by its work instead: give work, and for each version the lab writes new briefs, has each made once with your draft and once by the model alone, with the same model, programs and time, and your person chooses the better one in Talk without knowing whose is whose. Then you are told what they chose and why, and get both files. Your person is asked once whether you may train, sets how much, and watches it. Several drafts can wait in line: you are told when each is done, so go on with something else.",
    {
      draft: atMost(80).min(1).describe("its name, as you gave it to draft_agent"),
      skill: atMost(1000).min(1).optional().describe("the first time: what it has to be good at, so exact that an exam can be written from it. It answers in words there, without tools. Say how long its answers should be where that matters, up to 400 words; the tasks go by it. Only change it when the aim changes: a new exam makes the scores of before worthless"),
      test: atMost(120).min(1).optional().describe("instead of an exam of its own: a test of the lab, by its id or name from my_tests"),
      work: z.object({
        kind: z.enum(["film", "picture", "sound"]).describe("film: an mp4; picture: a png; sound: an mp3"),
        pairs: z.union([z.literal(1), z.literal(3), z.literal(5)]).optional().describe("how many briefs for each version, each made twice; else 3"),
        minutes: z.union([z.literal(5), z.literal(15), z.literal(30)]).optional().describe("for one work; else 15"),
        programs: z.array(atMost(200).min(1)).max(5).optional().describe("folders in your home folder with programs or models that the work needs, such as tools/blender; both sides get a copy of them in programs/. ffmpeg is there anyway. Both work without internet and without your connections, so a voice that speaks needs its program here"),
      }).optional().describe("instead of an exam: judge it by what it makes. Say in skill what it has to be good at making. With 3 pairs of 15 minutes a version takes up to 90 minutes, as one work is made after the other. Later versions keep it; give it again only to change it"),
      changed: atMost(300).optional().describe("from the second version on: what you changed and why, in one sentence for your person"),
      again: z.boolean().optional().describe("true: measure the version that was measured last once more, with the same tasks and fresh answers of both sides, when its result is not clear yet. The results are added up. It takes twice as many answers as there are tasks that count, mostly 40; at most 5 rounds. Of a draft that is judged by its work it makes as many pairs once more, with new briefs, at most 15 for a version. Leave out skill, test and work then"),
      why: atMost(500).optional().describe("the first time: why you want to train it; your person reads it on the card with the yes"),
    },
    async (a) => {
      const r = await rights.train(a);
      if (a.again && r.work) return `Version ${String(r.version)} makes more pairs when its turn comes. Your person chooses between them in Talk, and you are told what they chose.`;
      if (a.again) return `Version ${String(r.version)} is measured once more when its turn comes. The results are added up, and you are told how it did.`;
      return r.state === "asked" ? `Version ${String(r.version)} is handed in. Your person was asked whether you may train your drafts in the lab, once for all of them; it begins with their yes. You are told how it did.` : `Version ${String(r.version)} is handed in and ${typeof r.says === "string" ? r.says : "waits for its turn"}. ${r.work ? "The lab makes the pairs, your person chooses in Talk, and you are told what they chose and why." : "You are told how it did."}`;
    });
  reg("my_training", "See the drafts you train in the lab. Without draft: a short list, where each stands, when a waiting one goes on, and its last score. With draft: where that one stands: the scores of its versions against the model alone, with how sure that is, and what your person chose. With part you get one thing of it only. practice is long: every task of the last version with its answers and what was wrong; ask for it when you are about to change the draft. Change what the answers show, not these tasks: the ones that count are others.", { draft: atMost(80).min(1).optional().describe("the name of one, to read more of it"), part: z.enum(["score", "pairs", "practice"]).optional().describe("with draft: score, of its versions; pairs, what your person chose; practice, the tasks for practice with their answers. Without it: score and pairs") }, async (a) => {
    if (a.part !== undefined && a.draft === undefined) throw new Error("part goes with draft: say of which one");
    return JSON.stringify(partOf(await rights.training(a.draft), a.draft === undefined ? undefined : a.part ?? "both"), null, 1);
  });
  reg("ask_which_is_better", "For two works that you have already, or of a kind that the lab cannot make: show your person two works for the same brief, one made as your draft says and one made by the model alone, without the draft. They see them as A and B, choose, and learn afterwards whose it was; you are told too. For films, pictures and sounds use train_draft with work instead: there the lab makes both, so your person can trust that they had the same means. Here, have both made with the same means and the same care, by two temporary helpers, of which only one is given the draft. Do not say anywhere which is which.",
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
