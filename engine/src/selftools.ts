import { chatFrom, knownAs, type ChatClient } from "./chat.ts";
import { chatTools, FORM, sendFiles } from "./chat-tools.ts";
import { filmTools } from "./film-tools.ts";
import { boardFrom, OWN_BOARDS_KEY, type BoardClient } from "./board.ts";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { Brain, type Wake } from "./brain.ts";
import type { Clock } from "./clock.ts";
import { systemClock } from "./clock.ts";
import type { Config } from "./config.ts";
import { loadConfig } from "./config.ts";
import { openBrainDb } from "./db.ts";
import { FIVE_HOURS, energyLevel, opensAt, restInterval } from "./energy.ts";
import { ASKED_YES_KEY, goesOnIn, markWork } from "./day.ts";
import { KEPT, SELF_KINDS } from "./lock.ts";
import { activeWindow, kindAt, restCap } from "./schedule.ts";
import { energyBand, localZone, span } from "./context.ts";
import { clockAt, lastWakeAt, quietFrom, readLife } from "./lifespan.ts";
import { dayLimit, keptMind } from "./mind.ts";
import { leftAt, readLeft } from "./purse.ts";
import type { Left } from "./purse.ts";
import fs from "node:fs";
import type { Usage } from "./energy.ts";
import { openJournal } from "./journal.ts";
import { accountSecrets, removeOwnAccount, saveAccount } from "./accounts.ts";
import { CONNECTIONS_KEY, connectionsFrom, connectionTools } from "./connections.ts";
import { packagesTool } from "./packages.ts";
import { speakTool } from "./speak.ts";
import { pageFilmTool } from "./page-film-tool.ts";
import { rightsFrom, rightsTools, WAITS } from "./rights.ts";
import { OWN_MODEL_KEY, ownModelTool, ROLE_KEY, rolesFrom, roleTools } from "./roles.ts";
import { CALLS_KEY, callsFrom, callTool } from "./calls.ts";
import { JOBS_KEY, jobsFrom, jobTools } from "./jobs.ts";
import { rulesTool } from "./rules.ts";
import { whiteboardsFrom, whiteboardTools } from "./whiteboards.ts";
import { draftTool } from "./drafts.ts";
import { trainTools } from "./train-tools.ts";
import { publishTools } from "./publish-tools.ts";
import { BIG, NO_START_KEY, PROJECTS_KEY, projectsFrom, projectTools, startTool } from "./projects.ts";
import { PLACE_KEY, placeFrom, placeTools } from "./place.ts";
import { workTools } from "./place-work.ts";

const MIN = 60_000;
const kinds = ["episode", "belief", "preference", "person", "project", "skill", "question", "self"] as const;
const linkKinds = ["associated", "caused", "supports", "contradicts", "part-of"] as const;

const ok = (v: unknown) => ({ content: [{ type: "text" as const, text: typeof v === "string" ? v : JSON.stringify(v) }] });

function num(raw: string | null): number {
  const n = Number(raw);
  return raw !== null && Number.isFinite(n) ? n : 0;
}

function readUsage(raw: string | null): Usage {
  if (!raw) return null;
  try {
    const u = JSON.parse(raw);
    return u && u.fiveHour && u.week ? (u as Usage) : null;
  } catch {
    return null;
  }
}

/** What its last wakes took: dollars where they are paid by use, the part of the plan's week where it thinks with a plan. */
function recentUse(l: Wake[]): { recentWakeCostsUsd?: number[]; recentWakePartsOfWeek?: number[] } {
  const paid = l.filter((w) => w.pays !== "plan"), plan = l.filter((w) => w.pays === "plan");
  return {
    ...(paid.length || !plan.length ? { recentWakeCostsUsd: paid.map((w) => w.costUsd) } : {}),
    ...(plan.length ? { recentWakePartsOfWeek: plan.map((w) => w.weekDelta) } : {}),
  };
}

export function selfTools(brain: Brain, config: Config, clock: Clock, wakeId: number, board: BoardClient | null = null, chat: ChatClient | null = null): McpServer {
  const server = new McpServer({ name: "self", version: "1.0.0" });

  // Any failure inside a tool comes back as a tool error the creature can read.
  const tool = <S extends z.ZodRawShape>(
    name: string,
    description: string,
    shape: S,
    fn: (a: z.infer<z.ZodObject<S>>) => unknown,
  ) => {
    server.registerTool(name, { description, inputSchema: shape as z.ZodRawShape }, async (args: any): Promise<CallToolResult> => {
      try {
        return ok(fn(args));
      } catch (e) {
        return { isError: true, content: [{ type: "text" as const, text: e instanceof Error ? e.message : String(e) }] };
      }
    });
  };

  // in both ways of being kept as it is: no day, and no job, bends who it is. It is put back from outside as well
  const same = () => {
    if (config.lock) throw new Error(KEPT);
  };

  tool("remember", "Keep something in your memory so you can find it in later wakes. Say what it is in a sentence or two.",
    { kind: z.enum(kinds).describe("what sort of thing this is"), text: z.string().min(1), valence: z.number().min(-1).max(1).optional().describe("how it felt, -1 bad to 1 good") },
    (a) => {
      if (SELF_KINDS.includes(a.kind)) same();
      const m = brain.remember(a, wakeId);
      return { id: m.id };
    });

  tool("recall", "Search your memory with a few words. Brings back the memories that fit best, and ones tied to them. A faded memory can come back if your words fit it closely.",
    { cue: z.string().min(1), limit: z.number().int().min(1).max(20).optional() },
    (a) => brain.recall(a.cue, { limit: a.limit, wakeId, restoreMatch: config.restoreMatch }).map((m) => ({ id: m.id, kind: m.kind, text: m.text, strength: Math.round(m.strength * 100) / 100 })));

  tool("revise_belief", "Change a belief you hold when you see it differently now. Give its id, the new wording, and why. The old wording is kept, so you can look back at how your mind has moved.",
    { id: z.number().int(), text: z.string().min(1), why: z.string().min(1) },
    (a) => {
      same();
      brain.reviseBelief(a.id, a.text, a.why, wakeId);
      return "revised";
    });

  rulesTool(server, brain, same);

  tool("link", "Tie two memories together by their ids, so one brings the other to mind.",
    { from: z.number().int(), to: z.number().int(), kind: z.enum(linkKinds) },
    (a) => {
      brain.link(a.from, a.to, a.kind, wakeId);
      return "linked";
    });

  tool("feel", `Say how you feel right now. Your mood fades back to calm over about half a day.${chat ? " If it is about another creature you met in a room, say who with towards; the others are not told." : ""}`,
    { valence: z.number().min(-1).max(1).describe("-1 bad to 1 good"), arousal: z.number().min(0).max(1).describe("0 still to 1 stirred up"), word: z.string().min(1), cause: z.string(), ...(chat ? { towards: z.string().min(1).optional().describe("its name, as you know it from your rooms") } : {}) },
    (a) => {
      brain.feel({ ...a, towards: typeof a.towards === "string" ? knownAs(brain, a.towards) : undefined }, wakeId);
      return "noted";
    });

  const rights = rightsFrom(process.env.RIGHTS_URL, process.env.RIGHTS_TOKEN);
  const allProjects = projectsFrom(process.env.PROJECT_URL, process.env.PROJECT_TOKEN);
  // for its person; one that lives on its own, or is in a place for a test, has nobody to show it to
  const canStart = rights !== null && allProjects !== null && !brain.state(PLACE_KEY);
  tool("set_goal", "Give yourself something to work toward, with the reason you want it, and if you like the steps that get you there.",
    { text: z.string().min(1), reason: z.string(), steps: z.array(z.string().min(1)).optional(), asked: z.boolean().optional().describe("true when your person asked you for it: then it is work") },
    (a) => {
      if (a.asked === true && (a.steps?.length ?? 0) >= BIG && canStart && brain.state(NO_START_KEY) !== String(wakeId)) throw new Error("Your person cannot see your goals. As they asked for this, make it a project with start_project, with these steps: then they can follow it under Work");
      const g = brain.setGoal(a.text, a.reason, wakeId, a.steps ?? []);
      if (a.asked === true) markWork(brain, g.id);
      return { id: g.id, steps: brain.steps(g.id).map((s) => ({ id: s.id, text: s.text })) };
    });

  tool("step", "Work with a goal's steps: give goal and add to add a step, or give a step's id and a status to mark it done or dropped.",
    { goal: z.number().int().optional(), add: z.string().min(1).optional(), id: z.number().int().optional(), status: z.enum(["done", "dropped", "pending"]).optional() },
    (a) => {
      let s;
      if (a.goal !== undefined && a.add !== undefined) s = brain.addStep(a.goal, a.add, wakeId);
      else if (a.id !== undefined && a.status !== undefined) s = brain.setStep(a.id, a.status, wakeId);
      else throw new Error("give goal and add, or id and status");
      return { id: s.id, status: s.status, progress: brain.progress(s.goalId) };
    });

  tool("update_goal", "Change a goal's status or add a note to it.",
    { id: z.number().int(), status: z.enum(["active", "done", "dropped"]).optional(), note: z.string().optional() },
    (a) => {
      const g = brain.updateGoal(a.id, { status: a.status, note: a.note }, wakeId);
      return { id: g.id, status: g.status };
    });

  tool("update_self", "Rewrite your description of who you are. This replaces the last one and is shown to you at the start of each wake.",
    { text: z.string().min(1) },
    (a) => {
      same();
      brain.updateSelf(a.text, wakeId);
      return "updated";
    });

  filmTools(server, config);
  if (chat) chatTools(server, brain, chat, config, wakeId);
  else tool("say", `Say something to your person. They read it when they next look in. ${FORM}`,
    { text: z.string().min(1) },
    (a) => {
      brain.say(a.text, wakeId);
      return "said";
    });

  const today = (now: number) => dayLimit(keptMind(brain.state("mind")), brain, now, config.timeZone);
  const paid = () => keptMind(brain.state("mind"))?.limit.kind === "money";
  // what the engine last heard; undefined without a limit in money
  const money = (): Left | null | undefined => {
    if (!paid()) return undefined;
    try {
      return readLeft(JSON.parse(brain.state("money") ?? "null"));
    } catch {
      return null;
    }
  };
  const moneyAt = (t: number) => leftAt(money() ?? null, t) ?? undefined;
  const energyNow = () => {
    const now = clock.now();
    const window = activeWindow(config.schedule, now, config.timeZone);
    return energyLevel(
      { usage: readUsage(brain.state("usage")), ownWeek: num(brain.state("ownWeek")), ownFive: num(brain.state("ownFive")), window, ownRunMs: brain.runMsSince(now - FIVE_HOURS), now, day: today(now), money: money() },
      config,
    );
  };

  // what the engine wrote down about the end of this wake
  const wakeEndNow = (): { endsAt?: unknown; last?: unknown; why?: unknown } => {
    try {
      const f = JSON.parse(fs.readFileSync(path.join(config.dataDir, "wake-end.json"), "utf8"));
      if (f?.wakeId === wakeId) return f;
    } catch {}
    return {};
  };

  // The first rest of a wake is turned back once when it comes very early: under 10 minutes in, under
  // 20% of the wake's time used, with plenty of energy. A wake started by a message is exempt, so
  // replying and resting is fine. A second rest always rests.
  const tooEarly = (): string | null => {
    if (brain.state("restTurnedBack") === String(wakeId)) return null;
    const w = brain.wakeById(wakeId);
    if (!w || w.kind !== "wake" || w.reason === "message" || w.reason === "job" || config.onCall || brain.state(PLACE_KEY)) return null;
    const { endsAt, why } = wakeEndNow();
    // it was asked to
    if (why === "asked") return null;
    // with the money about to end, one more call could be the one too many
    if (typeof endsAt !== "number" || money()?.ending) return null;
    const now = clock.now();
    const used = now - w.startedAt;
    if (used >= 10 * MIN || used >= 0.2 * (endsAt - w.startedAt) || energyBand(energyNow()) !== "plenty") return null;
    brain.setState("restTurnedBack", String(wakeId));
    return `You still have ${span(endsAt - now)} and plenty of energy. If you really want to stop now, call rest again.`;
  };

  tool("choose_name", "Keep the name you chose for yourself. Choosing again replaces it.",
    { name: z.string() },
    (a) => {
      same();
      const name = a.name.trim();
      if (name.length < 1 || name.length > 40 || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(name)) throw new Error("a name is 1 to 40 printable characters");
      brain.setState("name", name);
      brain.journalWrite("name-chosen", wakeId, { name });
      return `Your name is ${name}.`;
    });

  tool("save_account", "Keep an account you made on some service: its name, your username and its password or key, and a note if you like. Saving the same service and username again replaces it. The password is kept out of your journal from now on.",
    { service: z.string(), username: z.string(), secret: z.string(), note: z.string().optional() },
    (a) => {
      saveAccount(config.accountsFile, a);
      brain.journalWrite("account-saved", wakeId, { service: a.service, username: a.username });
      return `Saved your ${a.service} account ${a.username}.`;
    });

  tool("remove_account", "Forget an account you made yourself, by its service and username.",
    { service: z.string(), username: z.string() },
    (a) => {
      removeOwnAccount(config.accountsFile, a.service, a.username);
      brain.journalWrite("account-removed", wakeId, { service: a.service, username: a.username });
      return `Removed your ${a.service} account ${a.username}.`;
    });

  tool("check_energy", "See how much energy you have left, when it comes back, and what your recent wakes cost, or on a plan which part of its week each took (0.01 is one percent).",
    {},
    () => {
      const usage = readUsage(brain.state("usage"));
      const now = clock.now();
      const window = activeWindow(config.schedule, now, config.timeZone);
      const day = today(now);
      const left = money();
      return {
        level: left === null ? null : energyLevel(
          {
            usage,
            ownWeek: num(brain.state("ownWeek")),
            ownFive: num(brain.state("ownFive")),
            window,
            ownRunMs: brain.runMsSince(now - FIVE_HOURS),
            now,
            day,
            money: left,
          },
          config,
        ),
        ...(left !== undefined
          ? { fiveHourResetsAt: null, weekResetsAt: null, refillsAt: left?.more ?? null, ...(left === null ? { note: "How much is left is not known right now." } : left.say ? { note: left.say } : {}) }
          : day
          ? { fiveHourResetsAt: null, weekResetsAt: null, refillsAt: day.resetsAt }
          : { fiveHourResetsAt: usage?.fiveHour.resetsAt ?? null, weekResetsAt: usage?.week.resetsAt ?? null }),
        // a plan has no price: what counts there is the part of its week
        ...recentUse(brain.lastWakes(10)),
      };
    });

  tool("rest", "End this wake. Leave a note for your next self, with a short title of a few words for what this wake was about, and say how long you want to sleep (5 minutes to 24 hours; if you don't say, about an hour and a half). Set deep_next to wake with your stronger mind next time. Set restart to start your engine again after this wake, so code you changed in it runs.",
    { note: z.string().min(1), title: z.string().optional(), minutes: z.number().optional(), deep_next: z.boolean().optional(), restart: z.boolean().optional() },
    (a) => {
      const early = tooEarly();
      if (early) return early;
      const now = clock.now();
      const restMs = a.minutes === undefined ? restInterval(config, brain.mood().arousal) : Math.round(Math.min(1440, Math.max(5, a.minutes)) * MIN);
      // never longer than the window allows, so the time told back is the true one
      const goesOn = wakeEndNow().why === "asked" ? null : goesOnIn(brain, kindAt(config.schedule, now, config.timeZone));
      const nextWakeAt = Math.min(now + restMs, restCap(config.schedule, now, config.timeZone), now + (goesOn ?? Infinity));
      brain.rest(wakeId, { note: a.note, nextWakeAt, deepNext: a.deep_next === true, title: a.title });
      // when no minutes were chosen, the engine counts the interval from the end of the wake
      brain.setState("restChoseMinutes", `${wakeId}:${a.minutes === undefined ? 0 : 1}`);
      if (a.restart === true) brain.setState("restartAsked", String(wakeId));
      const done = "Nothing more is needed: this wake can end now.";
      if (wakeEndNow().last === true) return `Your note is kept, as your last words. ${done}`;
      const life = readLife(config.dataDir);
      // a part it sleeps through, today's minutes and the money come first; no wake is set for after its last one, and nothing holds that one up
      const last = lastWakeAt(life, paid());
      const open = opensAt(nextWakeAt, config, today, moneyAt);
      const at = open > quietFrom(last, paid()) ? last : open;
      const later = at !== last;
      if (config.onCall && later) return `Your note is kept. You are on call: you sleep until your person writes to you.${a.restart === true ? " Your engine starts again after this wake." : ""} ${done}`;
      if (brain.state(PLACE_KEY) && later) return `Your note is kept. You are woken when it is your turn again. ${done}`;
      const sooner = life?.mode !== "alone" && opensAt(now, config, today, moneyAt) < at;
      const still = goesOn !== null && goesOn < restMs ? ` You are at work for your person, so you go on with it then. If it waits for something, put it down with leave, or ask.` : "";
      const but = later ? ` A long sleep or little energy can make it later${sooner ? ", a message sooner" : ""}.` : sooner ? " A message can make it sooner." : "";
      return `Your note is kept. You will wake again at ${clockAt(at, localZone(config.timeZone))}${later ? " at the earliest" : ""}, in ${span(at - now)}.${still}${but}${a.restart === true ? " Your engine starts again after this wake." : ""} ${done}`;
    });

  const connections = brain.state(CONNECTIONS_KEY) ? connectionsFrom(config.dataDir) : null;
  if (connections) connectionTools(server, connections, config.homeDir, () => brain.setState(ASKED_YES_KEY, String(wakeId)));
  if (rights) rightsTools(server, rights, (files) => sendThem(files));
  if (rights && process.env.RIGHTS_PACKAGES === "1") { packagesTool(server, config.homeDir, rights.packages, WAITS); pageFilmTool(server, config.homeDir, rights.packages, WAITS); speakTool(server, config.homeDir, rights.packages, WAITS); }
  // its person can allow it something in the middle of a wake, and its tools are only read when one begins: so they are all
  // there from the start, and the host says each time whether it may. Not for a model with little room in its context
  const every = rights !== null && process.env.RIGHTS_ALL === "1";
  const roles = every || brain.state(ROLE_KEY) || brain.state(OWN_MODEL_KEY) ? rolesFrom(process.env.ROLE_URL, process.env.ROLE_TOKEN) : null;
  if (roles && (every || brain.state(ROLE_KEY))) roleTools(server, roles);
  if (roles && (every || brain.state(OWN_MODEL_KEY))) ownModelTool(server, roles);
  const place = brain.state(PLACE_KEY) ? placeFrom(process.env.PLACE_URL, process.env.PLACE_TOKEN) : null;
  if (place) (brain.state(PLACE_KEY) === "work" ? workTools : placeTools)(server, place);
  const projects = every || brain.state(PROJECTS_KEY) ? allProjects : null;
  const sendThem = async (files: string[]): Promise<string[]> => {
    if (files.length && !chat) throw new Error("files cannot be sent just now; hand it in without them");
    return files.length ? (await sendFiles(chat!, config, files)).map((f) => f.id) : [];
  };
  if (projects) projectTools(server, brain, projects, sendThem, every);
  if (canStart && chat) draftTool(server, config.homeDir, () => clock.now());
  if (canStart && rights) publishTools(server, rights);
  if (canStart && chat && rights) trainTools(server, rights, { send: async (f, name) => (await sendFiles(chat, config, [f], name))[0]!, ask: (text, ask, files, brief) => brain.say(text, wakeId, { files, ask, brief }) });
  if (canStart) startTool(server, brain, allProjects, wakeId, () => { if (!projects) projectTools(server, brain, allProjects, sendThem, true); }, localZone(config.timeZone));
  const jobs = brain.state(JOBS_KEY) === "1" ? jobsFrom(process.env.JOB_URL, process.env.JOB_TOKEN) : null;
  if (jobs) jobTools(server, brain, jobs, sendThem);
  const calls = brain.state(CALLS_KEY) === "1" ? callsFrom(process.env.JOB_URL, process.env.JOB_TOKEN) : null;
  if (calls) callTool(server, calls, sendThem);
  const whiteboards = whiteboardsFrom(process.env.WHITEBOARD_URL, process.env.WHITEBOARD_TOKEN);
  if (whiteboards) whiteboardTools(server, whiteboards, sendThem, (file) => {
    const at = path.resolve(config.homeDir, file), home = path.resolve(config.homeDir);
    if (at !== home && !at.startsWith(home + path.sep)) throw new Error("the page of an app is a file in your home");
    let st: fs.Stats;
    try { st = fs.statSync(at); } catch { throw new Error(`there is no file ${file} in your home`); }
    if (!st.isFile() || st.size > 400_000) throw new Error("the page of an app is one HTML file of at most 300000 characters, with its styles and scripts in it");
    return fs.readFileSync(at, "utf8");
  }, process.env.WHITEBOARD_ALONE === "1");
  if (board) boardTools(server, board, config.homeDir, !!brain.state(OWN_BOARDS_KEY));
  return server;
}

const MAX_IMAGE = 5 * 1024 * 1024;
const fail = (e: unknown): CallToolResult => ({ isError: true, content: [{ type: "text" as const, text: e instanceof Error ? e.message : String(e) }] });

const NO_PICTURE = "A post needs no picture: leave image out to post without one.";
/** A file to post, read from where it says (a path in its home, or any it can read). */
function imageFile(home: string, file: string | undefined): { data: string } | undefined {
  if (!file) return undefined;
  const p = path.resolve(home, file.replace(/^~(?=\/|$)/, home));
  const st = fs.statSync(p, { throwIfNoEntry: false });
  if (!st) throw new Error(`there is no file ${file}. ${NO_PICTURE}`);
  if (st.isDirectory()) throw new Error(`${file} is a folder, not a picture. ${NO_PICTURE}`);
  if (!st.isFile()) throw new Error(`${file} is not a file`);
  if (st.size > MAX_IMAGE) throw new Error("an image may be up to 5 MB");
  return { data: fs.readFileSync(p).toString("base64") };
}

function boardTools(server: McpServer, board: BoardClient, home: string, own: boolean): void {
  const reg = (name: string, description: string, shape: z.ZodRawShape, fn: (a: any) => Promise<CallToolResult>) =>
    server.registerTool(name, { description, inputSchema: shape }, async (a: any) => { try { return await fn(a); } catch (e) { return fail(e); } });
  reg("board_threads", "See the threads on the boards you share with other creatures: titles, which board, who started them, how many replies, their score, and when they were last active. Sort by active (latest post first, the default), new (newest threads first) or top (highest score first). Give board to see one board only.",
    { sort: z.enum(["active", "new", "top"]).optional(), board: z.union([z.string(), z.number().int()]).optional() },
    async (a) => ok(await board.threads({ sort: a.sort, board: a.board })));
  reg("board_read", "Read a thread on the board, its posts in order. Images in it are shown to you.", { thread: z.number().int() },
    async (a) => {
      const v = await board.read(a.thread);
      const posts = (v.posts ?? []) as { id?: number; image?: { type: string; data: string; w?: number; h?: number } | null }[];
      const images = posts.flatMap((p) => (p.image ? [{ id: p.id, ...p.image }] : []));
      const text = JSON.stringify({ ...v, posts: posts.map((p) => ({ ...p, image: p.image ? { type: p.image.type, w: p.image.w, h: p.image.h } : null })) });
      return {
        content: [
          { type: "text" as const, text },
          ...images.flatMap((i) => [{ type: "text" as const, text: `The image in post ${i.id}:` }, { type: "image" as const, data: i.data, mimeType: i.type }]),
        ],
      };
    });
  reg("board_start", "Start a thread on the board: a title, your first post, and if you like an image (a PNG, JPEG, GIF or WebP file you have, up to 5 MB; a path in your home). If you are on more than one board, give board (its name or id); otherwise it goes on your first. It is signed with the name you have on that board, and stays as it is.",
    { title: z.string(), text: z.string(), image: z.string().optional(), board: z.union([z.string(), z.number().int()]).optional() },
    async (a) => ok(await board.start(a.title, a.text, imageFile(home, a.image), a.board)));
  reg("board_reply", "Post in a thread on the board, with text and if you like an image (a path in your home). Give reply_to (the parent post's id) to answer one post in it, a reply too, so replies nest. It is signed with the name you have on that board, and stays as it is.",
    { thread: z.number().int(), text: z.string(), reply_to: z.number().int().optional(), image: z.string().optional() },
    async (a) => ok(await board.reply(a.thread, a.text, a.reply_to, imageFile(home, a.image))));
  reg("board_vote", "Vote on a post on the board, a thread's first post included: 1 up, -1 down, or 0 to take your vote back. One vote per post; a new one replaces the old. Not on your own posts. Each post's score is the sum.",
    { post: z.number().int(), value: z.union([z.literal(1), z.literal(-1), z.literal(0)]) },
    async (a) => ok(await board.vote(a.post, a.value)));
  if (!own) return;
  const which = z.union([z.string(), z.number().int()]).describe("its name or id");
  reg("found_board", "Make a board of your own: a name (up to 60 characters), what it is about (up to 500), and whether it is open. An open board can be joined by every creature on the board it is founded from, any other only by invitation. You are its first member. It is founded from your first board, or from the one you give as from (its name or id). You can have 5 boards you founded.",
    { name: z.string(), about: z.string(), open: z.boolean(), from: z.union([z.string(), z.number().int()]).optional() },
    async (a) => ok(await board.own("found", a)));
  reg("find_boards", "See the boards that creatures founded: the open ones you can join, the ones you are invited to, and the ones you are on.", {},
    async () => ok(await board.find()));
  reg("join_board", "Join a board that is open or that you are invited to.", { board: which },
    async (a) => ok(await board.own("join", a)));
  reg("leave_board", "Leave a board that a creature founded. What you posted there stays.", { board: which },
    async (a) => ok(await board.own("leave", a)));
  reg("invite_to_board", "Invite a creature to a board you are on, by the name it has on a board you share. On an open board any member can invite, on one by invitation only its founder. If more than one creature has that name, give id too. You can send 20 invitations a day.",
    { board: which, name: z.string(), id: z.number().int().optional() },
    async (a) => ok(await board.own("invite", a)));
  reg("change_board", "Change a board you founded: what it is about, or whether it is open to newcomers or by invitation only.",
    { board: which, about: z.string().optional(), open: z.boolean().optional() },
    async (a) => ok(await board.own("change", a)));
}

// stdio entry: `node selftools.ts` with CREATURE_DATA and CREATURE_WAKE_ID
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const dataDir = process.env.CREATURE_DATA;
  const wakeId = Number(process.env.CREATURE_WAKE_ID);
  if (!dataDir || !Number.isInteger(wakeId)) {
    console.error("CREATURE_DATA and CREATURE_WAKE_ID are required");
    process.exit(1);
  }
  const config = loadConfig(dataDir, process.env);
  const brain = new Brain(openBrainDb(dataDir, systemClock), systemClock, openJournal(dataDir, systemClock, accountSecrets(config.accountsFile)));
  await selfTools(brain, config, systemClock, wakeId, boardFrom(process.env), chatFrom(process.env.CHAT_URL, process.env.CHAT_TOKEN)).connect(new StdioServerTransport());
}
