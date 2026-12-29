import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { writeDraft } from "../src/drafts.ts";

test("a draft says what the agent has to have for its work, and leaves out what is empty", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "drafts-"));
  const file = writeDraft(home, { name: "Vesper", self: "You are Vesper. You read scripts aloud.", needs: { connections: ["elevenlabs", "elevenlabs"], programs: ["ffmpeg"], references: ["a recording of the voice, one minute"] } }, 5);
  const g = JSON.parse(fs.readFileSync(path.join(home, file), "utf8"));
  assert.deepEqual(g.needs, { connections: ["elevenlabs"], programs: ["ffmpeg"], references: ["a recording of the voice, one minute"] });
  assert.equal(g.genes.self, "You are Vesper. You read scripts aloud.");
  // it only asks for the internet, with the reason: a person allows it
  const net = JSON.parse(fs.readFileSync(path.join(home, writeDraft(home, { name: "Sorrel", self: "You are Sorrel.", needs: { internet: "finds free pictures" } }, 5)), "utf8"));
  assert.deepEqual(net.needs, { internet: "finds free pictures", may: ["internet"] });
  const bare = JSON.parse(fs.readFileSync(path.join(home, writeDraft(home, { name: "Quill", self: "You are Quill.", needs: { programs: [] } }, 5)), "utf8"));
  assert.equal("needs" in bare, false);
});

test("a draft says what it is for, and saying only that anew keeps no earlier one", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "drafts-")), d = { name: "Quill", self: "You are Quill." };
  writeDraft(home, d, 5);
  const file = writeDraft(home, { ...d, category: "writing" }, 6);
  assert.equal(JSON.parse(fs.readFileSync(path.join(home, file), "utf8")).category, "writing");
  assert.deepEqual(fs.readdirSync(path.join(home, "drafts")), ["Quill.genome"]);
});

test("a text that is too long is told by how much", async () => {
  const { atMost } = await import("../src/at-most.ts"), r = atMost(1000).safeParse("x".repeat(1034));
  assert.equal(r.error?.issues[0]?.message, "1034 characters, 34 too many (at most 1000)");
});
