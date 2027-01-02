import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { hasFfmpeg } from "./hardware.ts";
import { browserAt, type PackageReply } from "./packages.ts";
import { browserHere, DOES, filmPage, LONGEST, type Shoot, type Step } from "./page-film.ts";

/** What a step lacks, before a film of minutes ends at it. */
export function readSteps(l: Step[]): void {
  l.forEach((s, i) => {
    const bad = (why: string) => { throw new Error(`step ${i + 1}, ${s.do}: ${why}`); };
    if (["click", "type", "point"].includes(s.do) && !s.on) bad("say with on what it is about, by the words on it or a CSS selector");
    if (["type", "press", "open"].includes(s.do) && !s.text) bad(`say with text ${s.do === "type" ? "what is typed" : s.do === "press" ? "which key" : "which page"}`);
  });
  const all = l.reduce((n, s) => n + (s.seconds ?? 1), 0);
  if (all > LONGEST) throw new Error(`these steps take over ${LONGEST / 60} minutes: make several films and put them together`);
}

export function pageFilmTool(server: McpServer, homeDir: string, ask: (a: Record<string, unknown>) => Promise<PackageReply>, waits: string, can = hasFfmpeg, here = browserHere): void {
  if (!can()) return;
  let turn: Promise<unknown> = Promise.resolve();
  server.registerTool("film_page", {
    description: "Film a page in the browser while a drawn pointer does what you say, at the speed of a person: for a video that shows a website or a tool, or to show your person what you built. You get an MP4 without sound, the second at which each step began and where on the picture it was, so that you can lay a voice, sounds and subtitles over it, and the last picture. Give the steps that matter a zoom: the picture glides near and back out. Titles, lower thirds and drawings that move can be filmed too: write them as a page with CSS animations, and film it with pointer false. Only pages can be filmed, no other programs. Nobody is signed in there. Try the steps with a small film first. The first time your person may be asked, as the home has to fetch a browser.",
    inputSchema: {
      page: z.string().min(1).max(2000).describe("an address with http, such as of a server you started, or the path of an HTML file in your home"),
      to: z.string().min(5).describe("the film to write in your home, ending with .mp4"),
      steps: z.array(z.object({
        do: z.enum(DOES),
        on: z.string().min(1).max(300).optional().describe("for click, type, point and scroll: the words on it, or a CSS selector"),
        text: z.string().max(2000).optional().describe("for type what is typed, for press a key such as Enter or Control+K, for open a page"),
        seconds: z.number().min(0).max(60).optional().describe("how long wait, scroll, point or the typing takes"),
        pixels: z.number().int().min(-20_000).max(20_000).optional().describe("for scroll without on: how far down, less than 0 for up"),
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
      const o: Shoot = { page: a.page, width: (a.width ?? 1920) & ~1, height: (a.height ?? 1080) & ~1, scale: a.scale ?? 1.5, fps: a.fps ?? 30, steps: a.steps, ...(a.pointer === false ? { pointer: false } : {}) };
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
      const text = [`${a.to}: ${r.seconds} seconds, ${o.width} × ${o.height}, no sound.${r.stopped ? ` It ends early. ${r.stopped}.` : ""}`,
        ...(r.pictures && r.pictures < o.fps * 0.6 ? [`This computer drew only about ${r.pictures} pictures a second, so movement is not smooth: take a smaller width and height, or fps 25.`] : []),
        `When each step began, and where it was done (from the left, from the top, width, height, in pixels of the film${o.steps.some((s) => (s.zoom ?? 1) > 1) ? " as it is without a zoom" : ""}):`, ...r.steps.map((s) => `${s.at} s ${s.what}${s.clicked === undefined ? "" : `, clicked at ${s.clicked} s`}${s.where ? ` [${s.where.join(", ")}]` : ""}`)].join("\n");
      return { ...(r.stopped ? { isError: true } : {}), content: [{ type: "text", text }, { type: "image", data: r.last.toString("base64"), mimeType: "image/jpeg" }] };
    } catch (e) {
      return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
    }
  });
}
