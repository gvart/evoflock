import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { fakeClock } from "../src/clock.ts";
import { faceChooser, FALLBACK_MS } from "../src/face/custom.ts";
import { startFace } from "../src/face/server.ts";

function tmp(): { root: string; dir: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "facecustom-"));
  const dir = path.join(root, "face");
  fs.mkdirSync(dir);
  return { root, dir };
}

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = http.createServer().listen(0, "127.0.0.1", () => {
      const p = (s.address() as AddressInfo).port;
      s.close(() => resolve(p));
    });
  });
}

function get(port: number, p: string): Promise<{ status: number; type: string; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: p, method: "GET" }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, type: String(res.headers["content-type"] ?? ""), body }));
    });
    req.on("error", reject);
    req.end();
  });
}

async function served(dir: string, fn: (port: number) => Promise<void>) {
  const port = await freePort();
  const face = startFace(port, { dir, clock: fakeClock(0), onFallback() {} });
  await face.ready;
  try {
    await fn(port);
  } finally {
    await face.close();
  }
}

test("with no ~/face/index.html the default face is served", async () => {
  const { dir } = tmp();
  const c = faceChooser({ dir, clock: fakeClock(0), onFallback() {} });
  assert.deepEqual(c.page(), { kind: "default" });
  await served(dir, async (port) => {
    const r = await get(port, "/");
    assert.equal(r.status, 200);
    assert.match(r.type, /text\/html/);
    assert.equal(r.body, fs.readFileSync(new URL("../src/face/index.html", import.meta.url), "utf8"));
  });
});

test("a custom index.html is served at / and its assets beside it", async () => {
  const { dir } = tmp();
  fs.writeFileSync(path.join(dir, "index.html"), "<p>mine</p>");
  fs.writeFileSync(path.join(dir, "style.css"), "p{color:red}");
  await served(dir, async (port) => {
    const page = await get(port, "/");
    assert.equal(page.body, "<p>mine</p>");
    assert.match(page.type, /text\/html/);
    const css = await get(port, "/style.css");
    assert.equal(css.status, 200);
    assert.equal(css.body, "p{color:red}");
    assert.match(css.type, /^text\/css/);
  });
});

test("paths outside ~/face are refused, including encoded dot-dot and a symlink out", async () => {
  const { root, dir } = tmp();
  fs.writeFileSync(path.join(dir, "index.html"), "<p>mine</p>");
  fs.writeFileSync(path.join(root, "secret.txt"), "nope");
  fs.writeFileSync(path.join(root, "x"), "nope");
  fs.symlinkSync("../secret.txt", path.join(dir, "out"));
  const c = faceChooser({ dir, clock: fakeClock(0), onFallback() {} });
  assert.equal(c.asset("/out"), null);
  assert.equal(c.asset("/../x"), null);
  assert.equal(c.asset("/%2e%2e/x"), null);
  await served(dir, async (port) => {
    for (const p of ["/../x", "/%2e%2e/x", "/%2E%2E%2Fsecret.txt", "/out"]) {
      const r = await get(port, p);
      assert.equal(r.status, 404, p);
      assert.ok(!r.body.includes("nope"), p);
    }
  });
});

test("five minutes after its page was asked for, with no /state client, falls back to the default and reports once", () => {
  const { dir } = tmp();
  fs.writeFileSync(path.join(dir, "index.html"), "<p>mine</p>");
  const clock = fakeClock(1000);
  const calls: number[] = [];
  const c = faceChooser({ dir, clock, onFallback: (at) => calls.push(at) });
  assert.equal(c.page().kind, "custom");
  clock.advance(FALLBACK_MS - 1);
  c.check();
  assert.equal(c.page().kind, "custom");
  assert.equal(calls.length, 0);
  clock.advance(1);
  c.check();
  assert.deepEqual(c.page(), { kind: "default" });
  assert.deepEqual(calls, [1000 + FALLBACK_MS]);
  c.check();
  clock.advance(FALLBACK_MS);
  c.check();
  assert.equal(calls.length, 1);
});

test("with no screen its own face stays, however long nobody asks for it", () => {
  const { dir } = tmp();
  fs.writeFileSync(path.join(dir, "index.html"), "<p>mine</p>");
  const clock = fakeClock(0);
  const c = faceChooser({ dir, clock, onFallback() {} });
  clock.advance(FALLBACK_MS * 10);
  c.check();
  assert.equal(c.servingOwn(), true);
});

test("a screen that is switched off does not cost it its face; one that lost the stream and still asks for files does", () => {
  const { dir } = tmp();
  fs.writeFileSync(path.join(dir, "index.html"), "<p>mine</p>");
  fs.writeFileSync(path.join(dir, "a.json"), "{}");
  const clock = fakeClock(0);
  const c = faceChooser({ dir, clock, onFallback() {} });
  c.page();
  c.clients(1);
  c.clients(0);
  clock.advance(FALLBACK_MS * 2);
  c.asset("/missing.json");
  c.check();
  assert.equal(c.servingOwn(), true);
  c.asset("/a.json");
  clock.advance(FALLBACK_MS - 1);
  c.check();
  assert.equal(c.servingOwn(), true, "five minutes from the first request");
  c.asset("/a.json");
  clock.advance(1);
  c.check();
  assert.equal(c.servingOwn(), false, "asking again does not start them anew");
});

test("a page changed after a fallback stays until a screen has asked for the new one", () => {
  const { dir } = tmp();
  const file = path.join(dir, "index.html");
  fs.writeFileSync(file, "<p>mine</p>");
  fs.utimesSync(file, 1000, 1000);
  const clock = fakeClock(0);
  const c = faceChooser({ dir, clock, onFallback() {} });
  c.page();
  clock.advance(FALLBACK_MS);
  c.check();
  assert.equal(c.servingOwn(), false);
  fs.utimesSync(file, 2000, 2000);
  assert.equal(c.servingOwn(), true);
  clock.advance(FALLBACK_MS * 3);
  c.check();
  assert.equal(c.servingOwn(), true);
});

test("a connected /state client holds the custom face", () => {
  const { dir } = tmp();
  fs.writeFileSync(path.join(dir, "index.html"), "<p>mine</p>");
  const clock = fakeClock(0);
  const c = faceChooser({ dir, clock, onFallback() {} });
  c.clients(1);
  clock.advance(3_600_000);
  c.check();
  assert.equal(c.page().kind, "custom");
  c.clients(0);
  c.page();
  clock.advance(FALLBACK_MS);
  c.check();
  assert.equal(c.page().kind, "default");
});

test("changing index.html after a fallback serves it again with a fresh five minutes", () => {
  const { dir } = tmp();
  const file = path.join(dir, "index.html");
  fs.writeFileSync(file, "<p>mine</p>");
  fs.utimesSync(file, 1000, 1000);
  const clock = fakeClock(0);
  const calls: number[] = [];
  const c = faceChooser({ dir, clock, onFallback: (at) => calls.push(at) });
  c.page();
  clock.advance(FALLBACK_MS);
  c.check();
  assert.equal(c.page().kind, "default");
  fs.writeFileSync(file, "<p>new</p>");
  fs.utimesSync(file, 2000, 2000);
  assert.equal(c.page().kind, "custom");
  clock.advance(FALLBACK_MS - 1);
  c.check();
  assert.equal(c.page().kind, "custom");
  clock.advance(1);
  c.check();
  assert.equal(c.page().kind, "default");
  assert.equal(calls.length, 2);
});

test("servingOwn is true only while its own face is what / serves", () => {
  const { dir } = tmp();
  const file = path.join(dir, "index.html");
  const clock = fakeClock(0);
  const c = faceChooser({ dir, clock, onFallback() {} });
  assert.equal(c.servingOwn(), false, "no file");
  fs.writeFileSync(file, "<p>mine</p>");
  fs.utimesSync(file, 1000, 1000);
  assert.equal(c.servingOwn(), true);
  c.page();
  clock.advance(FALLBACK_MS);
  c.check();
  assert.equal(c.servingOwn(), false, "after a fallback");
  fs.utimesSync(file, 2000, 2000);
  assert.equal(c.servingOwn(), true, "changed again");
});

test("the default face never falls back", () => {
  const { dir } = tmp();
  const clock = fakeClock(0);
  let called = 0;
  const c = faceChooser({ dir, clock, onFallback: () => called++ });
  clock.advance(3_600_000);
  c.check();
  assert.equal(c.page().kind, "default");
  assert.equal(called, 0);
});

const DEFAULT_PAGE = () => fs.readFileSync(new URL("../src/face/index.html", import.meta.url), "utf8");

test("an unreadable or vanished index.html or asset still gets a response", async () => {
  const { dir } = tmp();
  const index = path.join(dir, "index.html");
  fs.writeFileSync(index, "<p>mine</p>");
  fs.writeFileSync(path.join(dir, "a.css"), "x");
  fs.chmodSync(index, 0o000);
  fs.chmodSync(path.join(dir, "a.css"), 0o000);
  await served(dir, async (port) => {
    const page = await get(port, "/");
    assert.equal(page.status, 200);
    assert.equal(page.body, DEFAULT_PAGE());
    assert.equal((await get(port, "/a.css")).status, 404);
    fs.rmSync(dir, { recursive: true });
    assert.equal((await get(port, "/")).body, DEFAULT_PAGE());
    assert.equal((await get(port, "/a.css")).status, 404);
  });
});

test("a /state stream holds the custom face until it closes; asked for again without one, five minutes bring the default back", async () => {
  const { dir } = tmp();
  fs.writeFileSync(path.join(dir, "index.html"), "<p>mine</p>");
  const clock = fakeClock(0);
  let calls = 0;
  const port = await freePort();
  const face = startFace(port, { dir, clock, onFallback: () => calls++ });
  await face.ready;
  try {
    const res = await new Promise<http.IncomingMessage>((resolve) => http.get({ host: "127.0.0.1", port, path: "/state" }, resolve));
    clock.advance(3_600_000);
    face.check();
    assert.equal((await get(port, "/")).body, "<p>mine</p>");
    const closed = new Promise((r) => setTimeout(r, 100));
    res.destroy();
    await closed;
    assert.equal((await get(port, "/")).body, "<p>mine</p>");
    clock.advance(FALLBACK_MS);
    face.check();
    assert.equal((await get(port, "/")).body, DEFAULT_PAGE());
    assert.equal(calls, 1);
  } finally {
    await face.close();
  }
});

test("a throwing onFallback does not break check()", () => {
  const { dir } = tmp();
  fs.writeFileSync(path.join(dir, "index.html"), "<p>mine</p>");
  const clock = fakeClock(0);
  const c = faceChooser({ dir, clock, onFallback: () => { throw new Error("x"); } });
  c.page();
  clock.advance(FALLBACK_MS);
  assert.doesNotThrow(() => c.check());
  assert.equal(c.page().kind, "default");
});
