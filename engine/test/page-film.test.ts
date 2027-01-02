// A page is filmed while a pointer does what was said. The films themselves are made where a browser and ffmpeg are.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { hasFfmpeg } from "../src/hardware.ts";
import { browserHere } from "../src/page-film.ts";
import { pageFilmTool, readSteps } from "../src/page-film-tool.ts";

const browser = process.env.TEST_BROWSER ?? browserHere();
async function tool(t: { after(f: () => void): void }, reply: object, here: () => string | null = () => null) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "page-")), asked: any[] = [];
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const [a, b] = InMemoryTransport.createLinkedPair(), server = new McpServer({ name: "t", version: "1" }), client = new Client({ name: "t", version: "1" });
  pageFilmTool(server, home, async (x) => { asked.push(x); return reply as any; }, "Your person was asked.", () => true, here);
  await Promise.all([server.connect(a), client.connect(b)]);
  return { home, asked, use: async (args: object) => { const r = await client.callTool({ name: "film_page", arguments: { page: "a.html", to: "f.mp4", why: "For the film.", steps: [{ do: "wait" }], ...args } }) as any; return { text: r.content[0].text as string, bad: !!r.isError, n: r.content.length }; } };
}

test("the browser is asked for when none is here, and what can't be is said before that", async (t) => {
  const x = await tool(t, { state: "asked" });
  assert.match((await x.use({})).text, /Your person was asked\. It is about the browser/);
  assert.deepEqual(x.asked, [{ browser: true, why: "For the film." }]);
  assert.match((await x.use({ to: "../f.mp4" })).text, /in your home/);
  assert.match((await x.use({ steps: [{ do: "click" }] })).text, /step 1, click: say with on/);
  assert.equal(x.asked.length, 1);
  assert.match((await (await tool(t, { state: "fetching" })).use({})).text, /being fetched/);
  assert.match((await (await tool(t, { state: "ready", sets: [{ kind: "browser", path: "/nowhere", packages: [], more: 0 }] })).use({})).text, /after your next start/);
  assert.throws(() => readSteps(Array.from({ length: 6 }, () => ({ do: "wait" as const, seconds: 60 }))), /over 5 minutes/);
});

test("only a browser of the computer counts as one, not the program that starts the shared one", (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "bin-")), own = path.join(d, ".local", "bin"), usr = path.join(d, "usr");
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  for (const x of [own, usr]) fs.mkdirSync(x, { recursive: true });
  fs.writeFileSync(path.join(own, "chromium"), "");
  if (process.platform !== "darwin") assert.equal(browserHere({ PATH: [own, usr].join(path.delimiter) }, d), null);
  fs.writeFileSync(path.join(usr, "google-chrome"), "");
  assert.equal(browserHere({ PATH: [own, usr].join(path.delimiter) }, d), path.join(usr, "google-chrome"));
});

test("a page is filmed: typing, clicking by the words on it, the next page, and where it stopped", { skip: !browser || !hasFfmpeg() || process.platform === "win32" ? "no browser or no ffmpeg on this computer" : false }, async (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "br-")), start = path.join(d, "chromium");
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  fs.writeFileSync(start, `#!/bin/sh\nexec '${browser}' --no-sandbox "$@"\n`, { mode: 0o755 });
  const x = await tool(t, {}, () => start);
  fs.writeFileSync(path.join(x.home, "a.html"), `<!doctype html><meta charset=utf8><body style="height:2000px"><input placeholder="City"><button onclick="if(document.querySelector('input').value==='Porto')setTimeout(()=>{document.querySelector('a').hidden=false},300)">Show tides</button><br><a hidden href="b.html">Tides for Porto</a>`);
  fs.writeFileSync(path.join(x.home, "b.html"), `<body style="margin:0;background:#00f">`);
  const r = await x.use({ width: 640, height: 360, scale: 1, steps: [{ do: "type", on: "City", text: "Porto" }, { do: "click", on: "show tides" }, { do: "click", on: "Tides for Porto" }, { do: "wait", seconds: 0.5 }, { do: "click", on: "Not there" }] });
  assert.match(r.text, /640 × 360, no sound\. It ends early\. Step 5, click Not there: there is nothing on the page/);
  assert.match(r.text, /^0\.5 s type City “Porto” \[\d+, \d+, \d+, \d+\]$/m);
  assert.deepEqual([r.bad, r.n, x.asked.length], [true, 2, 0]);
  const file = path.join(x.home, "f.mp4"), [w, h, rate, seconds] = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v", "-show_entries", "stream=width,height,avg_frame_rate,duration", "-of", "csv=p=0", file], { encoding: "utf8" }).trim().split(",");
  assert.deepEqual([w, h, rate], ["640", "360", "30/1"]);
  assert.ok(Number(seconds) > 3 && Number(seconds) < 20, seconds);
  const px = execFileSync("ffmpeg", ["-v", "error", "-sseof", "-0.2", "-i", file, "-frames:v", "1", "-vf", "crop=2:2:600:20", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]);
  assert.ok(px[2]! > 200 && px[0]! < 60, `the last picture is of the second page: ${[...px.subarray(0, 3)]}`);
  assert.deepEqual(fs.readdirSync(x.home).sort(), ["a.html", "b.html", "f.mp4"]);
  assert.match((await x.use({ page: "c.html" })).text, /there is no page c\.html/);
  assert.match((await x.use({ page: "http://127.0.0.1:9/" })).text, /could not be opened/);
});
