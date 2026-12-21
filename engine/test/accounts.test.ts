import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { accountNames, accountSecrets } from "../src/accounts.ts";
import { lifeSection } from "../src/context.ts";

const noAccountsLine = (f: string) =>
  !lifeSection({ faceOwn: false, faceFallbackAt: null, accountsFile: "~/accounts.json", engine: { version: null, startedAt: 0, cause: "other" }, rolledBackAt: null, accounts: accountNames(f), previousWakeAt: null }).includes("Accounts");

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "accounts-")), "accounts.json");

test("a broken accounts.json gives no accounts line and no error", () => {
  const f = tmp();
  assert.ok(noAccountsLine(f));
  assert.deepEqual(accountSecrets(f)(), []);
  fs.writeFileSync(f, "{not json");
  assert.ok(noAccountsLine(f));
  assert.deepEqual(accountSecrets(f)(), []);
  fs.writeFileSync(f, JSON.stringify({ service: "a" }));
  assert.ok(noAccountsLine(f));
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

test("line separators, bidi and zero-width characters are stripped, and names are cut by code point", () => {
  const f = tmp();
  fs.writeFileSync(f, JSON.stringify([{ service: "a\u2028b\u2029c\u202ed\u2066e\u200bf\ufeffg\u200fh", username: "\u{1F600}".repeat(130), secret: "x" }]));
  const n = accountNames(f)[0]!;
  assert.equal(n.service, "abcdefgh");
  assert.equal(Array.from(n.username).length, 120);
  assert.equal(n.username, "\u{1F600}".repeat(120));
});

test("secrets under 4 characters are left alone, and a changed file is read again", () => {
  const f = tmp();
  fs.writeFileSync(f, JSON.stringify([{ service: "a", username: "b", secret: "abc" }, { service: "c", username: "d", secret: "1234" }]));
  const s = accountSecrets(f);
  assert.deepEqual(s(), ["1234"]);
  assert.equal(s(), s(), "the same array while the file is unchanged");
  fs.writeFileSync(f, JSON.stringify([{ service: "a", username: "b", secret: "a-new-secret" }]));
  const t = Date.now() / 1000 + 5;
  fs.utimesSync(f, t, t);
  assert.deepEqual(s(), ["a-new-secret"]);
});

test("the journal scrubs the base64 form of a secret", async () => {
  const { openJournal } = await import("../src/journal.ts");
  const { fakeClock } = await import("../src/clock.ts");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "journal-"));
  const secret = "hunter2-xyz";
  const b64 = Buffer.from(secret).toString("base64");
  openJournal(dir, fakeClock(0), () => [secret]).write("t", null, { out: `Authorization: Basic ${b64}` });
  const raw = fs.readFileSync(path.join(dir, "journal", "1970-01-01.jsonl"), "utf8");
  assert.ok(!raw.includes(b64));
  assert.ok(raw.includes("[secret]"));
});
