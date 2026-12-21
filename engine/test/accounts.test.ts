import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { accountNames, accountSecrets } from "../src/accounts.ts";

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "accounts-")), "accounts.json");

test("a broken accounts.json gives no accounts line and no error", () => {
  const f = tmp();
  assert.deepEqual(accountNames(f), []);
  assert.deepEqual(accountSecrets(f)(), []);
  fs.writeFileSync(f, "{not json");
  assert.deepEqual(accountNames(f), []);
  assert.deepEqual(accountSecrets(f)(), []);
  fs.writeFileSync(f, JSON.stringify({ service: "a" }));
  assert.deepEqual(accountNames(f), []);
  fs.writeFileSync(f, JSON.stringify([null, 3, { service: 1, username: "u" }, { service: "ok", username: "me", secret: "s3cret-long" }]));
  assert.deepEqual(accountNames(f), [{ service: "ok", username: "me" }]);
});

test("names are cut and stripped of control characters", () => {
  const f = tmp();
  const many = Array.from({ length: 30 }, (_, i) => ({ service: `s${i}`, username: "u", secret: "x" }));
  fs.writeFileSync(f, JSON.stringify([{ service: "a\u0000b\nc\u007f" + "s".repeat(100), username: "u\u001b[31m" + "n".repeat(200), secret: "x" }, ...many]));
  const n = accountNames(f);
  assert.equal(n.length, 20);
  assert.equal(n[0]!.service, ("abc" + "s".repeat(100)).slice(0, 60));
  assert.equal(n[0]!.username, ("u[31m" + "n".repeat(200)).slice(0, 120));
});

test("secrets under 6 characters are left alone, and a changed file is read again", () => {
  const f = tmp();
  fs.writeFileSync(f, JSON.stringify([{ service: "a", username: "b", secret: "short" }, { service: "c", username: "d", secret: "long-enough" }]));
  const s = accountSecrets(f);
  assert.deepEqual(s(), ["long-enough"]);
  fs.writeFileSync(f, JSON.stringify([{ service: "a", username: "b", secret: "a-new-secret" }]));
  const t = Date.now() / 1000 + 5;
  fs.utimesSync(f, t, t);
  assert.deepEqual(s(), ["a-new-secret"]);
});
