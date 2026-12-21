import http from "node:http";
import fs from "node:fs";
import type { Mood } from "../brain.ts";
import type { Clock } from "../clock.ts";
import { systemClock } from "../clock.ts";
import { faceChooser, contentType, readOrNull } from "./custom.ts";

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

export function startFace(
  port: number,
  opts: { dir?: string; clock?: Clock; onFallback?(at: number): void } = {},
): { update(s: FaceState): void; close(): Promise<void>; check(): void; servingOwn(): boolean; ready: Promise<void> } {
  const own = opts.dir ? faceChooser({ dir: opts.dir, clock: opts.clock ?? systemClock, onFallback: opts.onFallback ?? (() => {}) }) : null;
  let state: FaceState = INITIAL;
  const clients = new Set<http.ServerResponse>();
  const live = (res: http.ServerResponse) => !res.destroyed && !res.writableEnded;
  const send = (res: http.ServerResponse) => {
    if (live(res)) res.write(`data: ${JSON.stringify(state)}\n\n`);
  };

  const server = http.createServer((req, res) => {
    const path = (req.url ?? "/").split("?")[0];
    let file: string | null = null;
    let body: Buffer | null = null;
    if (req.method === "GET" && path === "/") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      const choice = own?.page();
      res.end((choice?.kind === "custom" && readOrNull(choice.file)) || fs.readFileSync(PAGE));
    } else if (req.method === "GET" && path === "/state") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
      clients.add(res);
      own?.clients(clients.size);
      const gone = () => (clients.delete(res), own?.clients(clients.size));
      res.on("close", gone);
      res.on("error", gone);
      send(res);
    } else if (req.method === "GET" && (file = own?.asset(path) ?? null) && (body = readOrNull(file))) {
      res.writeHead(200, { "content-type": contentType(file), "cache-control": "no-store" });
      res.end(body);
    } else {
      res.writeHead(404).end();
    }
  });
  // The face is optional: if it cannot bind, say so once and carry on.
  server.on("error", (e) => console.error(`face: cannot serve on 127.0.0.1:${port}: ${e.message}`));
  server.listen(port, "127.0.0.1");
  const ready = new Promise<void>((resolve) => server.once("listening", () => resolve()));

  const ping = setInterval(() => {
    for (const c of clients) if (live(c)) c.write(": ping\n\n");
    own?.check();
  }, 15_000);
  ping.unref();

  return {
    update(s) {
      state = s;
      for (const c of clients) send(c);
    },
    check: () => own?.check(),
    servingOwn: () => own?.servingOwn() ?? false,
    ready,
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
