import { claudeTools, readBounds } from "./bounds.ts";
import { boardFrom, hasBoard, modelEnv } from "./board.ts";
import { whiteboardsFrom } from "./whiteboards.ts";
import { chatFrom } from "./chat.ts";
import { OWN_MODEL_KEY, ROLE_KEY, rolesFrom } from "./roles.ts";
import { CALLS_KEY, callsFrom } from "./calls.ts";
import { JOBS_KEY, jobsFrom } from "./jobs.ts";
import { PROJECTS_KEY, projectsFrom } from "./projects.ts";
import { PLACE_KEY, placeFrom } from "./place.ts";
import { readLife } from "./lifespan.ts";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { systemClock } from "./clock.ts";
import { loadConfig } from "./config.ts";
import { openBrainDb } from "./db.ts";
import { takeGenes } from "./genes.ts";
import { openJournal } from "./journal.ts";
import { accountSecrets } from "./accounts.ts";
import { Brain } from "./brain.ts";
import type { Wake } from "./brain.ts";
import { claudeAdapter } from "./adapter/claude.ts";
import { gatewayEnv } from "./adapter/gateway.ts";
import { piAdapter } from "./adapter/pi.ts";
import { contextWindow, mindAdapter, relayEnv } from "./mind.ts";
import { purse } from "./purse.ts";
import type { ModelAdapter, ModelEvent } from "./adapter/types.ts";
import { canManage, detectBody } from "./hardware.ts";
import { startFace } from "./face/server.ts";
import { gitEnv } from "./connections.ts";
import { Life, WAKE_END_FILE } from "./life.ts";
import { engineHead, healthCheck, keepGood } from "./keep.ts";

const MIN = 60_000;
const dataDir = process.env.CREATURE_DATA || path.join(os.homedir(), ".creature");
const engineDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const clock = systemClock;

fs.mkdirSync(path.join(dataDir, "control", "inbox"), { recursive: true });
const config = () => loadConfig(dataDir, process.env);
const secrets = accountSecrets(config().accountsFile);
const journal = openJournal(dataDir, clock, secrets);
const brain = new Brain(openBrainDb(dataDir, clock), clock, journal);
takeGenes(brain.db, dataDir, journal);

// a short scripted wake, so the face can run without a model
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
// the board, when this host has one: its tools run beside the others
const boardEnv = process.env.BOARD_URL && process.env.BOARD_TOKEN ? { BOARD_URL: process.env.BOARD_URL, BOARD_TOKEN: process.env.BOARD_TOKEN } : {};
// the chat's rooms are on the same address; without them, or on its own, it has the plain say
const chatEnv = () => (boardEnv.BOARD_URL && brain.state("chat") === "1" && readLife(dataDir)?.mode !== "alone" ? { CHAT_URL: boardEnv.BOARD_URL, CHAT_TOKEN: boardEnv.BOARD_TOKEN! } : {});
// so is its role, while it has one, and the choice of its own model, while it has that
const roleEnv = (all: boolean) => (boardEnv.BOARD_URL && (all || brain.state(ROLE_KEY) === "1" || brain.state(OWN_MODEL_KEY) === "1") ? { ROLE_URL: boardEnv.BOARD_URL, ROLE_TOKEN: boardEnv.BOARD_TOKEN! } : {});
// a place it shares with a few others has an address of its own
const placeEnv = (): Record<string, string> => (process.env.PLACE_URL && process.env.PLACE_TOKEN && brain.state(PLACE_KEY) ? { PLACE_URL: process.env.PLACE_URL, PLACE_TOKEN: process.env.PLACE_TOKEN } : {});
// and its projects, while it is in one, or can start one for its person
const projectEnv = () => (boardEnv.BOARD_URL && (mayAsk() || brain.state(PROJECTS_KEY)) ? { PROJECT_URL: boardEnv.BOARD_URL, PROJECT_TOKEN: boardEnv.BOARD_TOKEN! } : {});
// and its jobs, while it has one, and those it can call for a task
const jobEnv = () => (boardEnv.BOARD_URL && (brain.state(JOBS_KEY) === "1" || brain.state(CALLS_KEY) === "1") ? { JOB_URL: boardEnv.BOARD_URL, JOB_TOKEN: boardEnv.BOARD_TOKEN! } : {});
// and the whiteboards, unless it lives on its own
// one that lives on its own has only its own, and is told of nobody else
const whiteboardEnv = () => (boardEnv.BOARD_URL ? { WHITEBOARD_URL: boardEnv.BOARD_URL, WHITEBOARD_TOKEN: boardEnv.BOARD_TOKEN!, ...(readLife(dataDir)?.mode === "alone" ? { WHITEBOARD_ALONE: "1" } : {}) } : {});
const bounds = readBounds(process.env);
const nudgePath = path.join(engineDir, "src", "nudge.ts");
const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
// it can ask its person for what it may not do yet, unless it lives on its own
const mayAsk = () => !!boardEnv.BOARD_URL && brain.state("chat") === "1" && readLife(dataDir)?.mode !== "alone";
const rightsEnv = (all: boolean): Record<string, string> => (mayAsk() ? { RIGHTS_URL: boardEnv.BOARD_URL!, RIGHTS_TOKEN: boardEnv.BOARD_TOKEN!, ...(bounds.commands ? { RIGHTS_PACKAGES: "1" } : {}), ...(all ? { RIGHTS_ALL: "1" } : {}) } : {});
/** `roomy`: its model has room for every tool that it could be allowed to use in the middle of a wake. */
const mcpServers = (wakeId: number, roomy = false) => ({
  self: { command: process.execPath, args: [selfToolsPath], env: { CREATURE_DATA: dataDir, CREATURE_WAKE_ID: String(wakeId), ...(hasBoard(brain, brain.state("born") === "1") ? boardEnv : {}), ...chatEnv(), ...rightsEnv(roomy), ...roleEnv(roomy && mayAsk()), ...placeEnv(), ...projectEnv(), ...jobEnv(), ...whiteboardEnv() } },
});
// after each tool call: what its person wrote meanwhile, and a reminder when the wake is near its end.
// Before a subagent: it runs beside the one who starts it, and on a computer that is too hot only one at a time
const nudgeHook = (matcher: string, ...args: string[]) => [{ matcher, hooks: [{ type: "command", command: [process.execPath, nudgePath, ...args].map(quote).join(" ") }] }];
const helpersDir = path.join(dataDir, "helpers");
const hooks = {
  PreToolUse: nudgeHook("Agent|Task", "--apart", helpersDir),
  SubagentStart: nudgeHook("", "--began", helpersDir),
  SubagentStop: nudgeHook("", "--done", helpersDir),
  PostToolUse: nudgeHook("", path.join(dataDir, WAKE_END_FILE)),
};
// Claude Code would name itself in commits and pull requests. The second is what older ones of it know
const UNNAMED = { attribution: { commit: "", pr: "" }, includeCoAuthoredBy: false };
const adapter: ModelAdapter =
  process.env.CREATURE_FAKE === "1"
    ? demoAdapter()
    : mindAdapter(claudeAdapter({
        bin: process.env.CLAUDE_BIN || "claude",
        // its shell never holds the board's address or token: only the tool server needs them
        env: { ...modelEnv(process.env), ...gitEnv(dataDir) },
        mcpConfig: (wakeId) => ({ mcpServers: mcpServers(wakeId, true) }),
        settings: () => ({ hooks, ...UNNAMED }),
        tools: claudeTools(bounds),
      }), (mind, url, token) => piAdapter({
        bin: process.env.PI_BIN || "pi",
        url,
        token,
        format: mind.format === "messages" ? undefined : mind.format,
        thinks: mind.thinks,
        contextWindow: () => contextWindow(mind),
        mcpServers: (wakeId) => mcpServers(wakeId),
        wakeEndFile: path.join(dataDir, WAKE_END_FILE),
        bounds,
        env: { ...relayEnv(process.env), ...gitEnv(dataDir) },
      }), (mind, url, token) => claudeAdapter({
        bin: process.env.CLAUDE_BIN || "claude",
        env: { ...gatewayEnv(process.env, url, token, mind, path.join(dataDir, "claude")), ...gitEnv(dataDir) },
        mcpConfig: (wakeId) => ({ mcpServers: mcpServers(wakeId, true) }),
        // its search is paid for apart from the model, and is not to be had here
        settings: () => ({ hooks, ...UNNAMED, permissions: { deny: ["WebSearch"] } }),
        tools: claudeTools(bounds),
      }), process.env);

// the code running now, before any change it makes to itself
const startHead = engineHead(engineDir);
const keep = (w: Wake) =>
  keepGood(engineDir, startHead, w, (e) => journal.write("keep-failed", w.id, { error: e instanceof Error ? e.message : String(e) }));

const face = startFace(config().facePort, {
  dir: config().faceDir,
  clock,
  onFallback: (at) => {
    journal.write("face-fallback", null, { at });
    brain.setState("faceFallbackAt", String(at));
  },
});
const manages = canManage();
brain.setState("manages", manages ? "1" : "0"); // its page says so
const life = new Life({ brain, adapter, config, clock, journal, body: { ...detectBody(), ...(manages ? { manages: true } : {}), faceUrl: `http://127.0.0.1:${config().facePort}` }, onState: (s) => face.update(s),
  onWakeEnd: keep,
  onRestart: () => void shutdown(),
  faceOwn: () => face.servingOwn(),
  engine: { version: startHead?.slice(0, 7) ?? null, startedAt: clock.now() },
  secrets,
  bounds,
  canvasDir: path.join(os.homedir(), "canvas"),
  whiteboards: !!boardEnv.BOARD_URL,
  boards: whiteboardsFrom(process.env.BOARD_URL, process.env.BOARD_TOKEN),
  board: boardFrom(process.env),
  chat: chatFrom(process.env.BOARD_URL, process.env.BOARD_TOKEN),
  roles: rolesFrom(process.env.BOARD_URL, process.env.BOARD_TOKEN),
  jobs: jobsFrom(process.env.BOARD_URL, process.env.BOARD_TOKEN),
  calls: callsFrom(process.env.BOARD_URL, process.env.BOARD_TOKEN),
  projects: projectsFrom(process.env.BOARD_URL, process.env.BOARD_TOKEN),
  place: placeFrom(process.env.PLACE_URL, process.env.PLACE_TOKEN),
  claudePays: process.env.ANTHROPIC_API_KEY && !process.env.CLAUDE_CODE_OAUTH_TOKEN ? "money" : "plan",
  purse: process.env.MIND_URL && process.env.MIND_TOKEN ? purse(process.env.MIND_URL, process.env.MIND_TOKEN, clock) : null,
});
life.recover();

let timer: NodeJS.Timeout | undefined;
let stopped = false;
const health = healthCheck({ file: path.join(dataDir, "healthy"), clock });
const loop = async () => {
  try {
    await life.tick();
    health.tick(true);
  } catch (e) {
    health.tick(false);
    journal.write("tick-error", null, { error: e instanceof Error ? e.message : String(e) });
  }
  if (!stopped) timer = setTimeout(loop, 1000);
};
void loop();

const shutdown = async () => {
  if (stopped) return;
  stopped = true;
  clearTimeout(timer);
  await life.stop();
  health.shutdown();
  await face.close();
  process.exit(0);
};
process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
