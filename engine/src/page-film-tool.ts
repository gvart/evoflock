import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { hasFfmpeg } from "./hardware.ts";
import { mediaOf } from "./edit-file.ts";
import { browserAt, type PackageReply } from "./packages.ts";
import { browserHere, DOES, filmPage, LONGEST, type Shoot, type Step } from "./page-film.ts";

/** What a step lacks, before a film of minutes ends at it. */
export function readSteps(l: Step[]): void {
  l.forEach((s, i) => {
    const bad = (why: string) => { throw new Error(`step ${i + 1}, ${s.do}: ${why}`); };
    if (["click", "drag", "type", "point"].includes(s.do) && !s.on) bad("say with on what it is about, by the words on it or a CSS selector");
    if (s.do === "drag" && !s.onto && !s.right && !s.pixels) bad("say with onto where it is let go, or with right and pixels how far it goes");
    if (["type", "press", "open"].includes(s.do) && !s.text) bad(`say with text ${s.do === "type" ? "what is typed" : s.do === "press" ? "which key" : "which page"}`);
  });
  const all = Math.max(l.reduce((n, s) => n + (s.seconds ?? 1), 0), l.reduce((n, s) => n + (s.say?.seconds ?? 0), 0));
  if (all > LONGEST) throw new Error(`these steps take over ${LONGEST / 60} minutes: make several films and put them together`);
}

export function pageFilmTool(server: McpServer, homeDir: string, ask: (a: Record<string, unknown>) => Promise<PackageReply>, waits: string, can = hasFfmpeg, here = browserHere): void {
  if (!can()) return;
  let turn: Promise<unknown> = Promise.resolve();
  server.registerTool("film_page", {
    description: "Film a page in the browser while a drawn pointer does what you say, at the speed of a person: for a video that shows a website or a tool, or to show your person what you built. You get an MP4, the second at which each step began and where on the picture it was, so that you can lay sounds and subtitles over it, and the last picture. For a film that explains, have each sentence spoken into a file first and give it to the step it belongs to with say: the film goes at the speed of the voice and has it in it. Give the steps that matter a zoom: the picture glides near and back out. Titles, lower thirds and drawings that move can be filmed too: write them as a page with CSS animations, and film it with pointer false. Only pages can be filmed, no other programs. Nobody is signed in there. Try the steps with a small film first. The first time your person may be asked, as the home has to fetch a browser.",
    inputSchema: {
      page: z.string().min(1).max(2000).describe("an address with http, such as of a server you started, or the path of an HTML file in your home"),
      to: z.string().min(5).describe("the film to write in your home, ending with .mp4"),
      steps: z.array(z.object({
        do: z.enum(DOES),
        on: z.string().min(1).max(300).optional().describe("for click, drag, type, point and scroll: the words on it, or a CSS selector; also in a frame of the same site"),
        text: z.string().max(2000).optional().describe("for type what is typed, for press a key such as Enter or Control+K, for open a page"),
        seconds: z.number().min(0).max(60).optional().describe("how long wait, scroll, drag, point or the typing takes"),
        pixels: z.number().int().min(-20_000).max(20_000).optional().describe("for scroll without on, and for drag without onto: how far down, less than 0 for up"),
        onto: z.string().min(1).max(300).optional().describe("for drag: what it is let go on, by the words on it or a CSS selector"),
        right: z.number().int().min(-20_000).max(20_000).optional().describe("for drag without onto, such as of a slider: how far to the right, less than 0 for left"),
        times: z.literal(2).optional().describe("for click: a double click"),
        also: z.string().min(1).max(300).optional().describe("with zoom: something else that has to stay in the picture, by its words or a CSS selector, such as what changes when a setting is pressed"),
        say: z.string().min(1).max(500).optional().describe("a sound in your home that is heard from this step on, such as a sentence of speak. Steps after it go on while it is heard; the next step with a say waits until it is over. So what is said and what is seen fit, and nothing stands still"),
        zoom: z.number().min(1).max(4).optional().describe("how near the picture is while this step is done, such as 1.6, or 1.2 in an upright film, which is narrow; a step without it shows the whole page again. wait with zoom stays near what came before. Go out again where something else on the page changes"),
      })).min(1).max(100),
      width: z.number().int().min(320).max(3840).optional().describe("of the film; 1920 when left out"), height: z.number().int().min(320).max(3840).optional().describe("1080 when left out"),
      scale: z.number().min(1).max(4).optional().describe("how much larger everything on the page is drawn, so that it can be read in a video; 1.5 when left out. A film of 1080 × 1920 with 2.5 shows the page as a phone does"),
      fps: z.union([z.literal(25), z.literal(30), z.literal(60)]).optional().describe("pictures a second; 30 when left out"),
      pointer: z.boolean().optional().describe("false when no pointer is drawn; animations of the page begin with the film"),
      why: z.string().min(1).max(500).describe("what the film is for, in a sentence; your person reads it if they are asked for the browser"),
    },
  }, async (a): Promise<CallToolResult> => {
    try {
      const to = path.resolve(homeDir, a.to.replace(/^~(?=\/|$)/, os.homedir()));
      if (!/\.mp4$/i.test(to) || !to.startsWith(path.resolve(homeDir) + path.sep)) throw new Error("to has to be a file in your home that ends with .mp4");
      const o: Shoot = { page: a.page, width: (a.width ?? 1920) & ~1, height: (a.height ?? 1080) & ~1, scale: a.scale ?? 1.5, fps: a.fps ?? 30, steps: [], ...(a.pointer === false ? { pointer: false } : {}) };
      // what is said is in files: how long each is decides when the film goes on
      o.steps = await Promise.all(a.steps.map(async ({ say, ...s }): Promise<Step> => {
        if (!say) return s;
        const file = path.resolve(homeDir, say.replace(/^~(?=\/|$)/, os.homedir()));
        if (!fs.existsSync(file)) throw new Error(`there is no sound ${say}`);
        const m = await mediaOf(file, AbortSignal.timeout(30_000));
        if (!m.sound || !(m.seconds > 0)) throw new Error(`${say} is no sound`);
        return { ...s, say: { file, seconds: m.seconds } };
      }));
      readSteps(o.steps);
      let program = here();
      if (!program) {
        const r = await ask({ browser: true, why: a.why }), set = r.sets?.find((s) => s.kind === "browser");
        if (r.state !== "ready" || !set) return { content: [{ type: "text", text: r.state === "fetching" ? "The browser is being fetched, which can take some minutes. Go on with something else, then call film_page again." : `${waits} It is about the browser. After a yes, call film_page again.` }] };
        if (!fs.existsSync(set.path)) throw new Error("The browser is here, but you can only see it after your next start. Rest with restart: true, then call film_page again");
        program = browserAt(set.path, os.homedir());
      }
      fs.mkdirSync(path.dirname(to), { recursive: true });
      const with_ = program, mine = turn.then(() => filmPage(with_, to, o, homeDir)); turn = mine.catch(() => {});
      const r = await mine;
      const text = [`${a.to}: ${r.seconds} seconds, ${o.width} × ${o.height}, ${r.steps.some((s) => s.said !== undefined) ? "with what is said" : "no sound"}.${r.stopped ? ` It ends early. ${r.stopped}.` : ""}`,
        ...(r.pictures && r.pictures < o.fps * 0.6 ? [`This computer drew only about ${r.pictures} pictures a second, so movement is not smooth: take a smaller width and height, or fps 25.`] : []),
        ...(r.steps.some((s) => s.said !== undefined) ? [`Where each sound begins, for spoken and sound of timeline_file: ${r.steps.flatMap((s, i) => (s.said === undefined ? [] : [`${a.steps[i]!.say} at ${s.said.toFixed(2)} s`])).join(", ")}.`] : []),
        `When each step began, and where it was done (from the left, from the top, width, height, in pixels of the film${o.steps.some((s) => (s.zoom ?? 1) > 1) ? " as it is without a zoom" : ""}):`, ...r.steps.map((s) => `${s.at} s ${s.what}${s.clicked === undefined ? "" : `, clicked at ${s.clicked} s`}${s.where ? ` [${s.where.join(", ")}]` : ""}`)].join("\n");
      return { ...(r.stopped ? { isError: true } : {}), content: [{ type: "text", text }, { type: "image", data: r.last.toString("base64"), mimeType: "image/jpeg" }] };
    } catch (e) {
      return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
    }
  });
}
