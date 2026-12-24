// Stand-in for a paid model provider, one of four formats. Each model call takes the next reply of the script.
// Where each stream shape comes from is in docs/superpowers/notes/pi-1.11.0.md, "Paid formats".
import http from "node:http";

const PATHS = {
  chat: /\/chat\/completions$/,
  responses: /\/responses$/,
  gemini: /\/models\/([^/:]+):(streamGenerateContent|generateContent)$/,
  messages: /\/v1\/messages$/,
};

// The encrypted part of the thought in the nth answer. As base64: Pi drops a Google signature that is not.
export const signature = (n) => Buffer.from(`the thought of answer ${n}`).toString("base64");

const halves = (s) => [s.slice(0, Math.ceil(s.length / 2)), s.slice(Math.ceil(s.length / 2))].filter(Boolean);
const withUsage = (key, usage) => (usage === null ? {} : { [key]: usage });

// What each format answers with when nothing else is scripted: 1200 tokens in, 40 out.
const USAGE = {
  chat: {
    prompt_tokens: 1200, completion_tokens: 40, total_tokens: 1240,
    prompt_tokens_details: { cached_tokens: 800, cache_write_tokens: 100 },
    completion_tokens_details: { reasoning_tokens: 12 },
  },
  responses: {
    input_tokens: 1200, input_tokens_details: { cached_tokens: 800, cache_write_tokens: 100 },
    output_tokens: 40, output_tokens_details: { reasoning_tokens: 12 }, total_tokens: 1240,
  },
  gemini: { promptTokenCount: 1200, cachedContentTokenCount: 800, candidatesTokenCount: 28, thoughtsTokenCount: 12, totalTokenCount: 1240 },
  messages: {
    input_tokens: 300, cache_creation_input_tokens: 100, cache_read_input_tokens: 800,
    cache_creation: { ephemeral_5m_input_tokens: 100, ephemeral_1h_input_tokens: 0 },
    output_tokens: 40, service_tier: "standard",
  },
};

// the same for the bill, in one shape; prompt includes cached and write
const USED = {
  chat: (u) => ({ prompt: u.prompt_tokens, cached: u.prompt_tokens_details?.cached_tokens, write: u.prompt_tokens_details?.cache_write_tokens, output: u.completion_tokens }),
  responses: (u) => ({ prompt: u.input_tokens, cached: u.input_tokens_details?.cached_tokens, write: u.input_tokens_details?.cache_write_tokens, output: u.output_tokens }),
  gemini: (u) => ({ prompt: u.promptTokenCount, cached: u.cachedContentTokenCount, output: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) }),
  messages: (u) => ({
    prompt: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
    cached: u.cache_read_input_tokens, write: u.cache_creation_input_tokens, output: u.output_tokens,
  }),
};

function dollars(price, { prompt = 0, cached = 0, write = 0, output = 0 }) {
  const rate = price.over && prompt > price.over.above ? price.over : price;
  return (price.call ?? 0) + ((prompt - cached - write) * rate.input + cached * rate.cached + write * rate.write + output * rate.output) / 1e6;
}

const BROKE = "the answer broke off";

// Each returns the events of a stream, `last`, the ones that end it, and `whole`, the answer of a call that does not stream.
const ANSWERS = {
  chat(reply, body, n) {
    const id = `chatcmpl-${n}`;
    const usage = reply.usage === undefined ? USAGE.chat : reply.usage;
    const chunk = (extra) => ({ data: { id, object: "chat.completion.chunk", created: 0, model: body?.model, ...extra } });
    const delta = (d, finish = null) => chunk({ choices: [{ index: 0, delta: d, finish_reason: finish }] });
    const args = reply.tool && JSON.stringify(reply.tool.args);
    const finish = reply.end === "cap" ? "length" : reply.tool ? "tool_calls" : "stop";
    const error = { code: 502, message: BROKE };
    const call = (f) => ({ id: `call_${n}`, type: "function", function: { name: reply.tool.name, arguments: f } });
    return {
      events: [
        delta({ role: "assistant" }),
        ...halves(reply.thinking ?? "").map((t) => delta({ reasoning_content: t })),
        ...halves(reply.text ?? "").map((t) => delta({ content: t })),
        ...(reply.tool ? [delta({ tool_calls: [{ index: 0, ...call("") }] }), ...halves(args).map((t) => delta({ tool_calls: [{ index: 0, function: { arguments: t } }] }))] : []),
      ],
      last: reply.end === "error"
        ? [chunk({ error, choices: [{ index: 0, delta: { content: "" }, finish_reason: "error" }] })]
        : [delta({}, finish), ...(usage === null || !body?.stream_options?.include_usage ? [] : [chunk({ choices: [], usage })]), { data: "[DONE]" }],
      whole: reply.end === "error" ? { error } : {
        id, object: "chat.completion", created: 0, model: body?.model,
        choices: [{ index: 0, message: { role: "assistant", content: reply.text ?? null, ...(reply.tool && { tool_calls: [call(args)] }) }, finish_reason: finish }],
        ...withUsage("usage", usage),
      },
    };
  },

  responses(reply, body, n) {
    const usage = reply.usage === undefined ? USAGE.responses : reply.usage;
    const events = [];
    const output = [];
    const send = (type, extra) => events.push({ event: type, data: { type, ...extra } });
    const base = { id: `resp_${n}`, object: "response", created_at: 0, model: body?.model, service_tier: "default" };
    send("response.created", { response: { ...base, status: "in_progress", output: [] } });
    if (reply.thinking) {
      const at = { item_id: `rs_${n}`, output_index: output.length };
      const item = { id: at.item_id, type: "reasoning", summary: [] };
      send("response.output_item.added", { output_index: at.output_index, item });
      send("response.reasoning_summary_part.added", { ...at, summary_index: 0, part: { type: "summary_text", text: "" } });
      for (const delta of halves(reply.thinking)) send("response.reasoning_summary_text.delta", { ...at, summary_index: 0, delta });
      send("response.reasoning_summary_part.done", { ...at, summary_index: 0, part: { type: "summary_text", text: reply.thinking } });
      const done = {
        ...item, summary: [{ type: "summary_text", text: reply.thinking }],
        // only for a caller that asked for it
        ...(body?.include?.includes("reasoning.encrypted_content") && { encrypted_content: signature(n) }),
      };
      send("response.output_item.done", { output_index: at.output_index, item: done });
      output.push(done);
    }
    if (reply.text) {
      const at = { item_id: `msg_${n}`, output_index: output.length, content_index: 0 };
      const item = { id: at.item_id, type: "message", role: "assistant", status: "in_progress", content: [] };
      send("response.output_item.added", { output_index: at.output_index, item });
      send("response.content_part.added", { ...at, part: { type: "output_text", text: "", annotations: [] } });
      for (const delta of halves(reply.text)) send("response.output_text.delta", { ...at, delta });
      send("response.output_text.done", { ...at, text: reply.text });
      const done = { ...item, status: "completed", content: [{ type: "output_text", text: reply.text, annotations: [] }] };
      send("response.output_item.done", { output_index: at.output_index, item: done });
      output.push(done);
    }
    if (reply.tool) {
      const at = { item_id: `fc_${n}`, output_index: output.length };
      const args = JSON.stringify(reply.tool.args);
      const item = { id: at.item_id, type: "function_call", call_id: `call_${n}`, name: reply.tool.name, arguments: "", status: "in_progress" };
      send("response.output_item.added", { output_index: at.output_index, item });
      for (const delta of halves(args)) send("response.function_call_arguments.delta", { ...at, delta });
      send("response.function_call_arguments.done", { ...at, arguments: args });
      const done = { ...item, arguments: args, status: "completed" };
      send("response.output_item.done", { output_index: at.output_index, item: done });
      output.push(done);
    }
    const error = { code: "server_error", message: BROKE };
    if (reply.end === "error") return { events, last: [{ event: "error", data: { type: "error", ...error, param: null } }], whole: { error } };
    const [status, why] = { cap: ["incomplete", { incomplete_details: { reason: "max_output_tokens" } }], failed: ["failed", { error }] }[reply.end] ?? ["completed", {}];
    const whole = { ...base, status, ...why, output, ...withUsage("usage", usage) };
    return { events, last: [{ event: `response.${status}`, data: { type: `response.${status}`, response: whole } }], whole };
  },

  gemini(reply, body, n, model) {
    const usage = reply.usage === undefined ? USAGE.gemini : reply.usage;
    const chunk = (parts, extra, counts = usage) => ({
      candidates: [{ content: { role: "model", parts }, index: 0, ...extra }],
      ...withUsage("usageMetadata", counts), modelVersion: model, responseId: `answer-${n}`,
    });
    // before the end a chunk counts only what came so far; without a total there is nothing to share out
    const soFar = (share) => {
      if (typeof usage?.totalTokenCount !== "number") return null;
      const prompt = usage.promptTokenCount ?? 0;
      const output = Math.floor((usage.totalTokenCount - prompt) * share);
      const thoughts = Math.min(usage.thoughtsTokenCount ?? 0, output);
      return { ...usage, candidatesTokenCount: output - thoughts, thoughtsTokenCount: thoughts, totalTokenCount: prompt + output };
    };
    const thoughts = halves(reply.thinking ?? "").map((text) => ({ text, thought: true }));
    const texts = halves(reply.text ?? "").map((text) => ({ text }));
    // with a tool the signature is on the call, otherwise on the last part, which may be empty
    const end = reply.tool
      ? { functionCall: { name: reply.tool.name, args: reply.tool.args, id: `call_${n}` }, ...(reply.thinking && { thoughtSignature: signature(n) }) }
      : { text: "", ...(reply.thinking && { thoughtSignature: signature(n) }) };
    const parts = [...thoughts, ...texts];
    const finish = { finishReason: reply.end === "cap" ? "MAX_TOKENS" : "STOP" };
    const error = { error: { code: 503, message: BROKE, status: "UNAVAILABLE" } };
    return {
      events: parts.map((p, i) => ({ data: chunk([p], {}, soFar((i + 1) / (parts.length + 1))) })),
      last: [{ data: reply.end === "error" ? error : chunk([end], finish) }],
      whole: reply.end === "error" ? error : chunk([...parts, end], finish),
    };
  },

  messages(reply, body, n) {
    const usage = reply.usage === undefined ? USAGE.messages : reply.usage;
    const base = { id: `msg_${n}`, type: "message", role: "assistant", model: body?.model };
    const content = [
      ...(reply.thinking ? [{ type: "thinking", thinking: reply.thinking, signature: signature(n) }] : []),
      ...(reply.text ? [{ type: "text", text: reply.text }] : []),
      ...(reply.tool ? [{ type: "tool_use", id: `toolu_${n}`, name: reply.tool.name, input: reply.tool.args }] : []),
    ];
    const events = [];
    const send = (type, extra) => events.push({ event: type, data: { type, ...extra } });
    send("message_start", { message: { ...base, content: [], stop_reason: null, stop_sequence: null, ...withUsage("usage", usage && { ...usage, output_tokens: 1 }) } });
    send("ping", {});
    const delta = (index, d) => send("content_block_delta", { index, delta: d });
    for (const [i, b] of content.entries()) {
      const empty = { thinking: { thinking: "", signature: "" }, text: { text: "" }, tool_use: { input: {} } }[b.type];
      send("content_block_start", { index: i, content_block: { ...b, ...empty } });
      if (b.type === "thinking") {
        for (const thinking of halves(b.thinking)) delta(i, { type: "thinking_delta", thinking });
        delta(i, { type: "signature_delta", signature: b.signature });
      } else if (b.type === "text") for (const text of halves(b.text)) delta(i, { type: "text_delta", text });
      else for (const partial_json of halves(JSON.stringify(b.input))) delta(i, { type: "input_json_delta", partial_json });
      send("content_block_stop", { index: i });
    }
    const error = { type: "error", error: { type: "overloaded_error", message: BROKE } };
    if (reply.end === "error") return { events, last: [{ event: "error", data: error }], whole: error };
    const stop = { stop_reason: reply.end === "cap" ? "max_tokens" : reply.tool ? "tool_use" : "end_turn", stop_sequence: null };
    return {
      events,
      last: [
        { event: "message_delta", data: { type: "message_delta", delta: stop, ...withUsage("usage", usage && { output_tokens: usage.output_tokens }) } },
        { event: "message_stop", data: { type: "message_stop" } },
      ],
      whole: { ...base, content, ...stop, ...withUsage("usage", usage) },
    };
  },
};

const errorBody = (kind, status, message) =>
  kind === "messages" ? { type: "error", error: { type: "api_error", message } }
    : kind === "gemini" ? { error: { code: status, message, status: "SCRIPTED" } }
      : { error: { message, type: "scripted", code: null } };

export async function startFakeProvider(kind, script, price) {
  const replies = [...script];
  const requests = [];
  const timers = new Set();
  const wait = (ms) => new Promise((resolve) => {
    const t = setTimeout(() => {
      timers.delete(t);
      resolve(undefined);
    }, ms);
    timers.add(t);
  });
  let n = 0;
  let bill = 0;

  let dated = true;
  let clock = null;
  let counts = null;

  const server = http.createServer(async (req, res) => {
    res.sendDate = dated;
    if (clock) res.setHeader("date", new Date(clock()).toUTCString());
    const chunks = [];
    try {
      for await (const c of req) chunks.push(c);
    } catch {
      return; // the caller left in the middle
    }
    const raw = Buffer.concat(chunks);
    let body = null;
    try {
      body = raw.length ? JSON.parse(raw.toString()) : null;
    } catch {}
    const path = req.url ?? "";
    const request = { method: req.method ?? "", path, headers: req.headers, body, bytes: raw.length };
    requests.push(request);
    const json = (status, content, headers) => {
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(JSON.stringify(content));
    };

    if (counts && kind === "messages" && path.split("?")[0].endsWith("/v1/messages/count_tokens")) return json(200, { input_tokens: counts(request) });
    const match = PATHS[kind].exec(path.split("?")[0]);
    if (req.method !== "POST" || !match) return json(404, errorBody(kind, 404, "no such address"));
    const next = replies.shift();
    const reply = typeof next === "function" ? next(request) : next;
    if (!reply) return json(400, errorBody(kind, 400, "the script has no more replies"));
    if (reply.end === "failed" && kind !== "responses") return json(400, errorBody(kind, 400, `${kind} has no such ending: failed`));
    // an error costs nothing unless scripted; an answer costs the same however it ends and whatever it tells
    const answers = !reply.status || reply.status === 200;
    if (price && reply.bill) bill += dollars(price, reply.bill);
    else if (price && answers) bill += kind === "chat" && typeof reply.usage?.cost === "number" ? reply.usage.cost : dollars(price, USED[kind](reply.usage ?? USAGE[kind]));
    if (!answers) {
      if (reply.hangMs) await wait(reply.hangMs);
      return json(reply.status, reply.body ?? errorBody(kind, reply.status, `scripted error ${reply.status}`), reply.headers);
    }

    const answer = ANSWERS[kind](reply, body, ++n, match[1]);
    const streams = kind === "gemini" ? match[2] === "streamGenerateContent" : body?.stream === true;
    if (!streams) {
      if (reply.hangMs) await wait(reply.hangMs);
      if (reply.cutAfter === undefined) return json(200, reply.body ?? answer.whole, reply.headers);
      const text = Buffer.from(JSON.stringify(reply.body ?? answer.whole));
      res.writeHead(200, { "content-type": "application/json", "content-length": text.length, ...reply.headers });
      return res.write(text.subarray(0, text.length >> 1), () => res.destroy());
    }
    res.writeHead(200, { "content-type": "text/event-stream", ...reply.headers });
    if (kind === "chat") res.write(": OPENROUTER PROCESSING\n\n");
    const events = [...answer.events, ...answer.last];
    const cutAt = reply.cutAfter === undefined ? -1 : Math.min(reply.cutAfter, events.length - 1);
    for (const [i, e] of events.entries()) {
      if (reply.hangMs && i === answer.events.length) await wait(reply.hangMs);
      if (reply.hold && i === answer.events.length) await reply.hold;
      if (i === cutAt) return setTimeout(() => res.destroy(), 100); // once the caller has read what came before
      res.write(`${e.event ? `event: ${e.event}\n` : ""}data: ${typeof e.data === "string" ? e.data : JSON.stringify(e.data)}\n\n`);
    }
    res.end();
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(undefined)));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    requests,
    billed() {
      if (!price) throw new Error("no price was given");
      return bill;
    },
    noDate() {
      dated = false;
    },
    counts(of) {
      counts = of;
    },
    dates(now) {
      clock = now;
    },
    close: () => new Promise((resolve) => {
      for (const t of timers) clearTimeout(t);
      server.close(() => resolve());
      server.closeAllConnections();
    }),
  };
}
