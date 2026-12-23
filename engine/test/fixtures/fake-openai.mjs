// Stand-in for an OpenAI-compatible model server. Each POST /v1/chat/completions takes the next reply of the script.
import http from "node:http";

const USAGE = {
  prompt_tokens: 1200,
  completion_tokens: 40,
  total_tokens: 1240,
  prompt_tokens_details: { cached_tokens: 800, cache_write_tokens: 100 },
  completion_tokens_details: { reasoning_tokens: 12 },
};

const halves = (s) => [s.slice(0, Math.ceil(s.length / 2)), s.slice(Math.ceil(s.length / 2))].filter(Boolean);

export async function startFakeOpenai(script) {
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
  const json = (res, status, body) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  let n = 0;

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    try {
      for await (const c of req) chunks.push(c);
    } catch {
      return; // the client left in the middle
    }
    const raw = Buffer.concat(chunks).toString();
    let body = null;
    try {
      body = raw ? JSON.parse(raw) : null;
    } catch {}
    const method = req.method ?? "";
    const url = req.url ?? "";
    requests.push({ method, url, headers: req.headers, body });

    if (method === "GET" && url === "/v1/models") return json(res, 200, { object: "list", data: [{ id: "fake-model", object: "model" }] });
    if (method !== "POST" || url !== "/v1/chat/completions") return json(res, 404, { error: { message: "not found" } });

    const next = replies.shift();
    const reply = typeof next === "function" ? next(body) : next;
    if (!reply) return json(res, 400, { error: { message: "the script has no more replies" } });
    if (reply.status) {
      if (reply.hangMs) await wait(reply.hangMs);
      return json(res, reply.status, { error: { message: `scripted error ${reply.status}`, code: reply.status } });
    }

    const id = `chatcmpl-${++n}`;
    const send = (extra) => res.write(`data: ${JSON.stringify({ id, object: "chat.completion.chunk", created: 0, model: body?.model, ...extra })}\n\n`);
    const delta = (d, finish = null) => send({ choices: [{ index: 0, delta: d, finish_reason: finish }] });
    res.writeHead(200, { "content-type": "text/event-stream" });
    delta({ role: "assistant" });
    for (const part of halves(reply.thinking ?? "")) delta({ reasoning_content: part });
    for (const part of halves(reply.text ?? "")) delta({ content: part });
    if (reply.tool) {
      delta({ tool_calls: [{ index: 0, id: `call_${n}`, type: "function", function: { name: reply.tool.name, arguments: "" } }] });
      for (const part of halves(typeof reply.tool.args === "string" ? reply.tool.args : JSON.stringify(reply.tool.args))) delta({ tool_calls: [{ index: 0, function: { arguments: part } }] });
    }
    if (reply.drop) return setTimeout(() => res.destroy(), 100); // once the client has read what came before
    if (reply.hangMs) await wait(reply.hangMs);
    delta({}, reply.tool ? "tool_calls" : "stop");
    send({ choices: [], usage: reply.promptTokens ? { prompt_tokens: reply.promptTokens(raw.length), completion_tokens: 40, total_tokens: reply.promptTokens(raw.length) + 40 } : USAGE });
    res.end("data: [DONE]\n\n");
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(undefined)));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise((resolve) => {
      for (const t of timers) clearTimeout(t);
      server.close(() => resolve());
      server.closeAllConnections();
    }),
  };
}
