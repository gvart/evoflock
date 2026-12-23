import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { fakeClock } from "../src/clock.ts";
import { Asking, leftAt, purse, readLeft } from "../src/purse.ts";
import type { Left } from "../src/purse.ts";

const START = Date.UTC(2026, 0, 1, 8);
const MIN = 60_000;
const LEFT: Left = { share: 0.5, opens: true, ending: false, more: null, say: null, spent: 0 };

/** A server that gives these answers in turn, the last one again and again; null breaks the connection. */
async function server(t: TestContext, answers: ({ status?: number; body?: unknown } | null)[]) {
  const asked: { url: string; auth: string | undefined }[] = [];
  const s = createServer((req, res) => {
    const a = answers[Math.min(asked.length, answers.length - 1)]!;
    asked.push({ url: req.url!, auth: req.headers.authorization });
    if (a === null) return void res.destroy();
    res.writeHead(a.status ?? 200, { "content-type": "application/json" });
    res.end(typeof a.body === "string" ? a.body : JSON.stringify(a.body));
  });
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  t.after(() => s.close());
  return { url: `http://127.0.0.1:${(s.address() as AddressInfo).port}/v1`, asked };
}

test("it asks with its own word, and since when only if it wants to know what was spent", async (t) => {
  const s = await server(t, [{ body: LEFT }, { body: { ...LEFT, spent: 0.25 } }]);
  const p = purse(s.url, "tok-1", fakeClock(START));
  assert.equal(p.now(), null);
  assert.deepEqual(await p.ask(), LEFT);
  assert.equal((await p.ask(START))!.spent, 0.25);
  assert.deepEqual(s.asked, [{ url: "/v1/left", auth: "Bearer tok-1" }, { url: `/v1/left?since=${START}`, auth: "Bearer tok-1" }]);
});

test("what is not a whole answer is none, and the last one holds for two minutes", async (t) => {
  const bad = [null, { status: 503, body: LEFT }, { status: 404, body: {} }, { body: "nothing" }, { body: "null" }, { body: { ...LEFT, share: "1" } }, { body: { ...LEFT, share: null } }, { body: { ...LEFT, opens: 1 } }, { body: { ...LEFT, more: "soon" } }, { body: { ...LEFT, spent: -1 } }, { body: { ...LEFT, say: 3 } }, { body: { share: 1, opens: true } }];
  const s = await server(t, [{ body: LEFT }, ...bad]);
  const clock = fakeClock(START);
  const p = purse(s.url, "t", clock);
  await p.ask();
  for (const b of bad) assert.equal(await p.ask(), null, JSON.stringify(b));
  clock.advance(2 * MIN);
  assert.deepEqual(p.now(), LEFT);
  clock.advance(1);
  assert.equal(p.now(), null);
});

test("a saved answer is read as one from the server; more than the whole is the whole", () => {
  assert.deepEqual(readLeft(JSON.parse(JSON.stringify(LEFT))), LEFT);
  assert.equal(readLeft({ ...LEFT, share: 1.5 })!.share, 1);
  assert.equal(readLeft({ ...LEFT, share: -1 })!.share, 0);
  assert.equal(readLeft(null), null);
});

test("when more has come it opens; without a time it may at any moment", () => {
  const none = { ...LEFT, opens: false, more: START };
  assert.equal(leftAt(none, START - 1)!.opens, false);
  assert.equal(leftAt(none, START)!.opens, true);
  assert.equal(leftAt({ ...none, more: null }, START)!.opens, true);
  assert.equal(leftAt(null, START), null);
});

test("it is asked no more often than it should: 5 seconds or a minute, and a no holds for a minute", async () => {
  const clock = fakeClock(START);
  let answer: Left | null = LEFT;
  let n = 0;
  const kept: Left[] = [];
  const a = new Asking({ now: () => answer, ask: async () => (n++, answer) }, clock, (l) => kept.push(l));
  a.poll(MIN);
  a.poll(MIN);
  assert.deepEqual(await a.ready(), LEFT);
  assert.equal(n, 1, "the question that is out is waited for, and not asked twice");
  clock.advance(4000);
  await a.ready();
  a.poll(5000);
  assert.equal(n, 1);
  clock.advance(1000);
  answer = { ...LEFT, opens: false };
  assert.equal((await a.ready())!.opens, false);
  assert.equal(n, 2, "before anything starts it is asked again");
  answer = LEFT;
  for (let i = 0; i < 59; i++) {
    clock.advance(1000);
    a.poll(MIN);
    assert.equal((await a.ready())!.opens, false);
  }
  assert.equal(n, 2);
  clock.advance(1000);
  a.poll(MIN);
  assert.equal((await a.ready())!.opens, true);
  answer = null;
  clock.advance(5000);
  assert.equal(await a.ready(), null);
  answer = LEFT;
  assert.equal(await a.ready(), null, "no answer holds for a minute too");
  assert.equal(n, 4);
  assert.equal(kept.length, 3, "only answers are kept");
  a.forget();
  a.poll(MIN);
  assert.deepEqual(await a.ready(), LEFT, "another model is asked about at once");
});

test("that the money is about to end is believed only from an answer about this wake", async () => {
  const clock = fakeClock(START);
  const asked: (number | undefined)[] = [];
  let last: Left | null = null;
  const a = new Asking({ now: () => last, ask: async (since) => (asked.push(since), (last = { ...LEFT, ending: true })) }, clock, () => {});
  await a.ask();
  assert.equal(a.ending(START), false, "asked before it began, that is about the one before");
  clock.advance(5000);
  a.poll(5000, START);
  await a.ready();
  assert.deepEqual([asked, a.ending(START), a.ending(START + 1)], [[undefined, START], true, false]);
  last = null;
  assert.equal(a.ending(START), false, "an answer that is too old says nothing");
  // a question without an answer leaves the last one as it was: still about the wake before
  const old = { ...LEFT, ending: true };
  let answer: Left | null = old;
  const b = new Asking({ now: () => old, ask: async () => answer }, clock, () => {});
  await b.ask();
  answer = null;
  clock.advance(5000);
  b.poll(5000, START);
  await b.ready();
  assert.equal(b.ending(START), false);
});

test("a clock that was set back: an old answer is old, and it is asked again", async (t) => {
  const s = await server(t, [{ body: LEFT }]);
  const clock = fakeClock(START);
  const p = purse(s.url, "w", clock);
  await p.ask();
  clock.advance(-2 * MIN);
  assert.deepEqual(p.now(), LEFT);
  clock.advance(-1);
  assert.equal(p.now(), null);
  let n = 0;
  const a = new Asking({ now: () => LEFT, ask: async () => (n++, LEFT) }, clock, () => {});
  a.poll(MIN);
  await a.ready();
  clock.advance(-60 * MIN);
  a.poll(MIN);
  await a.ready();
  assert.equal(n, 2);
  clock.advance(-60 * MIN);
  await a.ready();
  assert.equal(n, 3);
});
