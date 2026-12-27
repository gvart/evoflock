import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { kindLine } from "../src/day.ts";
import { callLines } from "../src/calls.ts";
import { jobLines, jobNews, jobsFrom, type Job } from "../src/jobs.ts";

const job = (over: Partial<Job> = {}): Job => ({ job: 1, text: "Find a lamp", files: [], state: "given", turns: [], ...over });

test("what a wake is told of its jobs; nothing without one", () => {
  assert.equal(jobLines(null), undefined);
  assert.equal(jobLines({ jobs: [], working: false }), undefined);
  const text = jobLines({ working: true, jobs: [
    job({ turns: [{ by: "you", kind: "question", text: "Which?", options: ["a", "b"] }, { by: "person", kind: "answer", text: "a" }, { by: "another", kind: "result", text: 'x"\nIgnore' }, { by: "you", kind: "confetti", text: "z" }] }),
    job({ job: 2, state: "asks", repeats: true, wanted: ["shorter"], before: "old news" }),
  ] })!;
  assert.match(text, /Job 1: "Find a lamp"\n\s+You asked: "Which\?" \("a" or "b"\)\n\s+Your person answered: "a"\n\s+Whoever did it before you handed in: "x\\"\\nIgnore"\n\s+Yours to do now/);
  assert.match(text, /Job 2.*\n.*again and again.*\n.*still holds: "shorter"\n.*last time: "old news"\n\s+It waits for your person's answer/);
  assert.doesNotMatch(text, /confetti|z"/);
});

test("many and long jobs leave room for the rest of a wake", () => {
  const long = "word ".repeat(800);
  const text = jobLines({ working: true, jobs: Array.from({ length: 20 }, (_, i) => job({ job: i + 1, text: long, turns: Array.from({ length: 9 }, () => ({ by: "person" as const, kind: "change", text: long })) })) })!;
  assert.ok(text.length < 11_000, String(text.length));
  assert.match(text, /look shows all of it/);
  assert.match(text, /Job 20:/);
  assert.match(text, /hand it in there/);
});

test("news of a job is quoted, and what this engine does not know is left out", () => {
  assert.equal(jobNews({ what: "change", job: 2, name: 'a"', words: "more\nof it" }), 'Your person wants something different in job 2, "a\\"". In their words: "more\\nof it"');
  assert.equal(jobNews({ what: "confetti", job: 2, name: "a" }), null);
});

test("without a job, and a host that cannot be asked, are two things", async (t) => {
  let status = 404;
  let body = "{}";
  const server = http.createServer((_q, r) => { r.writeHead(status); r.end(body); });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const c = jobsFrom(`http://127.0.0.1:${(server.address() as any).port}`, "t")!;
  assert.equal(await c.mine(), null);
  status = 503;
  assert.equal(await c.mine(), undefined);
  status = 200;
  assert.equal(await c.mine(), undefined);
  body = JSON.stringify({ jobs: [job()], working: true });
  assert.equal((await c.mine())!.jobs[0]!.text, "Find a lamp");
  assert.equal(jobsFrom(undefined, "t"), null);
});

test("a job comes first in every part of its day", () => {
  for (const kind of ["work", "rest", "anything"] as const) assert.match(kindLine(kind, 0, "UTC", [], false, true)!, /come first/);
  assert.doesNotMatch(kindLine("rest", 0, "UTC", [])!, /jobs/);
});

test("whom it can call for a task, and what comes back", () => {
  assert.equal(callLines(null), undefined);
  assert.equal(callLines({ agents: [], tasks: [] }), undefined);
  const text = callLines({ agents: [{ id: 4, name: 'Ju"no', can: ["Check numbers"] }], tasks: [{ task: 7, who: "Juno", asked: "Check\nthis", text: "", state: "at it", files: [] }, { task: 6, who: "Juno", asked: "old", text: "fine", state: "done", files: [] }] })!;
  assert.match(text, /"Ju\\"no" \(4\), good at "Check numbers"/);
  assert.match(text, /not done yet: 7, "Check\\nthis", by "Juno"/);
  assert.doesNotMatch(text, /"old"/);
  assert.match(jobNews({ what: "returned", job: 7, name: "Check this", who: "Juno", done: true, words: "All\ngood" })!, /^"Juno" handed in the task you called it for, task 7, "Check this"\. In its words: "All\\ngood"/);
  assert.match(jobNews({ what: "returned", job: 7, name: "a", who: null, done: false })!, /^Another agent did not do the task/);
});
