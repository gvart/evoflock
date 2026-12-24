import { test } from "node:test";
import assert from "node:assert/strict";
import { birthText } from "../src/birth.ts";
import { boundsLine, claudeTools, piTools, readBounds, withBounds } from "../src/bounds.ts";
import { FIRST_NATURE } from "../src/genes.ts";
import { lifeSection, systemText } from "../src/context.ts";

const ALL = { internet: true, commands: true };

test("without a word from outside it may use everything, and nothing about it changes", () => {
  assert.deepEqual(readBounds({}), ALL);
  assert.deepEqual(claudeTools(ALL), []);
  assert.deepEqual(piTools(ALL), []);
  assert.equal(boundsLine(ALL), undefined);
  assert.equal(withBounds(systemText(FIRST_NATURE), ALL), systemText(FIRST_NATURE));
});

test("without commands Claude Code gets a list of tools, and none on it starts a program", () => {
  const b = readBounds({ CREATURE_WITHOUT: "commands" });
  assert.deepEqual(b, { internet: true, commands: false });
  const [flag, list] = claudeTools(b);
  assert.equal(flag, "--tools");
  assert.deepEqual(list!.split(","), ["Read", "Write", "Edit", "Glob", "Grep", "NotebookEdit", "WebFetch", "WebSearch"]);
  assert.deepEqual(claudeTools(readBounds({ CREATURE_WITHOUT: "internet,commands" })), ["--tools", "Read,Write,Edit,Glob,Grep,NotebookEdit"]);
  assert.deepEqual(claudeTools(readBounds({ CREATURE_WITHOUT: "internet" })), ["--disallowedTools", "WebFetch,WebSearch"]);
  assert.ok(!piTools(b).join().includes("bash"));
});

test("it is told what it has, and that nothing is broken", () => {
  const text = (without: string) => withBounds(systemText(FIRST_NATURE), readBounds({ CREATURE_WITHOUT: without }));
  assert.match(text("internet"), /You have a shell, files, and tools /);
  assert.match(text("commands"), /You have files, the web, and tools /);
  assert.match(text("internet,commands"), /You have files and tools /);
  const line = boundsLine(readBounds({ CREATURE_WITHOUT: "internet,commands" }))!;
  assert.match(line, /no internet/);
  assert.match(line, /no shell/);
  assert.match(line, /Nothing is broken/);
  assert.doesNotMatch(boundsLine(readBounds({ CREATURE_WITHOUT: "internet" }))!, /shell/);
});

test("one that cannot change its code is not told that it can", () => {
  assert.match(birthText(false), /you may change anything on it/);
  assert.doesNotMatch(birthText(false, true, null, false, false), /change anything|the code that runs you/);
  const facts = { engine: { version: "abc", startedAt: 0, cause: null }, accounts: [] } as unknown as Parameters<typeof lifeSection>[0];
  assert.match(lifeSection(facts), /To run code you changed/);
  assert.doesNotMatch(lifeSection({ ...facts, codeFixed: true }), /To run code you changed/);
});
