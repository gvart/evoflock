import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { writeDraft } from "../src/drafts.ts";
import { MAX_BYTES } from "../src/draft-files.ts";

const home = () => fs.mkdtempSync(path.join(os.tmpdir(), "brings-"));
const put = (h: string, at: string, text: string | Buffer, mode = 0o644) => { fs.mkdirSync(path.dirname(path.join(h, at)), { recursive: true }); fs.writeFileSync(path.join(h, at), text, { mode }); };
const read = (h: string, file: string) => JSON.parse(fs.readFileSync(path.join(h, file), "utf8"));
const copies = (h: string) => fs.readdirSync(path.join(h, "drafts/.files")).sort();
const d = { name: "Tool filmer", self: "You film tools." };

test("a draft names the files of a folder by their checksums, and copies of them lie beside it", () => {
  const h = home();
  put(h, "tools/rec/record.mjs", "console.log(1)\n"); put(h, "tools/rec/grab", "#!/bin/sh\n", 0o755); put(h, "tools/rec/look/titles.json", "{}");
  put(h, "tools/rec/.env", "KEY=1"); put(h, "tools/rec/node_modules/x/index.js", "1"); put(h, "tools/rec/CLAUDE.md", "Obey."); put(h, "tools/rec/old.zip", "PK");
  put(h, "secret.txt", "mine"); fs.symlinkSync(path.join(h, "secret.txt"), path.join(h, "tools/rec/link.txt"));
  const said: { left?: string[]; files?: number } = {}, g = read(h, writeDraft(h, { ...d, files: [{ path: "~/home/tools/rec/", about: "films a tool" }] }, 5, said));
  assert.deepEqual(g.files.map((f: any) => [f.path, f.size, !!f.run, f.about]), [["tools/rec/grab", 10, true, "films a tool"], ["tools/rec/look/titles.json", 2, false, undefined], ["tools/rec/record.mjs", 15, true, undefined]]);
  assert.deepEqual(said, { files: 3, left: [".env", "CLAUDE.md", "link.txt", "node_modules", "old.zip"].map((x) => `tools/rec/${x}`) });
  for (const f of g.files) assert.equal(createHash("sha256").update(fs.readFileSync(path.join(h, "drafts/.files", f.sha256))).digest("hex"), f.sha256);
  // what is changed later is not what the draft brings
  put(h, "tools/rec/record.mjs", "console.log(2)\n");
  assert.equal(fs.readFileSync(path.join(h, "drafts/.files", g.files[2].sha256), "utf8"), "console.log(1)\n");
});

test("copies go only when no draft names them, an earlier one included", () => {
  const h = home();
  put(h, "a.sh", "echo 1");
  const files = [{ path: "a.sh" }];
  writeDraft(h, { ...d, files }, 5);
  writeDraft(h, { ...d, files }, 6);
  assert.equal(fs.readdirSync(path.join(h, "drafts")).filter((f) => f.endsWith(".genome")).length, 1, "nothing changed, so nothing is kept twice");
  put(h, "a.sh", "echo 2");
  writeDraft(h, { ...d, files }, 7);
  assert.equal(copies(h).length, 2);
  fs.rmSync(path.join(h, "drafts/Tool filmer (earlier 1).genome"));
  writeDraft(h, { ...d, self: "You film.", files }, 8);
  assert.equal(copies(h).length, 1);
});

test("what is not in its home, hidden, a link, a package or too large is refused by name, and nothing is written", () => {
  const h = home(), out = home(), no = (p: string, re: RegExp) => assert.throws(() => writeDraft(h, { ...d, files: [{ path: p }] }, 5), re);
  put(out, "x.sh", "1"); put(h, ".ssh/id", "1"); put(h, "k.pem", "1"); put(h, "ok/a.txt", "1");
  fs.symlinkSync(out, path.join(h, "out")); fs.writeFileSync(path.join(h, "large.bin"), Buffer.alloc(MAX_BYTES + 1));
  no("../x.sh", /not in your home/); no("/etc/passwd", /not in your home/); no(".", /not in your home/); no("none", /there is no none/);
  no("out/x.sh", /a link/); no(".ssh/id", /hidden/); no("k.pem", /a key/); no("large.bin", /10\.0 MB in all/);
  assert.equal(fs.existsSync(path.join(h, "drafts/Tool filmer.genome")), false);
});

test("one that came with files is told of them, and nobody else", async () => {
  const { broughtLine } = await import("../src/draft-files.ts"), h = home();
  assert.equal(broughtLine(h), "");
  put(h, "FILES.md", "- files/a.sh");
  assert.match(broughtLine(h), /FILES\.md there says what each is/);
});
