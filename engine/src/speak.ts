import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { hasFfmpeg } from "./hardware.ts";
import type { PackageReply } from "./packages.ts";

// A text spoken by a free voice that everyone here shares, on this computer. The voice and its program (Piper) are fetched outside
// of here, once; this runs them, and says when each word is heard, for subtitles and cuts.
export const LONGEST = 12_000;
const NAMES = { en: "English", de: "German", ru: "Russian" };
const MINUTES = 25;

/** In: JSON on stdin {site, model, speaker, pace, text, out}. Out: a WAV at `out`, and the words with their times on stdout.
 *  How long each sound is stands inside the model; the line with `name` makes it an answer, too, as a message of protobuf may come
 *  in two parts. The words are then laid over the sounds: a number or an address is many sounds, and its own sounds find them. */
export const PROGRAM = String.raw`
import json, re, sys, unicodedata, wave
a = json.load(sys.stdin)
sys.path.insert(0, a["site"])
import numpy as np, onnxruntime
from piper_tts.config import PiperConfig, SynthesisConfig
from piper_tts.voice import PiperVoice

data = open(a["model"], "rb").read()
# how long each sound is stands inside the model; this names it as an answer, too. A message of protobuf may come in two parts
name = b"/Ceil_output_0"
if name in data:
    def part(tag, b): return bytes([tag, len(b)]) + b
    data += part(0x3A, part(0x62, part(0x0A, name)))
options = onnxruntime.SessionOptions()
options.log_severity_level = 3
if a.get("threads"): options.intra_op_num_threads = a["threads"]
voice = PiperVoice(session=onnxruntime.InferenceSession(data, sess_options=options, providers=["CPUExecutionProvider"]), config=PiperConfig.from_dict(json.load(open(a["model"] + ".json", encoding="utf-8"))))
del data
how = SynthesisConfig(speaker_id=a.get("speaker"), length_scale=voice.config.length_scale / a.get("pace", 1))
rate = voice.config.sample_rate
sounds = lambda l: [c for p in l for c in p if unicodedata.category(c)[0] == "L" and c not in "ˈˌːˑ"]

def sound(s):
    """The same with each name as it is said; the words that are given back stay as they are written."""
    for x in a.get("say_as", []): s = re.sub(r"(?<!\w)" + re.escape(x["word"]) + r"(?!\w)", lambda _: x["as"], s)
    return s

def align(mine, said):
    """For each sound of the words alone, where it stands in what was said."""
    n, m = len(mine), len(said)
    cost = np.zeros((n + 1, m + 1), dtype=np.int32); cost[:, 0] = np.arange(n + 1); cost[0, :] = np.arange(m + 1)
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            cost[i, j] = min(cost[i - 1, j - 1] + (mine[i - 1] != said[j - 1]), cost[i - 1, j] + 1, cost[i, j - 1] + 1)
    at, i, j = [0] * n, n, m
    while i > 0:
        if j > 0 and cost[i, j] == cost[i - 1, j - 1] + (mine[i - 1] != said[j - 1]): i -= 1; j -= 1; at[i] = j
        elif j > 0 and cost[i, j] == cost[i, j - 1] + 1: j -= 1
        else: i -= 1; at[i] = min(j, m - 1)
    return at

words, now, exact = [], 0, True
with wave.open(a["out"], "wb") as f:
    f.setnchannels(1); f.setsampwidth(2); f.setframerate(rate)
    def still(seconds):
        global now
        n = int(rate * seconds); f.writeframes(b"\0\0" * n); now += n
    for block in re.split(r"\n+", a["text"]):
        for s in re.split(r"(?<=[.!?…])[\"”’)»]*\s+", block.strip()):
            tokens = [w for w in s.split() if any(c.isalnum() for c in w)]
            if not tokens: continue
            if words: still(0.25)
            begin, said, times = now, [], []
            for c in voice.synthesize(sound(s), how, include_alignments=True):
                f.writeframes(c.audio_int16_bytes)
                t = now
                if c.phoneme_alignments:
                    for p in c.phoneme_alignments:
                        for x in sounds([p.phoneme]): said.append(x); times.append((t, t + int(p.num_samples)))
                        t += int(p.num_samples)
                now += len(c.audio_int16_array)
            own = [sounds([x for l in voice.phonemize(sound(w)) for x in l]) or ["?"] for w in tokens]
            mine = [x for o in own for x in o]
            if said:
                at, k = align(mine, said), 0
                for w, o in zip(tokens, own):
                    words.append({"text": w, "start": times[at[k]][0], "end": times[at[k + len(o) - 1]][1]}); k += len(o)
            else:
                exact, k = False, 0
                for w, o in zip(tokens, own):
                    words.append({"text": w, "start": begin + (now - begin) * k // len(mine), "end": begin + (now - begin) * (k + len(o)) // len(mine)}); k += len(o)
        if words: still(0.35)
for x, y in zip(words, words[1:]): x["end"] = max(x["start"], min(x["end"], y["start"])) if y["start"] >= x["start"] else x["end"]
for w in words: w["start"] = round(w["start"] / rate, 3); w["end"] = round(w["end"] / rate, 3)
json.dump({"seconds": round(now / rate, 2), "exact": exact, "words": words}, sys.stdout, ensure_ascii=False)
`;

export type Word = { text: string; start: number; end: number };
export type Spoken = { seconds: number; exact: boolean; words: Word[] };
/** Why Python stopped. */
const lastLine = (s: string) => s.trim().split("\n").at(-1)?.slice(0, 300) ?? "";
export function speak(set: string, a: { text: string; out: string; speaker?: number; pace?: number; say_as?: { word: string; as: string }[] }, python = "python3"): Promise<Spoken> {
  const at = path.join(set, "voice");
  return new Promise((ok, no) => {
    const p = execFile(python, ["-I", "-c", PROGRAM], { timeout: MINUTES * 60_000, maxBuffer: 32 * 1024 * 1024, env: { PATH: process.env.PATH, HOME: os.homedir(), OMP_NUM_THREADS: "2" } }, (err, stdout, stderr) => {
      if (err) return no(new Error(err.killed ? `it took over ${MINUTES} minutes. Speak the text in several parts` : `the voice could not speak this: ${lastLine(stderr) || err.message.slice(0, 300)}`));
      try { ok(JSON.parse(stdout) as Spoken); } catch { no(new Error("the voice said nothing that can be read")); }
    });
    p.stdin!.on("error", () => { /* it ended before it read all: its own words say why */ });
    p.stdin!.end(JSON.stringify({ site: path.join(at, "site"), model: path.join(at, "model.onnx"), threads: Math.min(2, os.cpus().length || 1), ...a }));
  });
}
const toMp3 = (from: string, to: string) => new Promise<void>((ok, no) => { execFile("ffmpeg", ["-v", "error", "-y", "-i", from, "-codec:a", "libmp3lame", "-q:a", "2", to], { timeout: 300_000 }, (err, _o, stderr) => (err ? no(new Error(`the MP3 could not be made: ${lastLine(stderr)}`)) : ok())); });

export function speakTool(server: McpServer, homeDir: string, ask: (a: Record<string, unknown>) => Promise<PackageReply>, waits: string, by = speak): void {
  let turn: Promise<unknown> = Promise.resolve();
  server.registerTool("speak", {
    description: "Have a text spoken by a free voice, for a film or a message. It runs on this computer: no account, no cost, and the text goes nowhere. You get a sound file, and beside it a JSON with the second at which each word begins and ends, which timeline_file takes as spoken. Your person chooses the voice the first time and hears it before; after that nobody is asked. It sounds plain: where a service for voices is connected, such as ElevenLabs, use that for what your person wants to sound its best. Write the text as it is said, in whole sentences with their marks; an empty line makes a pause.",
    inputSchema: {
      text: z.string().min(1).max(LONGEST).describe("in one language; about 900 letters are a minute"),
      to: z.string().min(5).describe("the sound to write in your home, ending with .wav or .mp3; the times come beside it, as .words.json"),
      language: z.enum(["en", "de", "ru"]).describe("of the text; there are free voices for these only"),
      voice: z.string().regex(/^[a-z]{2,20}$/).optional().describe("only when your person wants a certain one: joe, linda or cori speak English, thorsten and kerstin German, denis Russian. Else the one they chose speaks"),
      pace: z.number().min(0.6).max(1.6).optional().describe("how fast: 1 is as the voice speaks by itself, 1.1 a little faster"),
      say_as: z.array(z.object({ word: z.string().regex(/^\S{1,60}$/).describe("one word of the text, as it is written there"), as: z.string().min(1).max(200).describe("how it is said, in plain words of the language") })).max(50).optional().describe("names and short forms the voice would say wrong, such as GrapesJS as grapes jay ess. The times keep the word as you wrote it, so subtitles are right"),
      why: z.string().min(1).max(500).describe("what it is for, in a sentence; your person reads it if they are asked for a voice"),
    },
  }, async (a): Promise<CallToolResult> => {
    try {
      const home = path.resolve(homeDir), to = path.resolve(home, a.to.replace(/^~(?=\/|$)/, os.homedir())), mp3 = /\.mp3$/i.test(to);
      if (!/\.(wav|mp3)$/i.test(to) || !to.startsWith(home + path.sep)) throw new Error("to has to be a file in your home that ends with .wav or .mp3");
      if (mp3 && !hasFfmpeg()) throw new Error("there is no ffmpeg here to make an MP3: take .wav");
      if (!/[\p{L}\p{N}]/u.test(a.text)) throw new Error("there is no word in this text");
      const r = await ask({ voice: a.voice ?? a.language, why: a.why }), set = r.sets?.find((s) => s.kind === "voice");
      if (r.state !== "ready" || !set) return { content: [{ type: "text", text: r.state === "fetching" ? "The voice is being downloaded, which can take some minutes. Go on with something else, then call speak again." : `${waits} It is about which voice speaks. After a yes, call speak again.` }] };
      if (!fs.existsSync(set.path)) throw new Error("The voice is here, but you can only reach it after your next start. Rest with restart: true, then call speak again");
      fs.mkdirSync(path.dirname(to), { recursive: true });
      const wav = mp3 ? `${to.slice(0, -4)}.${process.pid}.tmp.wav` : to;
      const mine = turn.then(async () => { try { const s = await by(set.path, { text: a.text, out: wav, ...(set.voice?.speaker === undefined ? {} : { speaker: set.voice.speaker }), ...(a.pace ? { pace: a.pace } : {}), ...(a.say_as?.length ? { say_as: a.say_as } : {}) }); if (mp3) await toMp3(wav, to); return s; } finally { if (mp3) fs.rmSync(wav, { force: true }); } });
      turn = mine.catch(() => {});
      const s = await mine, times = `${to.slice(0, -4)}.words.json`, rel = (p: string) => path.relative(home, p);
      fs.writeFileSync(times, JSON.stringify({ words: s.words }));
      const v = set.voice, says = v && v.language !== NAMES[a.language] ? ` ${v.name} speaks ${v.language}, so a text in another language sounds wrong.` : "";
      const text = [`${rel(to)}: ${s.seconds} seconds, spoken by ${v?.name ?? "the voice"}.${says}`,
        `${rel(times)}: when each of its ${s.words.length} words is heard${s.exact ? "" : ", roughly, as this voice does not say it exactly"}. Give both to timeline_file, or cut by them.`,
        ...(v?.credit ? [`Whoever shows this in public has to name the source. Put this line under the film or in its description: “${v.credit}”`] : []),
        "You can't hear it: names, short forms and words of another language may be said wrong. If it matters, give it in say_as as it sounds and speak the text again."].join("\n");
      return { content: [{ type: "text", text }] };
    } catch (e) {
      return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
    }
  });
}
