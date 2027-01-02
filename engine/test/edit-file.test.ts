// A cut that goes on in an editor: pieces in their places, subtitles, and all files in one zip.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { crc32 } from "node:zlib";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { loadConfig } from "../src/config.ts";
import { noFontFor } from "../src/film-tools.ts";
import { captionsOf, clockSeconds, lines, srtOf, timelineOf, wordsOf, type Edit, type Media } from "../src/edit-file.ts";
import { filmTools } from "../src/film-tools.ts";
import { hasFfmpeg } from "../src/hardware.ts";

const film: Media = { picture: true, sound: true, still: false, seconds: 10, fps: 25, uneven: false, start: 0 };
const edit = (o: Partial<Edit>): Edit => ({ name: "cut", fps: 25, picture: [], sound: [], captions: [], marks: [], ...o });
const named = (m: Record<string, Partial<Media>>) => new Map(Object.entries(m).map(([k, v]) => [k, { as: `media/${k}`, media: { ...film, ...v } }]));

test("pieces stand where they were put, with gaps between them, and begin on a camera's own clock", () => {
  const t = timelineOf(edit({ picture: [[{ file: "b c.mp4", at: 3, from: 1, seconds: 2 }, { file: "a.mp4", at: 0, seconds: 2 }], [{ file: "p.png", at: 1, seconds: 1.5 }]], sound: [[{ file: "a.mp4", at: 0 }]], marks: [{ at: 2, text: "zoom in" }] }),
    named({ "a.mp4": {}, "b c.mp4": { start: 3600 }, "p.png": { still: true, sound: false, seconds: 0, fps: 0 } }));
  const o = JSON.parse(t.json), [v1, v2, s1] = o.tracks.children, where = (c: any) => [c.OTIO_SCHEMA, c.source_range.start_time.value, c.source_range.duration.value];
  assert.deepEqual(v1.children.map(where), [["Clip.1", 0, 50], ["Gap.1", 0, 25], ["Clip.1", 90025, 50]]);
  assert.equal(v1.children[2].media_reference.target_url, "media/b%20c.mp4");
  assert.deepEqual([v2.children.map(where), s1.kind, s1.children.map(where)], [[["Gap.1", 0, 25], ["Clip.1", 0, 38]], "Audio", [["Clip.1", 0, 250]]]);
  assert.deepEqual([t.seconds, o.tracks.markers[0].name, t.notes], [10, "zoom in", []]);
});

test("pieces one after another leave no gap at a crooked number of pictures", () => {
  const l = Array.from({ length: 30 }, (_, i) => ({ file: "a.mp4", at: i * 0.337, seconds: 0.337 }));
  const t = JSON.parse(timelineOf(edit({ fps: 29.97, picture: [l] }), named({ "a.mp4": { fps: 30000 / 1001, seconds: 20 } })).json);
  assert.equal(t.tracks.children[0].children.length, 30);
  assert.equal(t.tracks.children[0].children[0].source_range.duration.rate, 30000 / 1001);
});

test("what can't be is refused, and what an editor trips over is said", () => {
  const go = (p: Partial<Edit>, m: Partial<Media> = {}) => timelineOf(edit(p), named({ "a.mp4": m }));
  assert.throws(() => go({ picture: [[{ file: "a.mp4", at: 0, from: 8, seconds: 3 }]] }), /is 10 s long, so it can't give 3 s from 8 s on/);
  assert.throws(() => go({ picture: [[{ file: "a.mp4", at: 0, seconds: 3 }, { file: "a.mp4", at: 2, seconds: 3 }]] }), /begins before the piece in front of it ends, at 3 s/);
  assert.throws(() => go({ sound: [[{ file: "a.mp4", at: 0 }]] }, { sound: false }), /has no sound, and it stands in sound 1/);
  assert.throws(() => go({ picture: [[{ file: "a.mp4", at: 0 }]] }, { still: true }), /how long the picture/);
  assert.throws(() => go({ picture: [[{ file: "a.mp4", at: 0 }]], marks: [{ at: 11, text: "x" }] }), /after the end/);
  assert.match(go({ picture: [[{ file: "a.mp4", at: 0 }]] }, { uneven: true }).notes[0]!, /sound drifts away[\s\S]*fps=25/);
  assert.match(go({ picture: [[{ file: "a.mp4", at: 0 }]] }, { fps: 60 }).notes[0]!, /60 pictures a second and the timeline 25/);
});

test("clocks of cameras", () => {
  assert.equal(clockSeconds("01:00:00:12", 24), 3600.5);
  assert.equal(Math.round(clockSeconds("01:00:00;00", 30000 / 1001) * 1000), 3599996);
  assert.equal(clockSeconds(undefined, 25), 0);
});

/** As ElevenLabs answers: every letter takes 0.05 seconds. */
const spoken = (text: string) => ({ audio_base64: "", alignment: { characters: [...text], character_start_times_seconds: [...text].map((_, i) => i * 0.05), character_end_times_seconds: [...text].map((_, i) => (i + 1) * 0.05) } });

test("a spoken text becomes subtitles: a new one after each sentence, never more than two lines, and none over another", () => {
  const l = captionsOf(wordsOf(spoken("Hello there. This is a tool that cuts a film to the words of a voice, and it does so without anybody at the keys, all night long if you like.")), 42, 10);
  assert.deepEqual(l[0], { at: 10, to: 10.65, text: "Hello there." });
  assert.ok(l.length === 3 && l.every((c, i) => c.text.split("\n").length <= 2 && c.text.split("\n").every((t) => t.length <= 42) && (!l[i + 1] || c.to <= l[i + 1]!.at)), JSON.stringify(l));
  assert.match(srtOf(l, 42).srt, /^1\n00:00:10,000 --> 00:00:10,650\nHello there\.\n\n2\n/);
  assert.deepEqual(wordsOf({ words: [{ text: "Hi", start: 0, end: 0.2, type: "word" }, { text: " ", start: 0.2, end: 0.3, type: "spacing" }] }), [{ text: "Hi", at: 0, to: 0.2 }]);
  // no word or two are left over at the end of a sentence
  assert.deepEqual(captionsOf(wordsOf(spoken("Press remind me, and Tide tells you before it is high.")), 24).map((c) => c.text.replace("\n", " ")), ["Press remind me,", "and Tide tells you before it is high."]);
  assert.ok(captionsOf(wordsOf(spoken("これは映画を言葉に合わせて切る道具です。誰も鍵盤の前にいなくても動きます。")), 12).every((c) => c.text.split("\n").length <= 2 && c.text.split("\n").every((t) => t.length <= 12)));
  assert.throws(() => wordsOf({ a: 1 }), /no times of words/);
  assert.equal(lines("one two three four five six", 15), "one two three\nfour five six");
});

test("subtitles over each other are refused, and ones nobody can read are named", () => {
  assert.throws(() => srtOf([{ at: 0, to: 2, text: "a" }, { at: 1, to: 3, text: "b" }], 42), /still there at 1 s/);
  assert.throws(() => srtOf([{ at: 2, to: 1, text: "a" }], 42), /ends before it begins/);
  assert.match(srtOf([{ at: 0, to: 1, text: "this is far too much to be read in a second by anybody" }], 42).notes[0]!, /over 21 letters a second, at 0 s/);
});

test("the tool gives one zip that opens, with the files as they were", { skip: hasFfmpeg() ? false : "ffmpeg is not on this computer" }, async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "edit-"));
  test.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const [a, b] = InMemoryTransport.createLinkedPair(), server = new McpServer({ name: "t", version: "1" }), client = new Client({ name: "t", version: "1" });
  filmTools(server, { ...loadConfig(home, {}), homeDir: home });
  await Promise.all([server.connect(a), client.connect(b)]);
  const use = async (args: object) => { const r = await client.callTool({ name: "timeline_file", arguments: args as any }) as any; return { text: r.content[0].text as string, bad: !!r.isError }; };
  for (const d of ["one", "two"]) { fs.mkdirSync(path.join(home, d)); execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `color=${d === "one" ? "red" : "blue"}:s=64x36:r=25:d=2`, "-f", "lavfi", "-i", "sine=d=2", "-c:v", "libx264", "-preset", "ultrafast", "-timecode", "01:00:00:00", path.join(home, d, "shot.mov")]); }
  fs.writeFileSync(path.join(home, "voice.json"), JSON.stringify(spoken("Hello there. This is it.")));
  const args = { to: "out/cut.zip", fps: 25, width: 64, height: 36, picture: [[{ file: "one/shot.mov", at: 0, seconds: 1 }, { file: "two/shot.mov", at: 1 }]], sound: [[{ file: "one/shot.mov", at: 0 }]], spoken: [{ file: "voice.json" }] };
  const r = await use(args);
  assert.equal(r.bad, false, r.text);
  assert.match(r.text, /timeline of 3 seconds with 2 files and 2 subtitles[\s\S]*choose timeline\.otio[\s\S]*64 × 36/);
  const z = fs.readFileSync(path.join(home, "out/cut.zip")), got = new Map<string, Buffer>();
  for (let p = 0; z.readUInt32LE(p) === 0x04034b50;) { const n = z.readUInt16LE(p + 26), size = z.readUInt32LE(p + 18), name = z.toString("utf8", p + 30, p + 30 + n), d = z.subarray(p + 30 + n, p + 30 + n + size); assert.equal(crc32(d), z.readUInt32LE(p + 14)); got.set(name, d); p += 30 + n + size; }
  assert.deepEqual([...got.keys()], ["cut/timeline.otio", "cut/subtitles.srt", "cut/media/shot.mov", "cut/media/shot-2.mov"]);
  assert.deepEqual(got.get("cut/media/shot-2.mov"), fs.readFileSync(path.join(home, "two/shot.mov")));
  assert.equal(JSON.parse(got.get("cut/timeline.otio")!.toString()).tracks.children[0].children[1].source_range.start_time.value, 90000);
  if (process.env.KEEP_ZIP) fs.copyFileSync(path.join(home, "out/cut.zip"), process.env.KEEP_ZIP);
  assert.match((await use({ to: "voice.srt", spoken: [{ file: "voice.json" }] })).text, /voice\.srt has 2 subtitles/);
  // sentences spoken into files of their own: the short last one of the first gives way to the second
  fs.writeFileSync(path.join(home, "one.json"), JSON.stringify(spoken("The water. Hi.")));
  assert.match((await use({ to: "voice.srt", spoken: [{ file: "one.json" }, { file: "one.json", at: 0.9 }] })).text, /voice\.srt has 4 subtitles/);
  // the same, laid into a picture: a box behind the words, and nothing outside of it
  assert.match((await use({ to: "voice.ass", captions: [{ at: 0, to: 1, text: "A" }] })).text, /width and height/);
  assert.match((await use({ to: "voice.ass", width: 640, height: 360, captions: [{ at: 0, to: 1, text: "Hello {there}" }] })).text, /ass=voice\.ass/);
  const pic = execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=white:s=640x360:d=1", "-vf", "ass=voice.ass,format=gray", "-frames:v", "1", "-f", "rawvideo", "-"], { cwd: home }), dark = (y: number) => pic.subarray(y * 640, (y + 1) * 640).filter((v) => v < 120).length;
  assert.equal(dark(200), 0); assert.ok(Math.max(...Array.from({ length: 60 }, (_, i) => dark(290 + i))) > 80, "a dark box stands low in the picture"); assert.equal(dark(352), 0);
  assert.match((await use({ ...args, fps: 26 })).text, /give fps, one of/);
  assert.match((await use({ ...args, to: "../cut.zip" })).text, /in your home/);
  assert.match((await use({ ...args, picture: [[{ file: "voice.json", at: 0 }]] })).text, /can't stand on a timeline/);
  assert.match((await use({ to: "a.srt" })).text, /give captions or spoken/);
});

test("letters that no font here has are named, and plain ones are not looked up", () => {
  const asked: string[] = [];
  assert.deepEqual(noFontFor("Łódź, Husum\n🎉 日本 日 Привет", (hex) => { asked.push(hex); return hex.length === 3; }), ["🎉", "日", "本"]);
  assert.equal(asked.includes("142"), false); assert.ok(asked.includes("41f"));
  assert.deepEqual(noFontFor("日", () => { throw new Error("no fc-list here"); }), []);
});
