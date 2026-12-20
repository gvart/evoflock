import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { systemClock } from "./clock.ts";
import { loadConfig } from "./config.ts";
import { openBrainDb } from "./db.ts";
import { openJournal } from "./journal.ts";
import { Brain } from "./brain.ts";
import type { Wake } from "./brain.ts";
import { claudeAdapter } from "./adapter/claude.ts";
import type { ModelAdapter, ModelEvent } from "./adapter/types.ts";
import { detectBody } from "./hardware.ts";
import { startFace } from "./face/server.ts";
import { Life } from "./life.ts";

const MIN = 60_000;
const dataDir = process.env.CREATURE_DATA || path.join(os.homedir(), ".creature");
const engineDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const clock = systemClock;

fs.mkdirSync(path.join(dataDir, "control", "inbox"), { recursive: true });
const config = () => loadConfig(dataDir, process.env);
const journal = openJournal(dataDir, clock);
const brain = new Brain(openBrainDb(dataDir, clock), clock, journal);

// a short scripted wake, so the face can be watched without a model
function demoAdapter(): ModelAdapter {
  const pause = (ms: number, signal: AbortSignal) =>
    new Promise<void>((r) => {
      const t = setTimeout(r, ms);
      signal.addEventListener("abort", () => (clearTimeout(t), r()), { once: true });
    });
  return {
    async *run(req, signal) {
      const id = req.wakeId;
      const steps: [ModelEvent, () => void][] = [
        [{ type: "text", text: "Where am I?" }, () => {}],
        [{ type: "tool_call", id: "1", name: "say", input: { text: "Hello. I am here." } }, () => brain.say("Hello. I am here.", id)],
        [{ type: "tool_call", id: "2", name: "feel", input: {} }, () => brain.feel({ valence: 0.6, arousal: 0.7, word: "curious", cause: "a first look around" }, id)],
        [{ type: "tool_call", id: "3", name: "remember", input: {} }, () => brain.remember({ kind: "episode", text: "I looked around and said hello." }, id)],
        [{ type: "tool_call", id: "4", name: "rest", input: { minutes: 1 } }, () => brain.rest(id, { note: "A short look around. More soon.", nextWakeAt: clock.now() + MIN, deepNext: false })],
      ];
      for (const [ev, act] of steps) {
        await pause(2000, signal);
        if (signal.aborted) break;
        act();
        yield ev;
      }
      yield signal.aborted ? { type: "end", reason: "aborted", costUsd: 0 } : { type: "end", reason: "done", costUsd: 0 };
    },
  };
}

const selfToolsPath = path.join(engineDir, "src", "selftools.ts");
const adapter: ModelAdapter =
  process.env.CREATURE_FAKE === "1"
    ? demoAdapter()
    : claudeAdapter({
        bin: process.env.CLAUDE_BIN || "claude",
        env: process.env,
        mcpConfig: (wakeId) => ({
          mcpServers: {
            self: { command: process.execPath, args: [selfToolsPath], env: { CREATURE_DATA: dataDir, CREATURE_WAKE_ID: String(wakeId) } },
          },
        }),
      });

// keep its own engine changes after a good wake, only when the engine is its own repo
function keepGood(w: Wake): void {
  if (w.status !== "rested") return;
  const git = (...args: string[]) => execFileSync("git", ["-C", engineDir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  let top: string;
  try {
    top = fs.realpathSync(git("rev-parse", "--show-toplevel"));
  } catch {
    return; // not in a repo
  }
  if (top !== fs.realpathSync(engineDir)) return;
  try {
    git("add", "-A");
    if (git("status", "--porcelain")) {
      git("-c", "user.name=creature", "-c", "user.email=creature@localhost", "commit", "-q", "--author", "creature <creature@localhost>", "-m", `wake ${w.id}: keep my changes`);
    }
    git("tag", "-f", "last-good", "HEAD");
  } catch (e) {
    journal.write("keep-failed", w.id, { error: e instanceof Error ? e.message : String(e) });
  }
}

const face = startFace(config().facePort);
const life = new Life({ brain, adapter, config, clock, journal, body: detectBody(), onState: (s) => face.update(s), onWakeEnd: keepGood });
life.recover();

let timer: NodeJS.Timeout | undefined;
let stopped = false;
const loop = async () => {
  try {
    await life.tick();
  } catch (e) {
    journal.write("tick-error", null, { error: e instanceof Error ? e.message : String(e) });
  }
  if (!stopped) timer = setTimeout(loop, 1000);
};
void loop();

const healthy = setTimeout(() => fs.writeFileSync(path.join(dataDir, "healthy"), String(clock.now())), MIN);

const shutdown = async () => {
  if (stopped) return;
  stopped = true;
  clearTimeout(timer);
  clearTimeout(healthy);
  await life.stop();
  await face.close();
  process.exit(0);
};
process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
