import assert from "node:assert/strict";
import { test } from "node:test";
import { signature, startFakeProvider } from "./fixtures/fake-providers.mjs";
import type { Kind, Price, Reply } from "./fixtures/fake-providers.mjs";

const PATH: Record<Kind, string> = {
  chat: "/v1/chat/completions",
  responses: "/v1/responses",
  gemini: "/v1beta/models/m-1:streamGenerateContent?alt=sse",
  messages: "/v1/messages?beta=true",
};
const KINDS = Object.keys(PATH) as Kind[];

// OpenAI and those like it tell the usage of a stream only when asked
const ASKED = { stream_options: { include_usage: true } };
const post = (url: string, body: object) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const eventsOf = (text: string) => text.split("\n\n").flatMap((b) => {
  const line = b.split("\n").find((l) => l.startsWith("data: "));
  return line && line !== "data: [DONE]" ? [JSON.parse(line.slice(6))] : [];
});

async function ask(kind: Kind, reply: Reply, body: object = {}, price?: Price) {
  const fake = await startFakeProvider(kind, [reply], price);
  try {
    const res = await post(fake.url + PATH[kind], { model: "m-1", stream: true, ...ASKED, ...body });
    return { res, events: eventsOf(await res.text()), fake };
  } finally {
    await fake.close();
  }
}

// what a reader of each format finds in its events
const READ: Record<Kind, (events: any[]) => { text: string; tool: unknown; usage: unknown[] }> = {
  chat: (ev) => ({
    text: ev.map((e) => e.choices[0]?.delta.content ?? "").join(""),
    tool: JSON.parse(ev.map((e) => e.choices[0]?.delta.tool_calls?.[0].function.arguments ?? "").join("")),
    usage: ev.flatMap((e) => (e.usage ? [e.usage] : [])),
  }),
  responses: (ev) => ({
    text: ev.map((e) => (e.type === "response.output_text.delta" ? e.delta : "")).join(""),
    tool: JSON.parse(ev.map((e) => (e.type === "response.function_call_arguments.delta" ? e.delta : "")).join("")),
    usage: ev.flatMap((e) => (e.response?.usage ? [e.response.usage] : [])),
  }),
  gemini: (ev) => ({
    text: ev.flatMap((e) => e.candidates[0].content.parts).map((p) => (p.thought ? "" : (p.text ?? ""))).join(""),
    tool: ev.flatMap((e) => e.candidates[0].content.parts).find((p) => p.functionCall).functionCall.args,
    usage: ev.flatMap((e) => (e.usageMetadata ? [e.usageMetadata] : [])),
  }),
  messages: (ev) => ({
    text: ev.map((e) => (e.delta?.type === "text_delta" ? e.delta.text : "")).join(""),
    tool: JSON.parse(ev.map((e) => (e.delta?.type === "input_json_delta" ? e.delta.partial_json : "")).join("")),
    usage: ev.flatMap((e) => (e.usage || e.message?.usage ? [e.usage ?? e.message.usage] : [])),
  }),
};

for (const kind of KINDS) {
  test(`${kind}: thinking, text and a tool call arrive whole, with usage`, async () => {
    const reply = { thinking: "let me think", text: "Hello there", tool: { name: "look", args: { at: "the sky", times: 2 } } };
    const { events, fake } = await ask(kind, reply, { include: ["reasoning.encrypted_content"] });
    const read = READ[kind](events);
    assert.equal(read.text, "Hello there");
    assert.deepEqual(read.tool, { at: "the sky", times: 2 });
    assert.ok(read.usage.length > 0);
    assert.equal(JSON.stringify(events).includes(signature(1)), kind !== "chat");
    assert.equal(fake.requests[0]!.path, PATH[kind]);
    assert.equal(fake.requests[0]!.body.model, "m-1");
  });

  test(`${kind}: usage can be another one or missing`, async () => {
    const tool = { name: "look", args: {} };
    const own = await ask(kind, { tool, usage: { output_tokens: 7, mine: true } });
    assert.equal((READ[kind](own.events).usage.at(-1) as { output_tokens: number }).output_tokens, 7);
    assert.deepEqual(READ[kind]((await ask(kind, { tool, usage: null })).events).usage, []);
  });

  test(`${kind}: breaks off after the given number of events`, async () => {
    const fake = await startFakeProvider(kind, [{ text: "Hello there", cutAfter: 2 }]);
    const res = await post(fake.url + PATH[kind], { model: "m-1", stream: true });
    let text = "";
    await assert.rejects(async () => {
      for await (const c of res.body!.pipeThrough(new TextDecoderStream())) text += c;
    });
    await fake.close();
    assert.equal(eventsOf(text).length, 2);
  });

  test(`${kind}: an error as scripted, then 400 once the script has run out`, async () => {
    const fake = await startFakeProvider(kind, [{ status: 429, body: { mine: 1 }, headers: { "x-should-retry": "false" } }, { status: 503 }]);
    const [a, b, c] = [await post(fake.url + PATH[kind], {}), await post(fake.url + PATH[kind], {}), await post(fake.url + PATH[kind], {})];
    await fake.close();
    assert.deepEqual([a.status, b.status, c.status], [429, 503, 400]);
    assert.equal(a.headers.get("x-should-retry"), "false");
    assert.deepEqual(await a.json(), { mine: 1 });
    assert.match(await c.text(), /no more replies/);
  });

  test(`${kind}: answers in one piece when no stream is asked for`, async () => {
    const fake = await startFakeProvider(kind, [{ text: "Hello there" }]);
    const res = await post(fake.url + PATH[kind].replace("streamGenerateContent?alt=sse", "generateContent"), { model: "m-1" });
    const body = await res.text();
    await fake.close();
    assert.match(res.headers.get("content-type")!, /json/);
    assert.match(body, /"usage/);
    if (kind !== "gemini") assert.match(body, /Hello there/);
  });
}

test("an encrypted thought comes only when it was asked for", async () => {
  const { events } = await ask("responses", { thinking: "hm" });
  assert.ok(!JSON.stringify(events).includes("encrypted_content"));
});

test("hangs before the last events", async () => {
  const began = performance.now();
  const { events } = await ask("messages", { text: "Hi", hangMs: 150 });
  assert.ok(performance.now() - began >= 145);
  assert.equal(events.at(-1).type, "message_stop");
});

test("a reply can depend on the request; another address is kept, gets 404 and takes no reply; bytes are bytes", async () => {
  const fake = await startFakeProvider("messages", [(r) => ({ status: r.body.model === "small" ? 418 : 500 })]);
  const other = await post(`${fake.url}/v1/messages/count_tokens`, { model: "big" });
  const own = await post(fake.url + PATH.messages, { model: "small", text: "Привіт" });
  await fake.close();
  assert.deepEqual([other.status, own.status], [404, 418]);
  assert.deepEqual(fake.requests.map((r) => r.path), ["/v1/messages/count_tokens", PATH.messages]);
  assert.equal(fake.requests[1]!.bytes, Buffer.byteLength(JSON.stringify({ model: "small", text: "Привіт" })));
});

const early = (events: any[]) => events.slice(0, -1).map((e) => e.usageMetadata);
test("gemini: counts grow, and only the chunk with the finish reason has the final ones", async () => {
  const { events } = await ask("gemini", { thinking: "let me think", text: "Hello there" });
  const last = events.at(-1);
  assert.equal(last.candidates[0].finishReason, "STOP");
  assert.deepEqual(last.usageMetadata, { promptTokenCount: 1200, cachedContentTokenCount: 800, candidatesTokenCount: 28, thoughtsTokenCount: 12, totalTokenCount: 1240 });
  const totals = events.map((e) => e.usageMetadata.totalTokenCount);
  assert.ok(totals.length > 2 && totals.every((t, i) => i === 0 || t > totals[i - 1]!), String(totals));
  for (const u of early(events)) {
    assert.equal(u.promptTokenCount, 1200);
    assert.equal(u.candidatesTokenCount + u.thoughtsTokenCount, u.totalTokenCount - 1200);
  }
});

test("gemini: cut before the finish reason, the final counts never arrive", async () => {
  const fake = await startFakeProvider("gemini", [{ text: "Hello there", cutAfter: 99 }]);
  const { text, broke } = await readAll(await post(fake.url + PATH.gemini, {}));
  await fake.close();
  const events = eventsOf(text);
  assert.ok(broke);
  assert.equal(events.length, 2);
  assert.ok(events.every((e) => !e.candidates[0].finishReason && e.usageMetadata.totalTokenCount < 1240));
});

// everything that came, and whether the connection broke
async function readAll(res: Response) {
  let text = "";
  try {
    for await (const c of res.body!.pipeThrough(new TextDecoderStream())) text += c;
    return { text, broke: false };
  } catch {
    return { text, broke: true };
  }
}

for (const kind of KINDS) {
  test(`${kind}: a break after more events than there are still comes before the end, and also breaks an answer in one piece`, async () => {
    const fake = await startFakeProvider(kind, [{ text: "Hello there", cutAfter: 99 }, { text: "Hello there", cutAfter: 0 }]);
    const stream = await readAll(await post(fake.url + PATH[kind], { stream: true, ...ASKED }));
    const whole = await readAll(await post(fake.url + PATH[kind].replace("streamGenerateContent?alt=sse", "generateContent"), {}));
    await fake.close();
    assert.ok(stream.broke && whole.broke);
    assert.doesNotMatch(stream.text, /\[DONE\]|response\.completed|finishReason|message_stop/);
    assert.throws(() => JSON.parse(whole.text));
  });
}

test("chat: usage in a stream only for a caller that asked for it", async () => {
  const { events } = await ask("chat", { text: "Hi" }, { stream_options: undefined });
  assert.ok(!JSON.stringify(events).includes("usage"));
});

// the last event of each format, by how it ends
const ENDS: [Kind, "cap" | "error" | "failed", (e: any) => unknown, unknown][] = [
  ["chat", "cap", (e) => e.choices[0]?.finish_reason, "length"],
  ["responses", "cap", (e) => e.type === "response.incomplete" && [e.response.status, e.response.incomplete_details.reason, e.response.usage.output_tokens], ["incomplete", "max_output_tokens", 40]],
  ["gemini", "cap", (e) => e.candidates[0].finishReason, "MAX_TOKENS"],
  ["messages", "cap", (e) => e.delta?.stop_reason, "max_tokens"],
  ["chat", "error", (e) => e.error && [e.error.code, e.choices[0].finish_reason], [502, "error"]],
  ["responses", "error", (e) => e.type === "error" && e.code, "server_error"],
  ["gemini", "error", (e) => e.error?.code, 503],
  ["messages", "error", (e) => e.type === "error" && e.error.type, "overloaded_error"],
  ["responses", "failed", (e) => e.type === "response.failed" && [e.response.status, e.response.error.code, e.response.usage.output_tokens], ["failed", "server_error", 40]],
];
for (const [kind, end, find, expected] of ENDS) {
  test(`${kind}: ends with "${end}" inside a 200`, async () => {
    const { res, events } = await ask(kind, { text: "Hello there", end });
    assert.equal(res.status, 200);
    assert.ok(events.some((e) => JSON.stringify(find(e)) === JSON.stringify(expected)), JSON.stringify(events.slice(-2)));
    assert.ok(JSON.stringify(events).includes("Hello"));
    if (end === "error") assert.deepEqual(find(events.at(-1)), expected);
  });
}
test("an ending the format does not have is refused loudly", async () => {
  const { res } = await ask("chat", { text: "Hi", end: "failed" });
  assert.equal(res.status, 400);
});

// 300 new, 800 cached, 100 written, 40 out; gemini tells no writes, so 400 new
const PRICE: Price = { input: 1, cached: 0.1, write: 2, output: 10 };
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-12, `${a} is not ${b}`);
for (const kind of KINDS) {
  test(`${kind}: adds up what it bills, also for an answer that broke off, told no usage or ended in an error`, async () => {
    const one = (kind === "gemini" ? 400 + 80 + 400 : 300 + 80 + 200 + 400) / 1e6;
    const replies: Reply[] = [{ text: "Hi" }, { text: "Hi", usage: null }, { text: "Hi", cutAfter: 1 }, { text: "Hi", end: "error" }];
    const fake = await startFakeProvider(kind, [...replies, { status: 500 }, { status: 500, bill: { prompt: 1000, cached: 0, write: 0, output: 0 } }], PRICE);
    for (const [i] of replies.entries()) {
      await readAll(await post(fake.url + PATH[kind], { stream: true }));
      near(fake.billed(), one * (i + 1));
    }
    await post(fake.url + PATH[kind], {});
    near(fake.billed(), one * 4);
    await post(fake.url + PATH[kind], {});
    near(fake.billed(), one * 4 + 0.001);
    await fake.close();
  });
}

test("the bill: a long prompt at its own rates, a price per call, and a cost the answer names itself", async () => {
  const over = { above: 1000, input: 2, cached: 0.2, write: 4, output: 20 };
  near((await ask("chat", { text: "Hi" }, {}, { ...PRICE, over, call: 0.5 })).fake.billed(), 0.5 + (2 * 980) / 1e6);
  near((await ask("chat", { text: "Hi" }, {}, { ...PRICE, over: { ...over, above: 1200 } })).fake.billed(), 980 / 1e6);
  near((await ask("chat", { text: "Hi", usage: { prompt_tokens: 5, cost: 0.25 } }, {}, PRICE)).fake.billed(), 0.25);
});

test("without a price there is no bill to read", async () => {
  const { fake } = await ask("chat", { text: "Hi" });
  assert.throws(() => fake.billed(), /no price/);
});

test("a Date can be left out, or be any the script gives", async () => {
  const fake = await startFakeProvider("chat", [{ text: "Hi" }, { text: "Hi", headers: { date: "Thu, 01 Jan 2026 00:00:00 GMT" } }, { text: "Hi" }]);
  try {
    const date = async () => (await post(fake.url + PATH.chat, {})).headers.get("date");
    assert.ok(Math.abs(Date.parse((await date())!) - Date.now()) < 5000);
    fake.noDate();
    assert.equal(await date(), "Thu, 01 Jan 2026 00:00:00 GMT");
    assert.equal(await date(), null);
    assert.equal((await fetch(fake.url, { method: "HEAD" })).headers.get("date"), null);
  } finally {
    await fake.close();
  }
});
