import { test } from "node:test";
import assert from "node:assert/strict";
import { partOf } from "../src/train-tools.ts";

const all = { drafts: [{ draft: "Rain", for: "Films of rain", state: "measured", versions: [{ version: 1, right: 11, of: 20, pairs: [{ brief: "b", result: "your draft" }, { brief: "c", result: "the model alone" }, { brief: "d", result: "your draft" }], note: "n" }], practice: [{ task: "T", answer: "long" }], chosen: [{ brief: "e", better: "your draft" }] }] };
const one = (part: Parameters<typeof partOf>[1]) => (partOf(all, part) as any).drafts[0];

test("of a draft it reads the part it asks for; practice comes only when it is asked for", () => {
  const both = one("both");
  assert.deepEqual([both.practice, both.versions[0].pairs.length, both.chosen.length], [undefined, 3, 1]);
  assert.match(both.more, /part: practice shows its 1 task/);
  assert.deepEqual([one("score").versions[0], one("score").chosen], [{ version: 1, right: 11, of: 20, note: "n", your_draft_chosen: 2, model_alone_chosen: 1, pairs: 3 }, undefined]);
  assert.deepEqual(one("pairs"), { draft: "Rain", state: "measured", versions: [{ version: 1, pairs: all.drafts[0]!.versions[0]!.pairs }], chosen: all.drafts[0]!.chosen });
  assert.deepEqual(one("practice"), { draft: "Rain", state: "measured", practice: [{ task: "T", answer: "long" }] });
  assert.match((partOf({ drafts: [{ draft: "New", state: "waits", versions: [] }] }, "practice") as any).drafts[0].why, /not measured yet/);
  // the short list has no parts
  assert.equal(partOf(all, undefined), all);
});
