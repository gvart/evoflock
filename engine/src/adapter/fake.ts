import type { ModelAdapter, ModelEvent, WakeRequest } from "./types.ts";

export function fakeAdapter(scripts: ((req: WakeRequest) => ModelEvent[] | Promise<ModelEvent[]>)[]): ModelAdapter {
  let i = 0;
  return {
    async *run(req, signal) {
      const script = scripts[Math.min(i++, scripts.length - 1)];
      const events = script ? await script(req) : [];
      let ended = false;
      for (const e of events) {
        if (signal.aborted) break;
        if (e.type === "end") ended = true;
        yield e;
        if (ended) return;
      }
      yield signal.aborted
        ? { type: "end", reason: "aborted", costUsd: 0 }
        : { type: "end", reason: "done", costUsd: 0 };
    },
  };
}
