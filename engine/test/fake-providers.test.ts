import assert from "node:assert/strict";
import { test } from "node:test";
import { signature, startFakeProvider } from "./fixtures/fake-providers.mjs";
import type { Kind, Reply } from "./fixtures/fake-providers.mjs";

const PATH: Record<Kind, string> = {
  chat: "/v1/chat/completions",
  responses: "/v1/responses",
  gemini: "/v1beta/models/m-1:streamGenerateContent?alt=sse",
  messages: "/v1/messages?beta=true",
};
const KINDS = Object.keys(PATH) as Kind[];

const post = (url: string, body: object) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const eventsOf = (text: string) => text.split("\n\n").flatMap((b) => {
  const line = b.split("\n").find((l) => l.startsWith("data: "));
  return line && line !== "data: [DONE]" ? [JSON.parse(line.slice(6))] : [];
});

async function ask(kind: Kind, reply: Reply, body: object = {}) {
  const fake = await startFakeProvider(kind, [reply]);
  try {
    const res = await post(fake.url + PATH[kind], { model: "m-1", stream: true, ...body });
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
