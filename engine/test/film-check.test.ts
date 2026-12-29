// The look at a film before it is handed over. What is measured is tried with films that are made here, where ffmpeg is.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { sendFiles } from "../src/chat-tools.ts";
import { loadConfig } from "../src/config.ts";
import { checkFilm, cutAt, saysOf } from "../src/film-check.ts";
import { filmTools, lookedAt } from "../src/film-tools.ts";
import { hasFfmpeg } from "../src/hardware.ts";

const skip = hasFfmpeg() ? false : "ffmpeg is not on this computer";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "film-"));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
function make(name: string, picture: string | null, sound: string | null, more: string[] = []): string {
  const to = path.join(dir, name);
  execFileSync("ffmpeg", ["-v", "error", "-y", ...(picture ? ["-f", "lavfi", "-i", picture] : []), ...(sound ? ["-f", "lavfi", "-i", sound] : []), ...(picture ? ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"] : []), ...more, to]);
  return to;
}
const TONE = "sine=f=300:d=4:r=48000,volume=2.5", BLUE = "color=0x204060:s=640x360:r=25:d=4";
/** Bars as high as a line of text, from one place to another. */
const bars = (from: number, to: number, y = 250) => Array.from({ length: Math.floor((to - from) / 14) }, (_, i) => `drawbox=x=${from + i * 14}:y=${y}:w=7:h=26:c=white:t=fill`).join(",");

test("a film as it was asked for has nothing wrong, and what nobody can measure is said", { skip }, async () => {
  const want = { width: 640, height: 360, seconds: 4, sound: true }, f = await checkFilm(make("good.mp4", `${BLUE},${bars(200, 440)}`, TONE), want);
  assert.deepEqual([f.wrong, f.look, f.sparse], [[], [], false]);
  assert.match(f.is, /^4 seconds, 640 × 360 pixels, 25 pictures a second, h264 \(yuv420p\), sound aac, mono/);
  assert.equal(f.sheet!.at.length, 4);
  assert.deepEqual([...f.sheet!.jpeg.subarray(0, 2)], [0xff, 0xd8]);
  assert.match(saysOf("good.mp4", f, want), /As it should be: the size, the length, that it plays everywhere, no black pictures[\s\S]*cannot tell whether a movement looks good/);
  assert.match(saysOf("good.mp4", f, {}), /did not say what was asked for/);
});

test("another form than was asked for is wrong, and so is a film that phones cannot show", { skip }, async () => {
  const f = await checkFilm(make("form.mp4", BLUE, null, ["-pix_fmt", "yuv444p"]), { width: 360, height: 640, seconds: 6, sound: true });
  assert.deepEqual(f.wrong.map((x) => x.split(/[,.]/)[0]), ["It has 640 × 360 pixels", "It is 4 seconds long", "Its colors are stored as yuv444p", "It has no sound"]);
  assert.match((await checkFilm(path.join(dir, "form.mp4"), { at_most: 3 })).wrong[0]!, /may have 3 seconds at most/);
  await assert.rejects(checkFilm((fs.writeFileSync(path.join(dir, "half.mp4"), fs.readFileSync(path.join(dir, "form.mp4")).subarray(0, 900)), path.join(dir, "half.mp4")), {}), /no film or sound that can be opened/);
});

test("black pictures are found down to a single one, and small text on black is not black", { skip }, async () => {
  const f = await checkFilm(make("black.mp4", `${BLUE},drawbox=t=fill:c=black:enable='eq(n,30)+between(n,50,74)'`, TONE), {});
  assert.deepEqual(f.look, ["Black for a moment at 1.2 seconds, 1 picture long: mostly a mistake in a cut.", "Black from 2 to 3 seconds."]);
  assert.deepEqual((await checkFilm(make("dark.mp4", "color=black:s=640x360:r=25:d=4", TONE), {})).wrong, ["It is black from its beginning to its end."]);
  assert.deepEqual((await checkFilm(make("title.mp4", `color=black:s=640x360:r=25:d=4,${bars(300, 340)}`, TONE), {})).wrong, []);
});

test("how loud it is, and where nothing is heard", { skip }, async () => {
  const sound = async (name: string, s: string, want = {}) => checkFilm(make(name, null, s), want);
  assert.match((await sound("low.mp3", "sine=d=4,volume=0.05")).look.join(), /It is quiet: -\d+/);
  assert.match((await sound("none.wav", "anullsrc=d=4")).wrong.join(), /silent/);
  assert.match((await sound("gap.wav", "sine=f=300:d=8,volume=2.5,volume=0:enable='between(t,3,6)'")).look.join(), /Nothing is heard from 3 to 6 seconds/);
  assert.match((await sound("fine.mp3", TONE, { seconds: 4 })).good.join(), /the length,the loudness/);
});

test("text that runs out of the picture is seen, and text beside the edge is not", { skip }, async () => {
  const cut = async (name: string, draw: string) => (await checkFilm(make(name, `${BLUE},${draw}`, TONE), {})).look.join();
  assert.match(await cut("right.mp4", bars(300, 650)), /cut off at the right edge at 0, 1, 2, 3 seconds\. This is a guess/);
  assert.match(await cut("left.mp4", bars(-4, 300)), /at the left edge/);
  assert.match(await cut("bottom.mp4", bars(100, 400, 345)), /at the bottom edge/);
  assert.equal(await cut("near.mp4", bars(12, 620)), "");
  // an even picture and one that is all noise have no text
  const w = 320, h = 180;
  assert.deepEqual(cutAt(new Uint8Array(w * h).fill(90), w, h), []);
  let n = 1;
  assert.deepEqual(cutAt(Uint8Array.from({ length: w * h }, () => (n = (n * 48271) % 2147483647) & 255), w, h), []);
});

test("a film is not sent before it was looked at, and again when it was made anew", { skip }, async () => {
  const home = path.join(dir, "home");
  fs.mkdirSync(path.join(home, "from-talk"), { recursive: true });
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ homeDir: home, timeZone: "UTC" }));
  const config = loadConfig(dir, {}), file = path.join(home, "rain.mp4"), sent: string[] = [], chat = { upload: async (p: string, name: string) => { sent.push(p); return { id: "x", name, type: "video/mp4", size: 1 }; } } as any;
  fs.copyFileSync(path.join(dir, "good.mp4"), file); fs.copyFileSync(file, path.join(home, "from-talk", "theirs.mp4"));
  const server = new McpServer({ name: "s", version: "0" }), client = new Client({ name: "t", version: "0" }), [a, b] = InMemoryTransport.createLinkedPair();
  filmTools(server, config);
  await Promise.all([server.connect(a), client.connect(b)]);
  const check = (args: object) => client.callTool({ name: "check_film", arguments: args as any }) as Promise<any>;
  await assert.rejects(sendFiles(chat, config, ["rain.mp4"]), /Nothing was sent\. Look at rain\.mp4 with check_film first/);
  assert.equal(sent.length, 0);
  await sendFiles(chat, config, ["from-talk/theirs.mp4"]);
  const r = await check({ file: "rain.mp4", width: 640, height: 360, seconds: 9 });
  assert.match(r.content[0].text, /Wrong, so make it again:\n- It is 4 seconds long, and 9 seconds were asked for/);
  assert.equal(r.content[1].mimeType, "image/jpeg");
  // what it finds is for the agent to weigh: it can be sent
  await sendFiles(chat, config, ["rain.mp4"]);
  fs.appendFileSync(file, "x");
  await assert.rejects(sendFiles(chat, config, ["rain.mp4"]), /check_film first/);
  assert.match((await check({ file: "rain.mp4", width: 640 })).content[0].text, /width and height together/);
  assert.match((await check({ file: "snow.mp4" })).content[0].text, /there is no file snow\.mp4/);
  // without ffmpeg nobody can look, and nobody is stopped
  lookedAt([file], home, () => false);
});
