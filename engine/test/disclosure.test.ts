import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ENGINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SKIP = new Set(["node_modules", "test-results", ".git"]);
// built from pieces so this file does not match itself
const WORDS = ["rec" + "order", "kee" + "per", "observ" + "ator", "moni" + "tor", "watch" + "ed", "obs" + "erv(ing|ed)", "ow" + "ner"];
const PATTERN = new RegExp(WORDS.join("|"), "i");

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (SKIP.has(e.name)) return [];
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p) : [p];
  });
}

test("disclosure: no file in engine/ matches the forbidden words", () => {
  const all = files(ENGINE);
  assert.ok(all.some((f) => f.endsWith("package.json")));
  assert.ok(all.some((f) => f.endsWith(path.join("face", "index.html"))));
  const hits = all.filter((f) => PATTERN.test(f) || PATTERN.test(fs.readFileSync(f, "latin1")));
  assert.deepEqual(hits, []);
});
