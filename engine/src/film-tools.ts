// The tool with which an agent looks at a film or a sound before it hands it over, and the rule that a film is looked at first.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { Config } from "./config.ts";
import { assOf, captionsOf, editFile, RATES, srtOf, wordsOf, type Caption, type Edit, type Piece, type Word } from "./edit-file.ts";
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

/** The letters and signs that no font here can draw. Without fontconfig nothing is known, and nothing said. */
export function noFontFor(text: string, has = (hex: string) => execFileSync("fc-list", [`:charset=${hex}`, "file"], { timeout: 10_000, stdio: ["ignore", "pipe", "ignore"] }).length > 0): string[] {
  try { return [...new Set(text)].filter((c) => c > "\u024f" && !/[\p{Cf}\p{Mn}\p{Z}]/u.test(c)).slice(0, 300).filter((c) => !has(c.codePointAt(0)!.toString(16))); } catch { return []; }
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

  const at = z.number().min(0).max(86_400), piece = z.object({
    file: z.string().min(1).describe("its path in your home"), at: at.describe("the second of the timeline where it begins"), from: at.optional().describe("the second of the file to begin with; its start when left out"),
    seconds: z.number().positive().max(86_400).optional().describe("how long it stands there; to the end of the file when left out. A still picture needs it"), name: z.string().max(200).optional().describe("what it is called in the editor") });
  server.registerTool("timeline_file", {
    description: "Hand a film over so that your person can go on with it in DaVinci Resolve, Premiere Pro or Kdenlive: you say which piece of which file stands where, and get a zip with the timeline, the files it uses and the subtitles. Only cuts are in it: titles, zooms, transitions and loudness you make into the files first, or leave to your person and say so. It makes subtitles too, also alone for a finished film, as .srt for an upload or as .ass to lay them into the picture with a look that can be read, from your own list or from the times that ElevenLabs gives with a voice. The finished film itself you still make with ffmpeg.",
    inputSchema: {
      to: z.string().min(5).describe("the file to write in your home: .zip for a timeline with its files, .srt for subtitles alone, .ass for subtitles that ffmpeg lays into the picture; that one needs width and height"),
      width: z.number().int().min(16).max(16384).optional().describe("of the film, in pixels; decides how long a line of a subtitle is"), height: z.number().int().min(16).max(16384).optional(),
      fps: z.number().optional().describe(`pictures a second, the same as in most of the files: ${RATES.join(", ")}`),
      picture: z.array(z.array(piece).min(1).max(1000)).max(20).optional().describe("tracks with pictures, the lowest first; one above covers those below it"),
      sound: z.array(z.array(piece).min(1).max(1000)).max(20).optional().describe("tracks with sound, such as voice, music, effects. The sound of a film stands here too, or it is not heard"),
      captions: z.array(z.object({ at, to: at, text: z.string().min(1).max(500) })).max(5000).optional().describe("subtitles in your own words, in seconds of the film"),
      spoken: z.array(z.object({ file: z.string().min(1).describe("the JSON you saved from ElevenLabs, with alignment or words, or your own as {\"words\": [{\"text\", \"start\", \"end\"}]}. Where words have to meet what the picture shows, have each sentence spoken into a file of its own"), at: at.optional().describe("the second of the film where that sound begins; 0 when left out") })).max(200).optional().describe("subtitles from what is spoken, cut into lines for you"),
      marks: z.array(z.object({ at, text: z.string().min(1).max(200) })).max(500).optional().describe("places in the timeline with a word for the one who cuts, such as: zoom in here"),
    },
  }, async (a: any): Promise<CallToolResult> => {
    try {
      const own = (f: string) => path.resolve(config.homeDir, f.replace(/^~(?=\/|$)/, os.homedir())), to = own(a.to), zipped = /\.zip$/i.test(to), tracks = (l: Piece[][] | undefined) => (l ?? []).map((t) => t.map((p) => ({ ...p, file: own(p.file) })));
      const drawn = /\.ass$/i.test(to);
      if (!zipped && !drawn && !/\.srt$/i.test(to)) throw new Error("to has to end with .zip for a timeline, or with .srt or .ass for subtitles alone");
      if (drawn && !(a.width && a.height)) throw new Error("give the width and height of the film: letters and edges go by them");
      if (!to.startsWith(path.resolve(config.homeDir) + path.sep)) throw new Error("to has to be in your home");
      const line = a.width && a.height && a.width < a.height ? 24 : 42;
      // all of them as one voice, so that a subtitle that stays a little longer makes room for the next sound
      const words = (a.spoken ?? []).flatMap((s: { file: string; at?: number }) => {
        let v: unknown; try { v = JSON.parse(fs.readFileSync(own(s.file), "utf8")); } catch { throw new Error(`${s.file} is not there, or it is no JSON`); }
        return wordsOf(v).map((w) => ({ ...w, at: w.at + (s.at ?? 0), to: w.to + (s.at ?? 0) }));
      }).sort((x: Word, y: Word) => x.at - y.at);
      const captions: Caption[] = [...(a.captions ?? []), ...captionsOf(words, line)];
      const e: Edit = { name: path.basename(to, path.extname(to)), fps: a.fps, picture: tracks(a.picture), sound: tracks(a.sound), captions, marks: a.marks ?? [] };
      const say = (l: string[]) => ({ content: [{ type: "text" as const, text: l.join("\n") }] });
      if (!zipped) {
        if (!captions.length) throw new Error("give captions or spoken");
        if (e.picture.length || e.sound.length || e.marks.length) throw new Error("a timeline needs a file that ends with .zip");
        const lost = drawn ? noFontFor(captions.map((c) => c.text).join("")) : [];
        const s = drawn ? assOf(captions, line, a.width, a.height) : srtOf(captions, line);
        fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, "ass" in s ? s.ass : s.srt);
        return say([`${a.to} has ${captions.length} subtitles.${drawn ? ` Lay them into the film last, after zooms and cuts, in the folder they are in: ffmpeg -i film.mp4 -vf "ass=${path.basename(to)}" -c:a copy out.mp4` : ""}`, ...s.notes,
          ...(lost.length ? [`No font here has ${lost.slice(0, 12).join(" ")}${lost.length > 12 ? " and others" : ""}: boxes would stand in the film instead. Leave them out${lost.some((c) => /\p{L}/u.test(c)) ? ", or put a font that has them into ~/.local/share/fonts first" : ""}.`] : [])]);
      }
      if (!e.picture.length && !e.sound.length) throw new Error("give at least one track, in picture or sound");
      if (!(RATES as readonly number[]).includes(a.fps)) throw new Error(`give fps, one of ${RATES.join(", ")}`);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      const mine = turn.then(() => editFile(to, e, line)); turn = mine.catch(() => {});
      const r = await mine;
      return say([`${a.to} holds a timeline of ${Math.round(r.seconds * 10) / 10} seconds with ${r.files} ${r.files === 1 ? "file" : "files"}${captions.length ? ` and ${captions.length} subtitles` : ""}.`, ...r.notes,
        `Tell your person how to open it: unpack the zip, then in DaVinci Resolve File, Import, Timeline and choose timeline.otio; in Premiere Pro File, Import. When it asks where the files are, choose the folder media.${captions.length ? " subtitles.srt is brought in by itself and laid onto the timeline." : ""}${a.width && a.height ? ` The timeline does not say how large the picture is: it has to be set to ${a.width} × ${a.height}.` : ""}`]);
    } catch (e) {
      return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
    }
  });
}
