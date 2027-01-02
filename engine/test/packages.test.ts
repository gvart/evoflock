import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { browserAt, wire } from "../src/packages.ts";

const at = (t: { after(f: () => void): void }) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "packs-"))); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const put = (p: string, text: string) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };

test("the shared browser is started by a program of its own, and one that was there before stays", (t) => {
  const d = at(t), home = path.join(d, "home"), set = path.join(d, "set");
  fs.mkdirSync(path.join(set, "browser", "chromium"), { recursive: true }); fs.mkdirSync(home);
  fs.writeFileSync(path.join(set, "browser", "chromium", "chromium"), "#!/bin/sh\necho \"$LD_LIBRARY_PATH|$*\"\n", { mode: 0o755 });
  const bin = browserAt(set, home);
  assert.equal(execFileSync(browserAt(set, home), ["a b"], { encoding: "utf8" }).trim(), `${set}/browser/lib|--no-sandbox --disable-dev-shm-usage --disable-gpu a b`);
  fs.writeFileSync(bin, "mine");
  assert.throws(() => browserAt(set, home), /was not made by this/);
});

test("a folder is led to shared packages: programs of Node and of Python find them, and another call takes their place", (t) => {
  const d = at(t), home = path.join(d, "home"), shared = path.join(d, "shared");
  fs.mkdirSync(home);
  for (const v of ["1", "2"]) { put(path.join(shared, `n${v}/node_modules/hello/index.js`), `module.exports = "npm ${v}"`); put(path.join(shared, `p${v}/site/hello.py`), `said = "pypi ${v}"`); }
  const sets = (v: string) => [{ kind: "npm" as const, path: path.join(shared, `n${v}`), packages: ["hello 1.0.0"], more: 1 }, { kind: "python" as const, path: path.join(shared, `p${v}`), packages: ["hello 1.0.0", "b 2"], more: 2, scripts: ["b"] }];
  put(path.join(home, "film/a.cjs"), "console.log(require('hello'))"); put(path.join(home, "film/a.py"), "import hello; print(hello.said)");
  const said = wire(home, "film", sets("1")).join("\n"), node = () => execFileSync(process.execPath, ["film/a.cjs"], { cwd: home, encoding: "utf8" }).trim(), py = () => execFileSync("film/.venv/bin/python", ["film/a.py"], { cwd: home, encoding: "utf8" }).trim();
  assert.match(said, /hello 1\.0\.0 and 1 that it needs/); assert.match(said, /b 2 and 2 that they need: run your programs with .*film\/\.venv\/bin\/python/); assert.match(said, /b would run a script/);
  assert.equal(node(), "npm 1"); assert.equal(py(), "pypi 1");
  wire(home, "film", sets("2"));
  assert.equal(node(), "npm 2"); assert.equal(py(), "pypi 2");
});

test("only in its own home, and never over a folder that is not a link", (t) => {
  const d = at(t), home = path.join(d, "home"), shared = path.join(d, "shared"), s = [{ kind: "npm" as const, path: shared, packages: ["a 1"], more: 0 }];
  fs.mkdirSync(shared); put(path.join(home, "own/node_modules/mine/index.js"), "1"); fs.mkdirSync(path.join(d, "out")); fs.symlinkSync(path.join(d, "out"), path.join(home, "way"));
  assert.throws(() => wire(home, "own", s), /is there already/); assert.ok(fs.existsSync(path.join(home, "own/node_modules/mine/index.js")));
  assert.throws(() => wire(home, "../out", s), /in your home/); assert.throws(() => wire(home, "way", s), /in your home/);
  assert.deepEqual(fs.readdirSync(path.join(d, "out")), []);
  assert.throws(() => wire(home, "new", [{ ...s[0]!, path: "/opt/not-there" }]), /after your next start/);
});
