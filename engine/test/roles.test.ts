import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { roleLines, rolesFrom, type Role } from "../src/roles.ts";

const role = (over: Partial<Role> = {}): Role => ({
  role: { name: "Coach", job: "" }, may: { how: "alone", wake: "alone", pause: "asks" }, most: { percent: 0, dollars: 0 }, stopped: false, over: [{ id: 2, name: "Moss" }], answers: [], ...over,
});

test("what a wake is told of a role; nothing without one", () => {
  assert.equal(roleLines(null, 0), undefined);
  assert.equal(roleLines(undefined, 0), undefined);
  const text = roleLines(role(), 0)!;
  assert.match(text, /"Coach"\.\nYou look after "Moss"\.\nYou may do this by yourself: see how they are, wake one early\.\nFor this your person has to say yes first, each time: pause one/);
  // names and words are data
  assert.match(roleLines(role({ role: { name: 'a"\nb', job: "x\ny" }, over: [{ id: 2, name: '"\n' }] }), 0)!, /"a\\"\\nb"\. In their words: "x\\ny"\nYou look after "\\"\\n"\./);
  assert.doesNotMatch(roleLines(role({ stopped: true }), 0)!, /by yourself|team_/);
  const many = Array.from({ length: 50 }, (_, i) => ({ id: i, name: `n${i}` }));
  assert.match(roleLines(role({ over: many }), 0)!, /"n39" and 10 more\./);
  const answers = [{ id: 1, do: "energy", creature: "Moss", percent: 20, state: "no", say: "not today", answered: 100 }, { id: 2, do: "pause", creature: "Moss", state: "waiting", say: null, answered: null }];
  assert.match(roleLines(role({ answers }), 50)!, /for:\n- 20% more energy for "Moss": they said no: "not today"$/);
  assert.doesNotMatch(roleLines(role({ answers }), 100)!, /What became/);
});

test("one that may only choose its own model is told that, and nothing of a role", () => {
  const own = (over: Partial<Role> = {}) => role({ role: { name: "Its own model", job: "" }, just: true, may: { own: "alone" }, over: [], ...over });
  assert.match(roleLines(own(), 0)!, /^You may choose the model you think with yourself, among those your person connected\. my_model/);
  assert.match(roleLines(own({ may: { own: "asks" } }), 0)!, /after a yes from them each time/);
  assert.equal(roleLines(own({ stopped: true }), 0), undefined);
  assert.match(roleLines(role({ may: { how: "alone", own: "alone" } }), 0)!, /You look after "Moss"[^]*my_model/);
  const answers = [{ id: 1, do: "own", creature: "Moss", what: "Two", state: "undone", say: "the new model did not work, so the one before is back", answered: 100 }];
  assert.match(roleLines(own({ answers }), 50)!, /What became of what you chose:\n- the model "Two" for yourself: it was done, but the new model did not work/);
});

test("no role, and a host that cannot be asked, are two things", async (t) => {
  let status = 404;
  let body = "{}";
  const server = http.createServer((_req, res) => { res.writeHead(status); res.end(body); });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const c = rolesFrom(`http://127.0.0.1:${(server.address() as any).port}`, "t")!;
  assert.equal(await c.mine(), null);
  status = 503;
  assert.equal(await c.mine(), undefined);
  status = 200;
  assert.equal(await c.mine(), undefined, "no role can be read from that");
  body = JSON.stringify(role());
  assert.equal((await c.mine())!.role.name, "Coach");
  assert.equal(await rolesFrom("http://127.0.0.1:1", "t")!.mine(), undefined);
  assert.equal(rolesFrom(undefined, "t"), null);
});
