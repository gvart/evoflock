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
  dreams: string[]; // memory fragments while asleep and dreaming
};

const PAGE = new URL("./index.html", import.meta.url);

const INITIAL: FaceState = {
  activity: "asleep",
  mood: { valence: 0, arousal: 0.2, word: "asleep", cause: "", at: 0 },
  energy: 0.5,
  doing: "",
  saying: null,
  nextWakeAt: null,
  dreams: [],
};

export function startFace(port: number): { update(s: FaceState): void; close(): Promise<void> } {
  let state: FaceState = INITIAL;
  const clients = new Set<http.ServerResponse>();
  const live = (res: http.ServerResponse) => !res.destroyed && !res.writableEnded;
  const send = (res: http.ServerResponse) => {
    if (live(res)) res.write(`data: ${JSON.stringify(state)}\n\n`);
  };

  const server = http.createServer((req, res) => {
    const path = (req.url ?? "/").split("?")[0];
    if (req.method === "GET" && path === "/") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(fs.readFileSync(PAGE));
    } else if (req.method === "GET" && path === "/state") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
      clients.add(res);
      res.on("close", () => clients.delete(res));
      res.on("error", () => clients.delete(res));
      send(res);
    } else {
      res.writeHead(404).end();
    }
  });
  // The face is optional: if it cannot bind, say so once and carry on.
  server.on("error", (e) => console.error(`face: cannot serve on 127.0.0.1:${port}: ${e.message}`));
  server.listen(port, "127.0.0.1");

  const ping = setInterval(() => {
    for (const c of clients) if (live(c)) c.write(": ping\n\n");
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
