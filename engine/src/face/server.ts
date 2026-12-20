import http from "node:http";
import fs from "node:fs";
import type { Mood } from "../brain.ts";

export type FaceState = {
  activity: "awake" | "asleep" | "cant-think";
  mood: Mood;
  energy: number;
  doing: string;
  saying: string | null;
  nextWakeAt: number | null;
};

const PAGE = new URL("./index.html", import.meta.url);

const INITIAL: FaceState = {
  activity: "asleep",
  mood: { valence: 0, arousal: 0.2, word: "asleep", cause: "", at: 0 },
  energy: 0.5,
  doing: "",
  saying: null,
  nextWakeAt: null,
};

export function startFace(port: number): { update(s: FaceState): void; close(): Promise<void> } {
  let state: FaceState = INITIAL;
  const clients = new Set<http.ServerResponse>();
  const send = (res: http.ServerResponse) => res.write(`data: ${JSON.stringify(state)}\n\n`);

  const server = http.createServer((req, res) => {
    const path = (req.url ?? "/").split("?")[0];
    if (req.method === "GET" && path === "/") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(fs.readFileSync(PAGE));
    } else if (req.method === "GET" && path === "/state") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
      clients.add(res);
      req.on("close", () => clients.delete(res));
      send(res);
    } else {
      res.writeHead(404).end();
    }
  });
  server.listen(port, "127.0.0.1");

  const ping = setInterval(() => {
    for (const c of clients) c.write(": ping\n\n");
  }, 15_000);
  ping.unref();

  return {
    update(s) {
      state = s;
      for (const c of clients) send(c);
    },
    close() {
      clearInterval(ping);
      for (const c of clients) c.end();
      clients.clear();
      return new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    },
  };
}
