import { test } from "node:test";
import assert from "node:assert/strict";
import { startFace } from "../src/face/server.ts";

test("a second face on a busy port does not throw or crash", async () => {
  const a = startFace(47312);
  await new Promise((r) => setTimeout(r, 100));
  const errors: unknown[] = [];
  const orig = console.error;
  console.error = (...x: unknown[]) => void errors.push(x);
  try {
    let b!: ReturnType<typeof startFace>;
    assert.doesNotThrow(() => (b = startFace(47312)));
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(errors.length, 1);
    await b.close();
  } finally {
    console.error = orig;
    await a.close();
  }
});
