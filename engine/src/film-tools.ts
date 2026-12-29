// The tool with which an agent looks at a film or a sound before it hands it over, and the rule that a film is looked at first.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { Config } from "./config.ts";
import { checkFilm, saysOf, type Want } from "./film-check.ts";
import { hasFfmpeg } from "./hardware.ts";

const FILM = /\.(mp4|m4v|mov|webm|mkv)$/i;
/** Files as they were when they were looked at, in this wake: one that was made again since is a new one. */
const seen = new Set<string>();
const markOf = (file: string): string => { const s = fs.statSync(file); return `${s.size} ${s.mtimeMs} ${fs.realpathSync(file)}`; };

/** Stops films that nobody looked at from being sent. What came from its person or others is theirs, and goes on as it is. */
export function lookedAt(files: string[], home: string, can = hasFfmpeg): void {
  const got = path.join(home, "from-talk") + path.sep, l = files.filter((f) => FILM.test(f) && !f.startsWith(got) && !seen.has(markOf(f)));
  if (l.length && can()) throw new Error(`Nothing was sent. Look at ${l.map((f) => path.relative(home, f)).join(" and ")} with check_film first, as you see a film only as single pictures: give it the size and length that were asked for. Put right what it finds, or say to your person why it is meant so, and send it then`);
}

export function filmTools(server: McpServer, config: Config, can = hasFfmpeg): void {
  if (!can()) return;
  let turn: Promise<unknown> = Promise.resolve();
  server.registerTool("check_film", {
    description: "Look at a film or a sound of yours before you hand it over, always when it is finished and again after you changed it. It measures what you cannot see in single pictures: size, length, whether it plays everywhere, how loud it is, black pictures, silence, and text that may run out of the picture. You get what is wrong, what may be meant, and a few pictures of it. Say what was asked for, so that it is held against that. It is light, and for a film of a minute it takes well under a minute on most computers. It says nothing about whether the film is good.",
    inputSchema: {
      file: z.string().min(1).describe("its path in your home"),
      width: z.number().int().min(2).max(16384).optional().describe("in pixels, as it was asked for; with height"),
      height: z.number().int().min(2).max(16384).optional(),
      seconds: z.number().positive().optional().describe("how long it was asked to be; half a second more or less is fine"),
      at_most: z.number().positive().optional().describe("instead of seconds, when only the longest length is given, such as 60 for a short film on YouTube"),
      sound: z.boolean().optional().describe("true when it has to have sound, false when it must have none"),
    },
  }, async (a: any): Promise<CallToolResult> => {
    try {
      const file = path.resolve(config.homeDir, a.file.replace(/^~(?=\/|$)/, os.homedir()));
      if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) throw new Error(`there is no file ${a.file}`);
      if ((a.width === undefined) !== (a.height === undefined)) throw new Error("give width and height together");
      const { file: _, ...want } = a as { file: string } & Want, mark = markOf(file);
      // one at a time, as a small computer gets hot
      const mine = turn.then(() => checkFilm(file, want)); turn = mine.catch(() => {});
      // one that cannot be looked at may be sent all the same: it was tried
      const f = await mine.finally(() => seen.add(mark));
      return { content: [{ type: "text", text: saysOf(path.basename(file), f, want) }, ...(f.sheet ? [{ type: "image" as const, data: f.sheet.jpeg.toString("base64"), mimeType: "image/jpeg" }] : [])] };
    } catch (e) {
      return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
    }
  });
}
