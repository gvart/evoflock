import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { cutShort } from "./cut-short.ts";
import { MINIMAL_NOTE, STUCK_NOTE, ownNote } from "./brain.ts";
import type { Brain, Pays, Wake } from "./brain.ts";
import type { Clock } from "./clock.ts";
import type { Config } from "./config.ts";
import type { Journal } from "./journal.ts";
import { scrub } from "./journal.ts";
import type { ModelAdapter, ModelEvent, WakeRequest } from "./adapter/types.ts";
import type { Body } from "./hardware.ts";
import { describeBody } from "./hardware.ts";
import type { FaceState } from "./face/server.ts";
import { FIVE_HOURS, energyLevel, fiveDelta, mayWake, parseUsage, restInterval, weekDelta } from "./energy.ts";
import { activeWindow, kindAt, restCap, restMinutes } from "./schedule.ts";
import { ASKED_YES_KEY, goesOnIn, hiddenWork, IDLE_KEY, ON_CALL, ON_CALL_JOB, ON_CALL_PROJECT, kindLine, takeTask, taskLine, workNow } from "./day.ts";
import type { EnergyState, Usage } from "./energy.ts";
import { birthText } from "./birth.ts";
import { WAKE_INBOX_FILE, deliver } from "./nudge.ts";
import { takeRestNow, type RestNow } from "./rest-now.ts";
import { ENDED_FILE, LAST_WAKE_MS, lastWakeAt, lastWakeLine, lifeLines, quietFrom, readLife } from "./lifespan.ts";
import { boundsLine, withBounds } from "./bounds.ts";
import type { Bounds } from "./bounds.ts";
import { WHITEBOARD, WHITEBOARD_ALONE, WHITEBOARD_NOW } from "./whiteboards.ts";
import { CANVAS, SMALL_WINDOW, buildPrompt, localZone, systemText, timeLine, withWork } from "./context.ts";
import { lockHome, lockLine, mindDue, mindIsBack, withLock } from "./lock.ts";
import { NATURE, bornWith, readNature } from "./genes.ts";
import type { LifeFacts } from "./context.ts";
import { MAX_NEWS, MAX_NEWS_SMALL, NEWS, newsTold, whatsNew, type Has } from "./whats-new.ts";
import { checkMind, dayEnd, dayLimit, keptMind, mindId, mindLine } from "./mind.ts";
import type { Mind } from "./mind.ts";
import { Asking, OFTEN_MS, SELDOM_MS } from "./purse.ts";
import type { Left, Purse } from "./purse.ts";
import { accountNames } from "./accounts.ts";
import { ANSWERS_KEY, briefLine, HOLDS_KEY, retryAfter, STUMBLES_KEY, type Hold } from "./answer.ts";
import { triesNow } from "./chat-tools.ts";
import { calledInRoom, calledToBoard, calledToJob, calledToWork, markHeard, newsNow, pending, readParcel, Rooms, roomsNow, tellAgain, upTo } from "./chat.ts";
import type { ChatClient, Extra } from "./chat.ts";
import { askedLines, connectionLines, CONNECTIONS_KEY, connectionsFrom } from "./connections.ts";
import { OWN_MODEL_KEY, ROLE_KEY, roleLines, type RoleClient } from "./roles.ts";
import { AT_JOB_KEY, jobLines, JOBS_KEY, keepJobs, type JobClient } from "./jobs.ts";
import { callLines, keepCalls, type CallClient } from "./calls.ts";
import { broughtLine } from "./draft-files.ts";
import { hasDrafts, WHO_IS_AN_AGENT } from "./drafts.ts";
import { TRAIN_IN_LAB } from "./train-tools.ts";
import { AT_WORK_KEY, BIG, BIG_WORK, keepProjects, MOVED_KEY, projectLines, PROJECTS_KEY, type ProjectClient } from "./projects.ts";
import { PLACE_KEY, type Place, type PlaceClient } from "./place.ts";
import { boardBirth, boardChange, hasBoard, OWN_BOARDS_KEY, type BoardClient, type BoardNews } from "./board.ts";
import { decay } from "./forget.ts";
import { SLEEP_SYSTEM, applySleep, dreamFragments, gatherMaterial, keptAsItIs, parseSleep, sleepDue, sleepPrompt } from "./sleep.ts";
import type { Material } from "./sleep.ts";

const MIN = 60_000;
const WEEK = 7 * 24 * 60 * MIN;
const LIMIT_BACKOFF = [15, 30, 60, 120, 240].map((m) => m * MIN);
const HEARTBEAT_MS = MIN;
const ABANDON_MS = MIN; // a wake still running this long after abort is given up on
const INBOX_SETTLE_MS = 2000;
const WAKE_TEXT_FILE = "wake-text.md";
const MAX_HEARD = 20; // words from rooms put into a running wake at once
const COST_SAMPLE = 10; // wakes averaged to price one that ended without a cost
const MIN_GUESS_USD = 0.05;
const SLEPT = "I slept.";
const MAX_SLEEP_OUTPUT = 20_000;
const RESTART_FRESH_MS = 5 * MIN;
const ENDING_GRACE_MS = 3 * MIN; // time given to rest once energy runs out mid-wake
const AFTER_REST_MS = MIN; // how long a wake on another model than Claude may go on once its rest is accepted,
const AFTER_REST_CALLS = 3; // and with how many tool calls;
const CALL_ENDS_MS = 30_000; // one that runs then gets this much more
const MAX_FAILS = 10; // the same tool call failing this often in a row ends a wake on another model than Claude,
const FAILS_MS = MIN; // when it took no longer than this: "sleep 10; curl", again and again, is waiting for something
const AGAIN_MS = MIN; // a last wake that failed before the end of its life is given again after this
const BRIEF_MS = 10 * MIN; // a wake that only answers its person, where no other wake may begin
const HARDLY_MS = 5 * MIN; // no clock wakes it for what is left of a part of its day when that is less
const CONTINUE_MS = MIN; // a wake that ended by itself, did something and did not rest, goes on this soon
export const WAKE_END_FILE = "wake-end.json"; // in the data folder: when the running wake ends
export { WAKE_INBOX_FILE };

type Message = Extra & { text: string };
type End = Extract<ModelEvent, { type: "end" }>;
type AbortWhy = "limit" | "asked" | "pause" | "stop" | "rested" | "stuck";
type Dreaming = { material: Material; energy: number; text: string[] };
type SleepStatus = "applied" | "invalid" | "failed" | "skipped";
type Running = {
  sleep: Dreaming | null; id: number; startedAt: number; ctrl: AbortController; why: AbortWhy | null; abortedAt: number; abandoned: boolean; events: number; spoke: boolean; done: Promise<void>; restart?: boolean;
  endsAt: number; // a wake is stopped here; pulled in when energy runs out
  forced: boolean; // a wake-now that energy would have refused: energy does not stop it, and the fallback limit does
  readings: Usage[];
  ending: string | null; // why it was told to end early
  handed?: boolean; // what was put out was taken, and its next words show that it has it
  offered?: Set<number>; // messages put out for the running wake to read with its next tool call
  last?: boolean; // the last wake of its life
  given?: number[]; // messages in its prompt: read only once the wake has really happened. Below 0: heard in a room (see read)
  notice?: { file: string; text: string }; // the same for a notice
  canvas?: string; // its prompt told it of its canvas
  news?: string[]; // what counts as told of what is new, once this wake has really happened
  restedAt?: number; // when its rest was accepted, for one on another model than Claude
  callsAfter?: number; // tool calls that ended since then
  open: { id: string; call: string }[]; // tool calls that run, each with its name and input, of its newest answer: an earlier one whose result never came is over
  answered?: boolean; // one of them has its result: what the model says next is another answer
  failing?: { call: string; at: number[] }; // the call that failed last, and when it did in a row
  said?: string; // what it said last
  over?: boolean; // the model has ended: only what it cost is still asked
  left?: Left | null; // with a limit in money: what was left when it ended, and what it spent
};

export type LifeDeps = {
  brain: Brain;
  adapter: ModelAdapter;
  config: () => Config;
  clock: Clock;
  journal: Journal;
  body: Body;
  onState(s: FaceState): void;
  onWakeEnd?(w: Wake): void;
  onRestart?(): void;
  faceOwn?(): boolean; // its own face is what the face server serves right now
  engine?: { version: string | null; startedAt: number };
  secrets?: () => string[];
  /** the board other creatures share, when there is one */
  board?: BoardClient | null;
  /** the chat with rooms, when this host has one */
  chat?: ChatClient | null;
  /** its role, when this host can give one */
  roles?: RoleClient | null;
  /** what its person gives it to do alone, when this host can have such jobs */
  jobs?: JobClient | null;
  /** agents here that come for a task, whom it can call */
  calls?: CallClient | null;
  /** what it works on with others, when this host can have such projects */
  projects?: ProjectClient | null;
  /** the place it lives in with a few others for some days */
  place?: PlaceClient | null;
  /** what is left of the money for its model; null without such a model */
  purse?: Purse | null;
  /** how it is signed in to Claude: with a plan, or with a key that pays by use */
  claudePays?: "plan" | "money";
  /** the folder of its canvas; without it none is told of */
  bounds?: Bounds; // what its person left it; all without
  canvasDir?: string;
  /** there are whiteboards on this host: a new one is told of its own, and of no canvas */
  whiteboards?: boolean;
  /** asked before each wake which ones it is on */
  boards?: { mine(): Promise<string | undefined> } | null;
};

export type EngineStart = { version: string | null; startedAt: number; cause: "asked" | "other" };

const personFirst = (a: { person?: boolean }, b: { person?: boolean }) => Number(b.person ?? false) - Number(a.person ?? false);

const num = (raw: string | null) => {
  const n = Number(raw);
  return raw !== null && Number.isFinite(n) ? n : 0;
};

function readUsage(raw: string | null): Usage {
  if (!raw) return null;
  try {
    const u = JSON.parse(raw);
    return u && u.fiveHour && u.week ? (u as Usage) : null;
  } catch {
    return null;
  }
}

// whether the life it was given is one on its own (life.json mode "alone"); no record means it is written to
function livesAlone(dataDir: string): boolean {
  try {
    return JSON.parse(fs.readFileSync(path.join(dataDir, "life.json"), "utf8")).mode === "alone";
  } catch {
    return false;
  }
}

// the same energy, with no part of the day closed
const open = (es: EnergyState): EnergyState => ({ ...es, window: { ...es.window, maxWakeMs: null } });

function readAt(file: string): number | null {
  try {
    const at: unknown = JSON.parse(fs.readFileSync(file, "utf8"))?.at;
    return typeof at === "number" && Number.isFinite(at) ? at : null;
  } catch {
    return null;
  }
}

// what a wake's text tells of its rooms, or counts there; what found no room in it stays unread
const toldNow = (brain: Brain): number[] => {
  const { shown, left } = newsNow(brain);
  return [...shown, ...left].map((h) => -h.id);
};

// a path in the home folder, written with ~ as the prompt says it
function tilde(file: string): string {
  const home = os.homedir();
  return file === home || file.startsWith(home + path.sep) ? "~" + file.slice(home.length) : file;
}

function readText(file: string): string | null {
  const v: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
  const t = v && typeof v === "object" ? (v as Record<string, unknown>).text : undefined;
  return typeof t === "string" && t.trim() ? t : null;
}

export class Life {
  private d: LifeDeps;
  private running: Running | null = null;
  private paused = false;
  private stopping = false;
  private cantThink: boolean;
  private limitUntil = 0;
  private limitStep = 0;
  private limitSure = false; // the usage is known to be used up until limitUntil; else that is a guess
  private outMs: number | null = null;
  private boardNews: BoardNews | null | undefined = undefined;
  private connections: string | undefined = undefined;
  private kinds: string[] = []; // of what it was given to use outside
  private role: string | undefined = undefined;
  private jobs: string | undefined = undefined;
  private projects: string | undefined = undefined;
  private place: Place | null = null;
  private boards: string | undefined = undefined;
  private lastDecision = "";
  private lastBeat = 0;
  private started: EngineStart;
  private mind: Mind | null; // chosen by tick when nothing runs, so it holds until a wake or sleep has ended
  private mindProblem: string | null = null;
  private rooms: Rooms | null;
  private asking: Asking; // used only with a limit in money

  constructor(d: LifeDeps) {
    this.d = d;
    this.cantThink = d.brain.state("cantThink") === "1";
    this.limitUntil = num(d.brain.state("limitUntil"));
    this.limitStep = num(d.brain.state("limitStep"));
    this.limitSure = d.brain.state("limitSure") === "1";
    d.brain.setState(ANSWERS_KEY, "1");
    this.mind = keptMind(d.brain.state("mind"));
    this.rooms = d.chat ? new Rooms(d.brain, d.chat, d.clock, d.journal) : null;
    this.asking = new Asking(d.purse ?? null, d.clock, (left) => {
      const kept = JSON.stringify({ ...left, spent: 0 }); // its own tools read it, in another process
      if (kept !== d.brain.state("money")) d.brain.setState("money", kept);
    });
    this.started = { version: d.engine?.version ?? null, startedAt: d.engine?.startedAt ?? d.clock.now(), cause: "other" };
  }

  engineStart(): EngineStart {
    return this.started;
  }

  recover(): void {
    const { brain, clock, journal } = this.d;
    const now = clock.now();
    // a start the last wake asked for; the request is used up here so it can never fire twice
    // only a restart this engine itself made, moments ago, counts as asked
    const mark = brain.state("restarting");
    // a rollback since the mark means this start ran other code than the one asked for
    const rolledBack = readAt(path.join(this.d.config().dataDir, "control", "rollback.json"));
    if (mark && Math.abs(now - Number(mark)) <= RESTART_FRESH_MS && !(rolledBack !== null && rolledBack > Number(mark))) this.started.cause = "asked";
    if (mark) brain.setState("restarting", "");
    if (brain.state("restartAsked")) brain.setState("restartAsked", "");
    journal.write("engine-start", null, { version: this.started.version, cause: this.started.cause });
    const w = brain.openWake();
    brain.markAllRunningSleepsFailed(now, "interrupted");
    if (w) {
      this.outMs = now - Math.max(w.startedAt, num(brain.state("aliveAt")));
      if (!w.note) brain.rest(w.id, { note: MINIMAL_NOTE, nextWakeAt: now, deepNext: false });
      // with a limit of its own the hours it was out are not hours awake
      const at = this.ownLimit() ? now - Math.max(0, this.outMs) : undefined;
      if (this.counted()) this.costUnknown(w.id);
      brain.endWake(w.id, { status: "interrupted", costUsd: this.guessCost(), weekDelta: 0, at });
      brain.setState("ownCostUsd", String(brain.costSince(now - WEEK)));
      if (!w.note) this.again(w);
      journal.write("recovered", w.id, { outMs: this.outMs });
    }
    this.recoverInbox(path.join(this.d.config().dataDir, "control", "inbox"));
    this.face(this.cantThink ? "cant-think" : "asleep", "");
  }

  async tick(): Promise<void> {
    if (this.stopping) return;
    const { brain, clock, journal } = this.d;
    let c = this.d.config();
    const now = clock.now();
    if (now - this.lastBeat >= HEARTBEAT_MS) {
      brain.setState("aliveAt", String(now));
      this.lastBeat = now;
    }
    const ctl = path.join(c.dataDir, "control");
    this.importInbox(path.join(ctl, "inbox"));
    if (this.rooms && !livesAlone(c.dataDir)) this.rooms.tick(path.join(ctl, "inbox"));

    const pause = fs.existsSync(path.join(ctl, "pause"));
    if (pause !== this.paused) {
      this.paused = pause;
      journal.write(pause ? "paused" : "resumed", this.running?.id ?? null, {});
    }
    const asked = this.askedToRest(ctl, now);
    if (this.running) {
      const r = this.running;
      if (r.over) return;
      if (r.why && now - r.abortedAt > ABANDON_MS) {
        // the adapter ignored the abort: close the wake and leave the generator behind
        r.abandoned = true;
        journal.write("wake-abandoned", r.id, { why: r.why });
        const close = () => {
          this.running = null;
          this.safeFinish(r, { type: "end", reason: "aborted", costUsd: 0 }, []);
        };
        if (!this.counted()) return close();
        // what it cost is asked first, and a stop waits for that
        r.over = true;
        r.done = this.asking.ask(r.startedAt).then((left) => {
          r.left = left;
          close();
        });
        return r.done;
      }
      // with the clock set back the wake would begin in the time to come, and nothing be known since then.
      // At its end it is asked with it all the same: what was spent before the clock was set back is told, without it nothing
      const since = now < r.startedAt ? undefined : r.startedAt;
      if (this.counted()) this.asking.poll(OFTEN_MS, since);
      if (pause) this.abort("pause");
      else if (r.sleep) {
        if (now - r.startedAt > c.wakeLimitMs || (this.counted() && now >= r.endsAt)) this.abort("limit");
      } else if (r.restedAt !== undefined && now - r.restedAt > AFTER_REST_MS + (r.open.length > 0 ? CALL_ENDS_MS : 0)) this.abort("rested");
      else {
        // after its rest it would have no time to answer: a message then waits, and wakes it
        if (r.restedAt === undefined) this.handOver(r, c);
        if (!r.forced) {
          // a shorter run time or end saved while it runs applies at once, with time to rest
          const cut = Math.max(this.currentEnd(r, now, c), Math.min(r.endsAt, now + ENDING_GRACE_MS));
          if (cut < r.endsAt) {
            r.endsAt = cut;
            this.writeEnd(r, c);
            journal.write("wake-end-moved", r.id, { endsAt: r.endsAt });
          }
        }
        // on a time limit the end was set when it started; money ends every wake, or it would end in the middle of a call
        if (!r.ending) {
          const why = this.counted() ? (this.asking.ending(since) ? "quota" : null) : r.forced || this.ownLimit() ? null : this.outOfEnergy(r, now, c);
          if (why) {
            r.ending = why;
            r.endsAt = Math.min(r.endsAt, now + ENDING_GRACE_MS);
            this.writeEnd(r, c);
            journal.write("wake-ending", r.id, { why, endsAt: r.endsAt });
          }
        }
        // stopped from outside, at once. Its last wake is its own
        if (asked?.now && !r.last) return this.abort("asked");
        // told to rest from outside: it has time to finish
        if (asked && !r.ending && !r.last) {
          r.ending = "asked";
          r.endsAt = Math.min(r.endsAt, now + ENDING_GRACE_MS);
          this.writeEnd(r, c);
          journal.write("wake-ending", r.id, { why: "asked", endsAt: r.endsAt });
        }
        if (now >= r.endsAt) this.abort("limit");
      }
      return;
    }
    if (pause) return this.decide("paused");
    this.chooseMind(c.dataDir);
    if (this.mind) c = { ...c, models: { routine: this.mind.model, deep: this.mind.deep ?? this.mind.model } };
    // a life that has ended stays ended; one whose end has come gets its last wake, whatever its energy
    if (brain.state("lifeEnded") === "1") return this.decide("ended");
    // Claude too is a mind it had, for one that has lived with no other kept
    if (this.mindProblem && !this.mind && (brain.state("mind") || !brain.lastWakes(1)[0])) return this.decide("no-mind", this.mindProblem, null, "model");
    const money = this.counted();
    if (money) this.asking.poll(SELDOM_MS);
    const life = readLife(c.dataDir);
    const lastAt = lastWakeAt(life, money);
    if (now >= lastAt) {
      if (money) {
        const before = brain.lastWakes(1)[0];
        if (now < life!.diesAt! && before && before.startedAt >= lastAt && now - (before.endedAt ?? now) < AGAIN_MS) return this.decide("waiting", "last wake", before.endedAt! + AGAIN_MS);
        await this.asking.ready(); // only to tell it: this one starts whatever is left
        if (this.stopping) return;
      }
      const es = this.energyState(now, c);
      return this.start("your life has come to its end", brain.lastWakes(1)[0] ?? null, es.money === null ? null : energyLevel(es, c), c, ctl, true);
    }
    if (now >= quietFrom(lastAt, money)) return this.decide("waiting", "last wake", lastAt);

    const wakeNowFile = path.join(ctl, "wake-now");
    const wakeNow = fs.existsSync(wakeNowFile);
    if (this.cantThink && !wakeNow) {
      this.face("cant-think", "");
      return this.decide("cant-think", "", null, "signin");
    }
    const last = brain.lastWakes(1)[0];
    // what its person wrote comes before everything else, at any hour. After a wake that came to nothing it is tried
    // again soon, and then less and less often
    const written = last !== undefined && !livesAlone(c.dataDir) && (brain.unread().length > 0 || calledInRoom(brain.db));
    const tryAt = last ? retryAfter(last.endedAt ?? last.startedAt, num(brain.state(STUMBLES_KEY))) : 0;
    const wrote = written && now >= tryAt;
    // only a limit that is known holds back its person's words; a guess is tried
    if (now < this.limitUntil && (this.limitSure || !wrote)) return this.decide("limit", "out of usage", this.limitUntil, this.limitSure ? "usage" : "busy", this.limitSure ? this.limitUntil : Math.min(tryAt, this.limitUntil));
    const win = activeWindow(c.schedule, now, c.timeZone);
    const kind = kindAt(c.schedule, now, c.timeZone);
    if (win.maxWakeMs === 0 && !wakeNow && !wrote) {
      if (kind === "sleep" && (await this.nightSleep(now, c))) return;
      return written ? this.decide("waiting", "window", win.endsAt, "busy", tryAt) : this.decide("waiting", "window", win.endsAt);
    }

    // ears of its own leave control/called.json when someone says its name: { text, heardFile? }
    const calledFile = path.join(ctl, "called.json");
    let called: string | null = null;
    try {
      const j = JSON.parse(fs.readFileSync(calledFile, "utf8"));
      called = `your ears heard: "${typeof j.text === "string" ? j.text.slice(0, 300) : ""}"`;
      if (typeof j.heardFile === "string" && fs.existsSync(j.heardFile)) called += `; what they heard lately is in ${j.heardFile.slice(0, 300)}`;
    } catch {}
    // nothing new begins on a mind that a job or a day has changed: it is put back from outside in a few seconds
    if (last && this.mindDue(last, c) && !mindIsBack(brain, last)) return this.decide("waiting", "its mind is put back");
    let reason: string | null = null;
    if (!last) reason = "birth";
    else if (wakeNow) reason = "wake-now";
    // unread messages wake it early, wherever they came from, unless it lives on its own
    else if (wrote) reason = "message";
    // so does a job from its person, whatever this part of its day is for
    else if (calledToJob(brain.db) && !livesAlone(c.dataDir) && (brain.state("silentWake") !== String(last.id) || now >= this.nextAt(last, c))) reason = "job";
    // and what its person wrote to it on a whiteboard
    else if (calledToBoard(brain.db) && !livesAlone(c.dataDir) && (brain.state("silentWake") !== String(last.id) || now >= this.nextAt(last, c))) reason = "what your person wrote to you on a whiteboard";
    // a step of a project that it can begin wakes it too, but not in its free time
    else if (kind !== "rest" && calledToWork(brain.db) && !livesAlone(c.dataDir) && (brain.state("silentWake") !== String(last.id) || now >= this.nextAt(last, c))) reason = "project";
    else if (called) reason = `someone in the room said your name (${called})`;
    else if (now >= this.nextAt(last, c) && (!c.onCall || this.cutShort(last) || this.atWork() || this.sleepDue(now, c))) {
      reason = last.status === "interrupted" ? "recovery" : "alarm";
    }
    if (!reason && written) return this.decide("waiting", "message: tried in vain", tryAt, "busy", tryAt);
    if (!reason) return c.onCall && !this.cutShort(last!) && !this.atWork() ? this.decide("asleep", "on call") : this.decide("asleep", "", last ? this.nextAt(last, c) : null);
    const left = money ? await this.asking.ready() : undefined;
    if (this.stopping) return;
    if (reason === "alarm" || reason === "recovery") {
      // a waiting notice is read in a wake first
      if ((c.onCall || !fs.existsSync(path.join(ctl, "notice.json"))) && this.sleepDue(now, c)) {
        // while the window refuses, a due sleep waits for it, unless it is already overdue
        // without money it waits in any case: there is nobody to dream with
        const may = mayWake(this.energyState(now, c, left), c);
        if (!may.ok && (may.why === "money" || ((may.why === "window" || may.why === "quota") && !this.sleepOverdue(now, c)))) return this.decide("waiting", `sleep: ${may.why}`, may.retryAt);
        return this.sleep(c);
      }
      if (last?.kind === "sleep" && last.status !== "interrupted") reason = "after sleep";
      if (kind && win.endsAt - now < HARDLY_MS) return this.decide("waiting", "the next part of its day", win.endsAt);
    }

    const es = this.energyState(now, c, left);
    const may = mayWake(es, c, { force: reason === "wake-now" });
    // its hours, its share and the reserves are for its own life: its person's words get a short wake all the same.
    // What is used up is used up, and so are minutes and money that were given for a day
    const brief = !may.ok && reason === "message" && !(es.day && may.why === "quota") && mayWake(es, c, { force: true }).ok;
    if (!may.ok && !brief) return this.decide("waiting", `${reason}: ${may.why}`, may.retryAt, may.why === "money" ? "money" : es.day ? "minutes" : may.why === "exhausted" ? "usage" : undefined);
    const overrode = brief || (reason === "wake-now" && !mayWake(es, c).ok);

    if (wakeNow) fs.rmSync(wakeNowFile, { force: true });
    if (called !== null) fs.rmSync(calledFile, { force: true });
    if (this.cantThink) {
      this.cantThink = false;
      brain.setState("cantThink", "0");
    }
    // what is new on the board, asked before the wake; it never waits long
    const older = brain.state("born") === "1";
    this.boardNews = this.d.board ? boardChange(brain, await this.d.board.news(brain.state(OWN_BOARDS_KEY)), older) : undefined;
    // not on a board as far as it knows, and the board out of reach: there is nothing to say
    if (this.boardNews === null && !hasBoard(brain, older)) this.boardNews = undefined;
    // what it was given to use outside, asked in the same way; when nobody answers it keeps the tools it had
    const connections = connectionsFrom(c.dataDir, brain.state("name") ?? "");
    const given = await connections?.list();
    if (given !== null) brain.setState(CONNECTIONS_KEY, given?.length ? "1" : "");
    this.kinds = (given ?? []).map((g) => g.kind);
    // answers since its last wake that really happened
    const told = brain.lastWakes(20, "wake").find((w) => w.status !== "limit" && w.status !== "error")?.startedAt ?? 0;
    this.connections = given === null && !brain.state(CONNECTIONS_KEY) ? undefined : [connectionLines(given), given?.length ? askedLines(await connections!.asked(), told) : undefined].filter(Boolean).join("\n") || undefined;
    const role = await this.d.roles?.mine();
    if (role !== undefined || !this.d.roles) {
      brain.setState(ROLE_KEY, role && !role.just ? "1" : "");
      brain.setState(OWN_MODEL_KEY, role?.may.own ? "1" : "");
    }
    this.role = roleLines(role, told);
    const jobs = await this.d.jobs?.mine();
    if (jobs !== undefined || !this.d.jobs) keepJobs(brain, jobs ?? null);
    const calls = await this.d.calls?.mine();
    if (calls !== undefined || !this.d.calls) keepCalls(brain, calls ?? null);
    this.jobs = [jobLines(jobs), callLines(calls)].filter(Boolean).join("\n") || undefined;
    const projects = await this.d.projects?.mine();
    if (projects !== undefined || !this.d.projects) keepProjects(brain, projects ?? null);
    this.projects = projectLines(projects);
    const place = await this.d.place?.mine();
    if (place !== undefined || !this.d.place) brain.setState(PLACE_KEY, place ? (place.kind ?? "1") : "");
    this.place = place ?? null;
    this.boards = this.place ? undefined : await this.d.boards?.mine();
    this.start(reason, last ?? null, energyLevel(es, c), c, ctl, overrode, brief);
  }

  // One that took up a step, or has a job, goes on with it until it is handed in, also on call.
  private atWork(): boolean {
    return this.d.brain.state(AT_WORK_KEY) === "1" || this.d.brain.state(AT_JOB_KEY) === "1";
  }

  private mindDue(last: Wake | null, c: Config): boolean {
    return mindDue(c.lock ?? null, c.onCall, last, last !== null && this.cutShort(last));
  }

  // On call no clock wakes it, but it goes on with a wake that was cut off before it was done: somebody waits for that.
  private cutShort(last: Wake): boolean {
    const w = last.kind === "wake" ? last : this.d.brain.lastWakes(1, "wake")[0];
    if (!w) return false;
    if (w.status === "unfinished") return this.d.brain.state("continueUntil")?.split(":")[0] === String(w.id);
    return w.status === "interrupted" || w.status === "limit" || w.status === "error";
  }

  // The hours it was given for sleep hold back every wake, and are the time for its long sleep. Whether one began, or
  // waits for something else.
  private async nightSleep(now: number, c: Config): Promise<boolean> {
    if (!this.sleepDue(now, c)) return false;
    const left = this.counted() ? await this.asking.ready() : undefined;
    if (this.stopping) return true;
    const may = mayWake(open(this.energyState(now, c, left)), c);
    if (may.ok) this.sleep(c, true);
    else this.decide("waiting", `sleep: ${may.why}`, may.retryAt);
    return true;
  }

  // when the last wake or sleep said to wake next. A rest set before the max rest came (or under a
  // longer one) is held to the current max rest, counted from when that wake ended; the long sleep,
  // a usage limit's wait and a failed wake's wait keep their own time.
  private nextAt(last: Wake, c: Config): number {
    const at = last.nextWakeAt ?? (last.endedAt ?? last.startedAt) + c.defaultIntervalMs;
    // the limit was another mind's (see chooseMind): only a time it chose itself, or a sleep's length, is left of the wait
    if (last.status === "limit" && this.limitUntil === 0 && last.endedAt !== null) {
      if (last.kind === "sleep") return Math.min(at, last.endedAt + c.sleepMs);
      if (last.note === MINIMAL_NOTE) return last.endedAt;
    }
    if (last.kind !== "wake" || last.status === "limit" || last.status === "error" || last.endedAt === null) return at;
    return Math.min(at, restCap(c.schedule, last.endedAt, c.timeZone));
  }

  // Reads what it thinks with. A limit, a failed sign-in or a wake that never happened belongs to
  // the mind that met it, kept in the state `mind`, and ends with a change to another. With a file that cannot
  // be read it keeps the mind it has, Claude too: only without a file does it come to be Claude.
  private chooseMind(dataDir: string): void {
    const { brain, journal } = this.d;
    const { mind, problem } = checkMind(dataDir);
    if (problem && problem !== this.mindProblem) journal.write("mind-invalid", null, { problem });
    this.mindProblem = problem;
    if (problem) return;
    const before = brain.state("mind") ?? "";
    this.mind = mind;
    const kept = mind ? JSON.stringify(mind) : "";
    if (kept === before) return;
    this.asking.forget();
    if (mindId(mind) !== mindId(keptMind(before))) {
      this.limitUntil = this.limitStep = 0;
      brain.setState("limitUntil", "0");
      brain.setState("limitStep", "0");
      brain.setState(STUMBLES_KEY, "0");
      if (brain.state("silentWake")) brain.setState("silentWake", ""); // a waiting message is for the new one, now
      if (this.cantThink) {
        this.cantThink = false;
        brain.setState("cantThink", "0");
        this.face("asleep", "");
      }
    }
    brain.setState("mind", kept);
  }

  // it has a limit of its own, in time or money: Claude's numbers say nothing about it
  private ownLimit(): boolean {
    return this.mind !== null && this.mind.limit.kind !== "usage";
  }

  private counted(): boolean {
    return this.mind?.limit.kind === "money";
  }

  private pays(): Pays | null {
    return this.mind?.via === "relay" ? (this.counted() ? "money" : "time") : (this.d.claudePays ?? null);
  }

  // resolves when no wake is running
  async settled(): Promise<void> {
    while (this.running) await this.running.done;
  }

  async stop(): Promise<void> {
    this.stopping = true;
    this.abort("stop");
    await this.settled();
  }

  private start(reason: string, last: Wake | null, energy: number | null, c: Config, ctl: string, overrode: boolean, brief = false): void {
    const { brain, clock, journal, body } = this.d;
    const now = clock.now();
    // deep_next is asked for by a wake; a sleep in between does not drop it
    const lastWake = last?.kind === "wake" ? last : (this.d.brain.lastWakes(1, "wake")[0] ?? null);
    const fresh = this.mindDue(last, c);
    const model = !fresh && lastWake?.deepNext && energy !== null && energy >= 50 ? c.models.deep : c.models.routine;
    const w = brain.startWake(reason, model, "wake", this.pays());
    if (this.mind?.via === "relay") brain.noteOther(w.id);
    // today's minutes end it too, unless it was woken by hand or is its last
    const day = (overrode && !brief) || reason === "wake-now" ? undefined : dayLimit(this.mind, brain, now, c.timeZone);
    const minutesEnd = day ? dayEnd(day, now) : Infinity;
    let endsAt = Math.min(this.wakeEnd(now, c, overrode, last), minutesEnd, brief ? now + BRIEF_MS : Infinity);
    // its turn in a place where others wait for theirs
    if (this.place?.until != null) endsAt = Math.min(endsAt, Math.max(this.place.until, now + ENDING_GRACE_MS));
    const zone = localZone(c.timeZone);
    const life = readLife(c.dataDir);
    // the wake that reaches its end is its last; one that starts after the end gets a short one. With a limit in
    // money the last one has a time of its own, which every other one ends before
    const lastAt = lastWakeAt(life, this.counted());
    const isLast = life?.diesAt != null && (this.counted() ? now >= lastAt : endsAt >= life.diesAt);
    if (!isLast) endsAt = Math.min(endsAt, lastAt);
    else endsAt = now >= life!.diesAt! ? now + LAST_WAKE_MS : life!.diesAt!;
    const lifeText = life ? `\n\n${lifeLines(life, now, zone)}${isLast ? ` ${lastWakeLine(life, zone)}` : ""}` : "";
    // what it thinks with, when that is new to it; what a creature had before its first mind.json is not known
    const told = brain.state("mindTold") || (brain.state("born") === "1" ? "" : null);
    const mindText = this.mind && this.mind.name !== told ? mindLine(this.mind, told) : undefined;
    // one that was told of a canvas before there were whiteboards hears once what takes its place
    const canvas = brain.state("canvasTold") !== "1" ? this.makeCanvas() : this.d.whiteboards && brain.state("whiteboardTold") !== "1" ? `${livesAlone(c.dataDir) ? WHITEBOARD_ALONE : WHITEBOARD} ${WHITEBOARD_NOW}` : undefined;
    takeTask(brain, life?.task, w.id);
    const work = workNow(brain);
    const kind = kindAt(c.schedule, now, c.timeZone);
    const inProject = !!brain.state(PROJECTS_KEY);
    const hasJob = brain.state(JOBS_KEY) === "1";
    const dayText = this.place ? this.place.text : brief ? briefLine(activeWindow(c.schedule, now, c.timeZone).maxWakeMs === 0) : c.onCall ? `${ON_CALL}${inProject ? ON_CALL_PROJECT : ""}${hasJob ? ON_CALL_JOB : ""}` : kind ? (kindLine(kind, activeWindow(c.schedule, now, c.timeZone).endsAt, zone, work, inProject, hasJob) ?? undefined) : undefined;
    const bounds = this.d.bounds ?? { internet: true, commands: true };
    const nature = withBounds(systemText(readNature(brain.state(NATURE))), bounds);
    const system = withLock(work.length > 0 || inProject || hasJob || c.onCall || kind === "work" || this.place?.kind === "work" ? withWork(nature) : nature, c.lock ?? null);
    const lock = c.lock ? lockLine(c.lock, c.onCall, lockHome(c.dataDir)) : undefined;
    const without = [boundsLine(bounds), broughtLine(c.homeDir)].filter(Boolean).join(" ");
    fs.rmSync(path.join(c.dataDir, WAKE_TEXT_FILE), { force: true }); // of a wake whose end nobody saw
    let prompt: string;
    let unreadIds: number[] = [];
    let given: Running["notice"];
    let news: string[] | undefined;
    if (!last || brain.state("born") !== "1") {
      // the birth text stays until a wake has really happened
      news = NEWS.map((n) => n.id); // all of it is there from its first day
      const unread = brain.unread();
      unreadIds = unread.map((m) => m.id);
      const said = unread.map((m) => `\n\nA message from the person who made you: ${m.line}`).join("");
      const note = life?.inheritedNote ? `\n\nThe one who lived here before you left this note: ${life.inheritedNote}` : "";
      const name = brain.state("name") || null;
      const genes = bornWith(brain);
      prompt = `${birthText(life?.mode === "alone", body.screens.length > 0, name, work.length > 0, bounds.commands)}${genes ? `\n\n${genes}` : ""}${this.d.board && this.boardNews?.boards?.length ? `\n\n${boardBirth(this.boardNews)}` : ""}\n\n${mindText ? `${mindText}\n\n` : ""}${describeBody(body)}\n\n${canvas ? `${canvas}\n\n` : ""}${timeLine(now, endsAt, zone, energy)}${work.length ? `\n\n${taskLine(work)}` : ""}${dayText ? `\n\n${dayText}` : ""}${lock ? `\n\n${lock}` : ""}${without ? `\n\n${without}` : ""}${lifeText}\n\n${name && c.lock ? "" : name ? "If you want another name, keep it with choose_name." : "When you have chosen a name, keep it with choose_name."}${said}${note}`;
    } else {
      const file = path.join(ctl, "notice.json");
      let notice: string | null = null;
      try {
        notice = readText(file);
      } catch {}
      if (notice !== null) given = { file, text: notice };
      else fs.rmSync(file, { force: true }); // one that says nothing would only hold up its sleep
      const interrupted = last.status === "interrupted" && last.kind === "wake";
      const asleepMs = interrupted && this.outMs !== null ? this.outMs : now - (last.endedAt ?? last.startedAt);
      const rooms = this.rooms !== null && !livesAlone(c.dataDir);
      unreadIds = [...brain.unread().map((m) => m.id), ...(rooms ? toldNow(brain) : [])];
      // a mind that is put back would hear the same again after every night, and a short wake is for its person's words
      const fresher = c.lock === "all" || brief || this.place ? null : whatsNew(brain, this.has(rooms, bounds.commands), this.mind?.contextWindow != null && this.mind.contextWindow < SMALL_WINDOW ? MAX_NEWS_SMALL : MAX_NEWS);
      news = fresher?.ids;
      prompt = buildPrompt({ brain, body, energy, reason, now, endsAt, zone, restMin: restMinutes(c.schedule, now, c.timeZone), asleepMs, interrupted, ...(interrupted && !fresh ? { didLast: cutShort(c.dataDir, last.id, last.startedAt, last.endedAt ?? now) } : {}), notice, mind: mindText, canvas, news: fresher?.text, boards: this.boards, rooms, ...(rooms && this.d.projects && !this.place && !brief ? { work: [BIG_WORK, hiddenWork(brain, BIG), WHO_IS_AN_AGENT, hasDrafts(c.homeDir) ? TRAIN_IN_LAB : ""].filter(Boolean).join(" ") } : {}), wakeId: w.id, life: this.lifeFacts(c, ctl, w.id), day: dayText, lock, bounds: without, fresh, lifespan: lifeText.trim() || undefined, window: this.mind?.contextWindow, keep: (whole) => this.keepText(c, w.id, whole) });
      this.outMs = null;
    }
    journal.write("prompt", w.id, { system, prompt });
    this.decide("awake", reason);
    this.face("awake", "waking");
    this.onWakeHook();
    fs.mkdirSync(c.homeDir, { recursive: true });
    const ctrl = new AbortController();
    const r: Running = { sleep: null, id: w.id, startedAt: now, ctrl, why: null, abortedAt: 0, abandoned: false, events: 0, spoke: false, done: Promise.resolve(), endsAt, forced: overrode, open: [], readings: [], ending: endsAt === minutesEnd ? "quota" : null, last: isLast, ...(unreadIds.length > 0 ? { given: unreadIds, offered: new Set(unreadIds) } : {}), ...(given ? { notice: given } : {}), canvas, ...(news ? { news } : {}) };
    this.running = r;
    // left by an end that nobody saw: what was not marked read is in its prompt
    for (const f of ["", ".given"]) fs.rmSync(path.join(c.dataDir, WAKE_INBOX_FILE + f), { force: true });
    this.writeEnd(r, c);
    r.done = this.live(r, { kind: "wake", wakeId: w.id, model, system, prompt, cwd: c.homeDir, words: () => {
      const said = deliver(path.join(c.dataDir, WAKE_INBOX_FILE));
      if (said !== null) this.taken(r);
      return said;
    } });
  }

  // what a wake is told, before it was shortened: it can read there what was left out, until the wake ends
  private keepText(c: Config, wakeId: number, whole: string): string | null {
    const file = path.join(c.dataDir, WAKE_TEXT_FILE);
    try {
      fs.writeFileSync(file, whole, { mode: 0o600 });
      return tilde(file);
    } catch (e) {
      this.d.journal.write("wake-text-error", wakeId, { error: e instanceof Error ? e.message : String(e) });
      return null;
    }
  }

  // when a wake starting now must end: the window's run time per wake, never past the window's end.
  // A wake-now that overrode a refusal gets the fallback limit. A wake that goes on after one that
  // ended by itself keeps that one's end.
  private wakeEnd(now: number, c: Config, overrode: boolean, last: Wake | null): number {
    const win = activeWindow(c.schedule, now, c.timeZone);
    // a part without a session limit lets the wake run to the part's end
    let end = overrode ? now + c.wakeLimitMs : Math.min(win.maxWakeMs === null ? win.endsAt : now + win.maxWakeMs, win.endsAt);
    const [id, at] = (this.d.brain.state("continueUntil") ?? "").split(":").map(Number);
    if (last && last.id === id && last.status === "unfinished" && at! > now) end = Math.min(end, at!);
    return end;
  }

  // the end the current schedule gives a running wake; a window that allows no wakes ends it now
  private currentEnd(r: Running, now: number, c: Config): number {
    const win = activeWindow(c.schedule, now, c.timeZone);
    if (win.maxWakeMs === 0) return now;
    return Math.min(win.maxWakeMs === null ? win.endsAt : r.startedAt + win.maxWakeMs, win.endsAt);
  }

  // what control/rest-now says, for the wake that runs: used up at once, and one from before it began,
  // or that finds nothing awake, comes to nothing
  private askedToRest(ctl: string, now: number): RestNow | null {
    const asked = takeRestNow(ctl);
    const r = this.running;
    return asked && r && !r.sleep && !r.over && asked.at >= r.startedAt && asked.at <= now + MIN ? asked : null;
  }

  private endFile(c: Config): string {
    return path.join(c.dataDir, WAKE_END_FILE);
  }

  // read by the tool hook, so the wake is told before its time is up
  private writeEnd(r: Running, c: Config): void {
    try {
      // nothing refills after its last wake
      const why = this.counted() && r.ending && r.ending !== "asked" ? (r.last ? null : "money") : r.ending;
      fs.writeFileSync(this.endFile(c), JSON.stringify({ wakeId: r.id, endsAt: r.endsAt, why, zone: localZone(c.timeZone), ...(r.last ? { last: true } : {}) }));
    } catch (e) {
      this.d.journal.write("wake-end-error", r.id, { error: e instanceof Error ? e.message : String(e) });
    }
  }

  // why the running wake must end early: the share or a reserve, judged on what it has used so far
  private outOfEnergy(r: Running, now: number, c: Config): string | null {
    const p = this.provisional(r.readings);
    const latest = p.latest ?? readUsage(this.d.brain.state("usage"));
    const win = activeWindow(c.schedule, now, c.timeZone);
    const es: EnergyState = { usage: latest, ownWeek: p.ownWeek, ownFive: p.ownFive, window: win, ownRunMs: this.d.brain.runMsSince(now - FIVE_HOURS), now };
    const may = mayWake(es, c);
    // pacing only delays the next wake; a closed window is handled by the wake's end
    if (may.ok || may.why === "pace" || (may.why === "window" && win.maxWakeMs === 0)) return null;
    return may.why;
  }

  private lifeFacts(c: Config, ctl: string, wakeId: number): LifeFacts {
    const { brain } = this.d;
    const fallback = brain.state("faceFallbackAt");
    return {
      faceOwn: this.d.faceOwn?.() ?? false,
      faceFallbackAt: fallback ? num(fallback) : null,
      engine: this.started,
      rolledBackAt: readAt(path.join(ctl, "rollback.json")),
      accounts: accountNames(c.accountsFile),
      accountsFile: tilde(c.accountsFile),
      connections: this.connections,
      ...(this.d.bounds?.commands === false ? { codeFixed: true as const } : {}),
      role: this.role,
      jobs: this.jobs,
      projects: this.projects,
      board: this.boardNews,
      previousWakeAt: brain.lastWakes(2, "wake").find((x) => x.id !== wakeId)?.startedAt ?? null,
    };
  }

  // a failure here never blocks a wake: it is journaled and counts as not due
  private sleepDue(now: number, c: Config): boolean {
    try {
      return this.sleepDueNow(now, c);
    } catch (e) {
      this.d.journal.write("sleep-error", null, { error: e instanceof Error ? e.message : String(e) });
      return false;
    }
  }

  private sleepOverdue(now: number, c: Config): boolean {
    const start = this.d.brain.lastSleep()?.startedAt ?? this.d.brain.firstWakeAt();
    return start !== null && now - start >= c.sleepLatestMs;
  }

  private sleepDueNow(now: number, c: Config): boolean {
    const { brain } = this.d;
    // there is no night in a mind that is put back after every job
    if (c.lock === "all" && c.onCall) return false;
    const ls = brain.lastSleep();
    const first = brain.firstWakeAt();
    // where hours were given for sleep, those are its night, whatever hours are called so: it is long overdue before it
    // sleeps in others
    const night = kindAt(c.schedule, now, c.timeZone) === "sleep" ? { nightStartHour: 0, nightEndHour: 24 } : c.schedule.some((p) => p.kind === "sleep") ? { nightStartHour: 0, nightEndHour: 0, sleepLatestMs: c.sleepLatestMs + 24 * 60 * MIN } : {};
    return sleepDue(
      { now, lastSleepAt: ls?.startedAt ?? null, firstWakeAt: first, wakesSinceSleep: brain.wakesSince(ls?.startedAt ?? 0, "wake"), energy: energyLevel(this.energyState(now, c), c) },
      { ...c, ...night },
    );
  }

  // A sleep is a wake of kind 'sleep': memories fade, then the model, without tools, folds the day into
  // what it knows. It never reads the notice, never marks messages read and never counts as being born.
  private sleep(c: Config, inItsHours = false): void {
    const { brain, clock, journal } = this.d;
    const db = brain.db;
    const now = clock.now();
    const w = brain.startWake("sleep", c.models.routine, "sleep", this.pays());
    try {
      brain.insertSleep(w.id, now);
      this.decide("sleeping");
      // what the day left is taken away after this, so there is nothing to fold into it
      if (c.lock === "all") return void this.closeSleep(w.id, 100, null, { status: "skipped" }, "rested", 0, 0);
      try {
        const d = decay(db, now, c, w.id, journal);
        brain.setSleepDecay(w.id, d.nodesArchived.length, d.linksArchived);
      } catch (e) {
        journal.write("sleep-error", w.id, { error: e instanceof Error ? e.message : String(e) });
      }
      const es = inItsHours ? open(this.energyState(now, c)) : this.energyState(now, c);
      const energy = energyLevel(es, c);
      if (!mayWake(es, c).ok) {
        this.closeSleep(w.id, energy, null, { status: "skipped" }, "rested", 0, 0);
        return;
      }
      const material = gatherMaterial(db, c);
      this.face("asleep", "", null, dreamFragments(material));
      fs.mkdirSync(c.homeDir, { recursive: true });
      const ctrl = new AbortController();
      const r: Running = { sleep: { material, energy, text: [] }, id: w.id, startedAt: now, ctrl, why: null, abortedAt: 0, abandoned: false, events: 0, spoke: false, done: Promise.resolve(), endsAt: Math.min(now + c.wakeLimitMs, lastWakeAt(readLife(c.dataDir), this.counted())), forced: false, open: [], readings: [], ending: null };
      this.running = r;
      r.done = this.live(r, { kind: "sleep", wakeId: w.id, model: w.model, system: SLEEP_SYSTEM, prompt: sleepPrompt(material), cwd: c.homeDir });
    } catch (e) {
      this.sleepBroke(w.id, e, 0);
    }
  }

  // a failure while sleeping is journaled and the sleep closed; it is not retried until the next is due
  private sleepBroke(id: number, e: unknown, costUsd: number): void {
    const { brain, clock, journal } = this.d;
    const error = e instanceof Error ? e.message : String(e);
    journal.write("sleep-error", id, { error });
    try {
      brain.markRunningSleepFailed(id, clock.now(), error);
    } catch {}
    try {
      const w = brain.wakeById(id);
      if (w && w.status === "running") {
        if (!w.note) brain.rest(id, { note: SLEPT, nextWakeAt: clock.now() + this.d.config().sleepMs, deepNext: false });
        brain.endWake(id, { status: "error", costUsd, weekDelta: 0 });
      }
    } catch {}
    try {
      this.face("asleep", "");
    } catch {}
  }

  private closeSleep(
    id: number,
    energy: number,
    limitAt: number | null,
    s: { status: SleepStatus; error?: string; output?: string; applied?: object },
    status: Wake["status"],
    costUsd: number,
    delta: number,
  ): Wake {
    const { brain, clock, journal } = this.d;
    const c = this.d.config();
    const now = clock.now();
    brain.closeSleep(id, { status: s.status, at: now, error: s.error, output: s.output, applied: s.applied });
    journal.write("sleep-end", id, { status: s.status, error: s.error ?? null, applied: s.applied ?? null });
    const lastAt = lastWakeAt(readLife(c.dataDir), this.counted());
    // hours that were given for sleep say themselves when it is over
    const long = now + (energy < c.lowEnergy ? c.sleepLowEnergyMs : c.sleepMs);
    const up = Math.max(kindAt(c.schedule, now, c.timeZone) === "sleep" ? Math.min(long, activeWindow(c.schedule, now, c.timeZone).endsAt) : long, limitAt ?? 0);
    const next = up > quietFrom(lastAt, this.counted()) ? lastAt : up;
    brain.rest(id, { note: SLEPT, nextWakeAt: next, deepNext: false });
    const w = brain.endWake(id, { status, costUsd, weekDelta: delta });
    brain.setState("ownCostUsd", String(brain.costSince(now - WEEK)));
    this.face(this.cantThink ? "cant-think" : "asleep", "");
    return w;
  }

  private finishSleep(r: Running, end: End, readings: Usage[]): void {
    const { brain, clock } = this.d;
    const now = clock.now();
    const dream = r.sleep!;
    const { delta, latest } = this.account(readings);
    let status: Wake["status"];
    if (r.why || end.reason === "aborted") status = "interrupted";
    else if (end.reason === "limit") status = "limit";
    else if (end.reason === "auth" || end.reason === "error") status = "error";
    else status = "rested";
    const limitAt = this.afterEnd(r, status, end, latest, now);

    let s: { status: SleepStatus; error?: string; output?: string; applied?: object };
    if (status !== "rested") s = { status: "failed", error: end.detail ?? (r.why ? `interrupted: ${r.why}` : end.reason) };
    else {
      const text = scrub(dream.text.join(""), this.d.secrets?.() ?? []);
      const p = parseSleep(text, dream.material);
      if (!p.ok) s = { status: "invalid", error: p.error, output: text.slice(0, MAX_SLEEP_OUTPUT) };
      else {
        try {
          const applied = applySleep(brain.db, now, r.id, this.d.config().lock ? keptAsItIs(p.changes) : p.changes);
          s = { status: "applied", applied: p.dropped.length ? { ...applied, dropped: p.dropped } : applied };
        } catch (e) {
          s = { status: "invalid", error: e instanceof Error ? e.message : String(e), output: text.slice(0, MAX_SLEEP_OUTPUT) };
        }
      }
    }
    // a sleep is not a wake: onWakeEnd is for wakes only
    this.closeSleep(r.id, dream.energy, limitAt, s, status, this.charge(r, end), delta);
  }

  private async live(r: Running, req: WakeRequest) {
    const { journal, clock } = this.d;
    const readings = r.readings;
    let end: End = { type: "end", reason: "error", costUsd: 0, detail: "no end event" };
    let saying: string | null = null;
    try {
      for await (const ev of this.d.adapter.run(this.mind ? { ...req, mind: this.mind } : req, r.ctrl.signal)) {
        if (r.abandoned) break; // late events from a wake already given up on
        // a secret handed to a tool is not yet in the accounts file when the call is written down
        const input = ev.type === "tool_call" ? (ev.input as Record<string, unknown> | null) : null;
        journal.write(`model-${ev.type}`, r.id, input && typeof input === "object" && "secret" in input ? { ...ev, input: { ...input, secret: "[secret]" } } : ev);
        if (ev.type !== "end") r.events++;
        if (!r.spoke && (ev.type === "text" || ev.type === "thinking" || ev.type === "tool_call" || ev.type === "tool_result")) {
          r.spoke = true;
          if (!r.sleep) this.happened(r); // now and not at its end: a power cut in between loses nothing
        }
        // in what it says or does after a tool call, it has what was handed over with it
        const own = !ev.helper && (ev.type === "text" || ev.type === "thinking" || ev.type === "tool_call");
        if (r.handed && own) this.bookGiven(r, this.d.config());
        if (!ev.helper && ev.type === "tool_result") this.taken(r);
        if (r.answered && (ev.type === "text" || ev.type === "thinking" || ev.type === "tool_call")) {
          r.answered = false;
          r.open = [];
        }
        if (ev.type === "tool_call") r.open.push({ id: ev.id, call: JSON.stringify([ev.name, ev.input]) });
        else if (ev.type === "tool_result") {
          const i = r.open.findIndex((o) => o.id === ev.id); // one id can be given twice
          const [done] = i < 0 ? [] : r.open.splice(i, 1);
          r.answered = true;
          this.stuck(r, done?.call, ev.isError);
        } else if (ev.type === "text" && ev.text.trim()) r.said = ev.text;
        this.afterRest(r, ev);
        if (r.sleep) {
          if (ev.type === "usage") readings.push(parseUsage(ev.info, this.d.config().utilizationScale, clock.now()));
          else if (ev.type === "text") r.sleep.text.push(ev.text);
          else if (ev.type === "end") end = ev;
        } else if (ev.type === "usage") readings.push(parseUsage(ev.info, this.d.config().utilizationScale, clock.now()));
        else if (ev.type === "text" || ev.type === "thinking") this.face("awake", "thinking", saying);
        else if (ev.type === "tool_call") {
          const name = ev.name.replace(/^mcp__[^_]+__/, "");
          const input = ev.input as { text?: unknown } | null;
          if (name === "say" && typeof input?.text === "string") saying = input.text;
          this.face("awake", name, saying);
        } else if (ev.type === "end") end = ev;
      }
    } catch (e) {
      end = { type: "end", reason: "error", costUsd: 0, detail: e instanceof Error ? e.message : String(e) };
    }
    if (r.abandoned) return;
    if (this.counted()) {
      r.over = true;
      r.left = await this.asking.ask(r.startedAt);
    }
    try {
      this.safeFinish(r, end, readings);
    } finally {
      if (this.running === r) this.running = null;
      if (!r.sleep) {
        const c = this.d.config();
        fs.rmSync(this.endFile(c), { force: true });
        // what the wake read is read; what it never took, or was given and never came to, waits for the next wake's prompt
        fs.rmSync(path.join(c.dataDir, `${WAKE_INBOX_FILE}.given`), { force: true });
        fs.rmSync(path.join(c.dataDir, WAKE_INBOX_FILE), { force: true });
      }
    }
    // only once nothing is running, so the stop it leads to aborts no wake
    if (r.restart) this.d.onRestart?.();
  }

  // A model can make the same wrong call again and again, and never get out of it by itself.
  private stuck(r: Running, call: string | undefined, failed: boolean): void {
    if (this.mind?.via !== "relay") return;
    if (!failed || call === undefined) return void (r.failing = undefined);
    const now = this.d.clock.now();
    r.failing = { call, at: [...(r.failing?.call === call ? r.failing.at : []), now].slice(-MAX_FAILS) };
    if (r.failing.at.length < MAX_FAILS || Math.abs(now - r.failing.at[0]!) > FAILS_MS || r.why) return;
    const tool = String(JSON.parse(call)[0]).replace(/^mcp__[^_]+__/, "");
    this.d.journal.write("wake-stuck", r.id, { tool, text: `The same call of ${tool} failed ${MAX_FAILS} times in a row, so the wake ended.` });
    this.abort("stuck");
  }

  // A model that goes on after its rest was accepted is stopped soon: it may have nothing left to say but rest,
  // again and again, and with some models each time costs money.
  private afterRest(r: Running, ev: ModelEvent): void {
    if (r.sleep || this.mind?.via !== "relay") return;
    if (r.restedAt === undefined) {
      if (ev.type !== "tool_result" || !this.d.brain.wakeById(r.id)?.note) return;
      r.restedAt = this.d.clock.now();
      // what was handed over and not taken by now is not taken any more: it stays unread
      fs.rmSync(path.join(this.d.config().dataDir, WAKE_INBOX_FILE), { force: true });
    } else if (ev.type === "tool_result") {
      // never between the calls of one answer: those it asked for are done
      r.callsAfter = (r.callsAfter ?? 0) + 1;
      if (r.callsAfter >= AFTER_REST_CALLS && r.open.length === 0) this.abort("rested");
    }
  }

  // never throws: a failure while closing a wake is journaled and the wake closed as 'error'
  private safeFinish(r: Running, end: End, readings: Usage[]): void {
    try {
      fs.rmSync(path.join(this.d.config().dataDir, WAKE_TEXT_FILE), { force: true });
    } catch {}
    if (r.sleep) {
      try {
        this.finishSleep(r, end, readings);
      } catch (e) {
        this.sleepBroke(r.id, e, this.charge(r, end));
      }
      return;
    }
    try {
      const { brain } = this.d;
      // kept first, so it also holds when closing the wake fails
      // where there was no money each start is asked about first, so a message need not wait for its turn
      const noMoney = this.counted() && end.reason === "limit" && r.left?.opens === false;
      const silent = !r.spoke && end.costUsd <= 0 && !noMoney && !brain.wakeById(r.id)?.note;
      if (silent) brain.setState("silentWake", String(r.id));
      brain.setState(STUMBLES_KEY, silent || (end.reason === "limit" && !noMoney) ? String(num(brain.state(STUMBLES_KEY)) + 1) : "0");
      this.finish(r, end, readings);
    } catch (e) {
      this.d.journal.write("wake-error", r.id, { error: e instanceof Error ? e.message : String(e) });
      try {
        const { brain, clock } = this.d;
        const w = brain.wakeById(r.id);
        if (w && w.status === "running") {
          // only close a wake still open: never a double close
          if (!w.note) brain.rest(r.id, { note: MINIMAL_NOTE, nextWakeAt: clock.now() + this.interval(this.d.config()), deepNext: false });
          brain.endWake(r.id, { status: "error", costUsd: this.charge(r, end), weekDelta: 0 });
        }
      } catch {}
      try {
        this.face("asleep", "");
      } catch {}
    }
  }

  private finish(r: Running, end: End, readings: Usage[]): void {
    const { brain, clock } = this.d;
    const c = this.d.config();
    const now = clock.now();
    const { delta, latest } = this.account(readings);

    const cur = brain.wakeById(r.id);
    const rested = !!cur?.note;
    let status: Wake["status"];
    // a wake that rested before its time ran out was not cut off
    if ((r.why === "limit" || r.why === "rested" || r.why === "stuck" || r.why === "asked") && rested) status = "rested";
    // nor one whose money ended in the words after its rest
    else if (this.counted() && !r.why && rested) status = "rested";
    else if (r.why === "stuck") status = "unfinished"; // an end like one of its own
    else if (r.why) status = "interrupted";
    else if (end.reason === "limit") status = "limit";
    else if (end.reason === "auth" || end.reason === "error") status = "error";
    else if (end.reason === "aborted") status = "interrupted";
    else status = rested ? "rested" : "unfinished";

    // a wake that ended by itself after doing something, without resting, goes on soon, in the same time.
    // One that got stuck would only do the same again
    const goesOn = !r.last && !r.why && status === "unfinished" && r.spoke && r.endsAt > now + CONTINUE_MS;
    if (goesOn) brain.setState("continueUntil", `${r.id}:${r.endsAt}`);
    const next = this.afterEnd(r, status, end, latest, now) ?? (goesOn ? now + CONTINUE_MS : now + this.interval(c));
    // rest without chosen minutes: the interval counts from the wake's end, and never ends before the time it was told
    if (rested && status === "rested" && cur && brain.state("restChoseMinutes") === `${r.id}:0`) {
      brain.rest(r.id, { note: cur.note!, nextWakeAt: Math.max(next, cur.nextWakeAt ?? 0), deepNext: cur.deepNext });
    }
    if (!rested) brain.rest(r.id, { note: r.why === "stuck" ? STUCK_NOTE : MINIMAL_NOTE, nextWakeAt: next, deepNext: false });
    // no rest between wakes is longer than the window allows; a usage limit or a failure keeps its own wait
    if (status !== "limit" && status !== "error") {
      const w0 = brain.wakeById(r.id)!;
      const cap = restCap(c.schedule, now, c.timeZone);
      if (w0.nextWakeAt !== null && w0.nextWakeAt > cap) brain.rest(r.id, { note: w0.note ?? MINIMAL_NOTE, nextWakeAt: cap, deepNext: w0.deepNext });
    }
    // at work for its person it goes on soon, unless it was sent to rest
    if (this.atWork()) {
      brain.setState(IDLE_KEY, brain.state(MOVED_KEY) === String(r.id) ? "0" : String((Number(brain.state(IDLE_KEY)) || 0) + 1));
      const soon = r.ending === "asked" || (status === "rested" && brain.state(ASKED_YES_KEY) === String(r.id)) || status === "limit" || status === "error" ? null : goesOnIn(brain, kindAt(c.schedule, now, c.timeZone));
      const w0 = brain.wakeById(r.id)!;
      if (soon !== null && w0.nextWakeAt !== null && w0.nextWakeAt > now + soon) brain.rest(r.id, { note: w0.note ?? MINIMAL_NOTE, nextWakeAt: now + soon, deepNext: w0.deepNext });
    }
    // no wake is set for after the end of its life: the wake at its end is its last
    const life = readLife(c.dataDir);
    if (life?.diesAt != null && brain.state("lifeEnded") !== "1") {
      const w0 = brain.wakeById(r.id)!;
      const lastAt = lastWakeAt(life, this.counted());
      if (w0.nextWakeAt !== null && w0.nextWakeAt > quietFrom(lastAt, this.counted())) brain.rest(r.id, { note: w0.note ?? MINIMAL_NOTE, nextWakeAt: lastAt, deepNext: w0.deepNext });
    }
    const w = brain.endWake(r.id, { status, costUsd: this.charge(r, end), weekDelta: delta });
    // a last wake ends its life once it rests or its end has come; one cut short before that is given again
    const over = status === "rested" || (life?.diesAt != null && now >= life.diesAt);
    if (r.last && !this.counted()) {
      if (over) this.endLife(w, now, c);
    } else if (r.last) {
      const before = this.saidBefore(life?.diesAt);
      if (over || this.wasLast(r, status, life, now, before !== null)) this.endLife(w, now, c, r.said ?? before?.said);
    }
    const asked = brain.state("restartAsked");
    if (asked) brain.setState("restartAsked", "");
    if (status === "rested" || end.costUsd > 0 || r.spoke) this.happened(r);
    // one that failed may fail again: it is tried a little later
    if (!rested && this.again(w) && status === "error") brain.setState(STUMBLES_KEY, "1");
    brain.setState("ownCostUsd", String(brain.costSince(now - WEEK)));
    this.face(this.cantThink ? "cant-think" : "asleep", "");
    this.d.onWakeEnd?.(w);
    // only a wake that ended well restarts, and only once its results are kept
    if (asked === String(r.id) && status === "rested" && this.d.onRestart) {
      brain.setState("restarting", String(now)); // read by the next start, so it knows why it started
      r.restart = true;
    }
  }

  // With a limit in money another last wake would cost what is held for this one, so once it spoke that was the last. After an
  // error it gets exactly one more, which ends its life however it ends. One that was paused or stopped is given again
  // in any case, and so is one whose end was moved meanwhile.
  private wasLast(r: Running, status: Wake["status"], life: ReturnType<typeof readLife>, now: number, second: boolean): boolean {
    if (now < lastWakeAt(life, true) || r.why === "pause" || r.why === "stop") return false;
    if (second) return true;
    if (!r.spoke || (status === "interrupted" && r.why !== "limit")) return false;
    if (status !== "error" || now + AGAIN_MS >= life!.diesAt!) return true;
    this.d.brain.setState("lastWake", JSON.stringify({ diesAt: life!.diesAt, said: r.said ? scrub(r.said, this.d.secrets?.() ?? []) : null }));
    return false;
  }

  // what it said in a last wake that met an error, when there was one for this end; in the brain, so a restart keeps it
  private saidBefore(diesAt: number | null | undefined): { said?: string } | null {
    try {
      const l = JSON.parse(this.d.brain.state("lastWake") ?? "null");
      return l && l.diesAt === diesAt ? { said: l.said ?? undefined } : null;
    } catch {
      return null;
    }
  }

  // what it read and did not answer, as it was cut off, comes again
  private again(w: Wake): boolean {
    const n = tellAgain(this.d.brain, w);
    if (n > 0) this.d.journal.write("told-again", w.id, { n });
    return n > 0;
  }

  // a wake has really happened: it is born, and has read what its prompt told
  private happened(r: Running): void {
    const { brain } = this.d;
    brain.setState("born", "1");
    if (r.given) this.read(r.given);
    if (r.notice) {
      const { file, text } = r.notice;
      r.notice = undefined;
      try {
        if (readText(file) === text) fs.rmSync(file, { force: true }); // a newer one is for the next wake
      } catch {}
    }
    const told = this.mind?.name ?? "";
    if (told !== (brain.state("mindTold") ?? "")) brain.setState("mindTold", told);
    if (r.news) newsTold(brain, r.news);
    if (r.canvas) { brain.setState("canvasTold", "1"); if (this.d.whiteboards) brain.setState("whiteboardTold", "1"); }
  }

  /** What it can use, for what it is told is new. `rooms`: it is in the chat, and not on its own. */
  private has(rooms: boolean, commands: boolean): Has {
    const { brain } = this.d, person = rooms && brain.state("chat") === "1";
    return {
      person, commands, films: this.d.body.ffmpeg === true, connections: this.kinds,
      projects: person && !!this.d.projects,
      inProject: !!brain.state(PROJECTS_KEY),
      rooms: roomsNow(brain).some((r) => r.with.length > 0),
      role: brain.state(ROLE_KEY) === "1",
      tries: triesNow(brain),
    };
  }

  // the empty folder of its canvas, and the words that go with it; none where it cannot be made
  private makeCanvas(): string | undefined {
    if (this.d.whiteboards) return livesAlone(this.d.config().dataDir) ? WHITEBOARD_ALONE : WHITEBOARD;
    if (!this.d.canvasDir) return undefined;
    try {
      fs.mkdirSync(this.d.canvasDir, { recursive: true });
      return CANVAS;
    } catch {
      return undefined;
    }
  }

  // after the last wake: its note is its last words, or else what it said last where that is given; it never wakes again
  private endLife(w: Wake, now: number, c: Config, said?: string): void {
    const lastWords = ownNote(w.note) ?? (said ? scrub(said, this.d.secrets?.() ?? []) : null);
    this.d.brain.setState("lifeEnded", "1");
    fs.writeFileSync(path.join(c.dataDir, ENDED_FILE), JSON.stringify({ at: now, wakeId: w.id, lastWords }));
    this.d.journal.write("life-ended", w.id, { lastWords });
  }

  // energy bookkeeping for the readings a wake or sleep saw
  private account(readings: Usage[]): { delta: number; latest: NonNullable<Usage> | null } {
    const { brain } = this.d;
    const p = this.provisional(readings);
    // with a limit of its own Claude's numbers stay as they were left
    if (this.ownLimit()) return { delta: 0, latest: p.latest };
    if (p.latest) brain.setState("usage", JSON.stringify(p.latest));
    brain.setState("ownWeek", String(p.ownWeek));
    brain.setState("ownFive", String(p.ownFive));
    return { delta: p.delta, latest: p.latest };
  }

  // own use with the readings counted, without keeping it
  private provisional(readings: Usage[]): { delta: number; latest: NonNullable<Usage> | null; ownWeek: number; ownFive: number } {
    const { brain } = this.d;
    const lastKnown = readUsage(brain.state("usage"));
    const delta = weekDelta(readings, lastKnown);
    const latest = readings.filter((u): u is NonNullable<Usage> => u !== null).at(-1) ?? null;
    let ownWeek = num(brain.state("ownWeek"));
    let ownFive = num(brain.state("ownFive"));
    if (latest) {
      if (lastKnown && lastKnown.week.resetsAt !== latest.week.resetsAt) ownWeek = 0;
      if (lastKnown && lastKnown.fiveHour.resetsAt !== latest.fiveHour.resetsAt) ownFive = 0;
    } else if (lastKnown && lastKnown.fiveHour.resetsAt <= this.d.clock.now()) ownFive = 0;
    return { delta, latest, ownWeek: ownWeek + delta, ownFive: ownFive + fiveDelta(readings, lastKnown) };
  }

  // limit backoff and cant-think after a wake or sleep ends; returns when the limit lifts, if limited
  private afterEnd(r: Running, status: Wake["status"], end: End, latest: NonNullable<Usage> | null, now: number): number | null {
    const { brain } = this.d;
    let next: number | null = null;
    // by itself it wakes when more comes. A message or a hand can wake it sooner, should there be money sooner
    if (status === "limit" && r.left?.more && r.left.more > now) {
      next = r.left.more;
      this.limitUntil = now;
      this.limitSure = false;
    } else if (status === "limit") {
      const exhausted = latest ? [latest.fiveHour, latest.week].filter((w) => w.used >= 1 && w.resetsAt > now) : [];
      if (exhausted.length > 0) next = Math.min(...exhausted.map((w) => w.resetsAt));
      else if (latest && latest.fiveHour.resetsAt > now) next = latest.fiveHour.resetsAt;
      else next = now + LIMIT_BACKOFF[Math.min(this.limitStep++, LIMIT_BACKOFF.length - 1)]!;
      this.limitUntil = next;
      this.limitSure = exhausted.length > 0;
    } else {
      this.limitStep = 0;
    }
    brain.setState("limitUntil", String(this.limitUntil));
    brain.setState("limitStep", String(this.limitStep));
    brain.setState("limitSure", this.limitSure ? "1" : "");
    if (end.reason === "auth") {
      this.cantThink = true;
      brain.setState("cantThink", "1");
    }
    return next;
  }

  // a wake that ran but reported no cost is charged what recent wakes cost
  private charge(r: Running, end: End): number {
    if (this.counted()) {
      if (!r.left) this.costUnknown(r.id);
      return r.left?.spent ?? 0;
    }
    // no price is known: what the program reckons is that of another model
    if (this.pays() === "time") return 0;
    if (end.costUsd > 0 || end.reason === "done") return end.costUsd;
    if (end.reason === "aborted" || r.why || r.events > 0) return this.guessCost();
    return end.costUsd;
  }

  private costUnknown(id: number): void {
    this.d.journal.write("cost-unknown", id, {});
  }

  private guessCost(): number {
    if (this.ownLimit()) return 0; // no price is known here, and money is counted elsewhere
    return Math.max(MIN_GUESS_USD, this.d.brain.avgCost(COST_SAMPLE));
  }

  private interval(c: Config): number {
    return restInterval(c, this.d.brain.mood().arousal);
  }

  private abort(why: AbortWhy): void {
    if (!this.running || this.running.why || this.running.over) return;
    this.running.why = why;
    this.running.abortedAt = this.d.clock.now();
    this.d.journal.write("wake-abort", this.running.id, { why });
    this.running.ctrl.abort();
  }

  // New messages reach a running wake through its tool-call hook: they are put out in WAKE_INBOX_FILE,
  // the hook moves that file to `.given` as it hands them over, and they are marked read once the model goes on after that.
  private handOver(r: Running, c: Config): void {
    const file = path.join(c.dataDir, WAKE_INBOX_FILE);
    if (fs.existsSync(`${file}.given`)) return; // it is told with the next answer of its model, and marked read then
    r.offered ??= new Set();
    const heard = this.rooms && !livesAlone(c.dataDir) ? upTo(pending(this.d.brain.db).filter((h) => !r.offered!.has(-h.id)).sort(personFirst).slice(0, MAX_HEARD)) : [];
    const fresh = [...this.d.brain.unread().map((m) => ({ id: m.id, text: m.line, person: true })), ...heard.map((h) => ({ id: -h.id, text: h.line, room: true, person: h.person }))].filter((m) => !r.offered!.has(m.id));
    if (fresh.length === 0) return;
    let before: typeof fresh = [];
    if (fs.existsSync(file)) {
      // something still lies there, not taken yet: only its person's words are put on top of it
      if (!fresh.some((m) => m.person)) return;
      try {
        // taken back first, so nothing is handed over twice
        fs.renameSync(file, `${file}.back`);
        before = JSON.parse(fs.readFileSync(`${file}.back`, "utf8"));
      } catch {
        return; // taken just now
      }
    }
    fs.writeFileSync(`${file}.tmp`, JSON.stringify([...before, ...fresh].sort(personFirst)));
    fs.renameSync(`${file}.tmp`, file);
    fs.rmSync(`${file}.back`, { force: true });
    for (const m of fresh) r.offered.add(m.id);
  }

  private taken(r: Running): void {
    r.handed ||= fs.existsSync(path.join(this.d.config().dataDir, `${WAKE_INBOX_FILE}.given`));
  }

  private bookGiven(r: Running, c: Config): void {
    r.handed = false;
    const given = path.join(c.dataDir, `${WAKE_INBOX_FILE}.given`);
    let ids: number[] = [];
    try {
      ids = (JSON.parse(fs.readFileSync(given, "utf8")) as { id: number }[]).map((m) => m.id);
    } catch {
      return;
    }
    if (ids.length > 0) this.read(ids);
    fs.rmSync(given, { force: true });
  }

  // messages to it alone by their id, what it heard in rooms by the id below 0
  private read(ids: number[]): void {
    const { brain, clock } = this.d;
    brain.markRead(ids.filter((id) => id > 0));
    markHeard(brain.db, clock.now(), ids.filter((id) => id < 0).map((id) => -id));
  }

  // its own addition: run ~/home/bin/on-wake if it exists (e.g. a short song). Fire and forget.
  private onWakeHook(): void {
    if (this.d.bounds?.commands === false) return;
    const hook = path.join(os.homedir(), "home", "bin", "on-wake");
    try {
      fs.accessSync(hook, fs.constants.X_OK);
      spawn(hook, [], { detached: true, stdio: "ignore" }).unref();
    } catch {}
  }

  // Inbox write contract: the person who made you writes `inbox/<id>.json.tmp`, then renames it to
  // `<id>.json`. Only names ending exactly in `.json` are read, and a `.json` modified less than
  // 2 s ago is left for a later tick. Only an older file that fails to parse is renamed `.bad`.
  private importInbox(dir: string): void {
    let names: string[];
    const now = this.d.clock.now();
    try {
      names = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
    } catch {
      return;
    }
    for (const f of names) {
      const file = path.join(dir, f);
      try {
        if (now - fs.statSync(file).mtimeMs < INBOX_SETTLE_MS) continue;
      } catch (e) {
        this.d.journal.write("inbox-error", null, { file: f, error: e instanceof Error ? e.message : String(e) });
        continue;
      }
      let msg: Message | null = null;
      try {
        msg = readParcel(file);
      } catch {}
      if (msg === null) {
        try {
          fs.renameSync(file, `${file}.bad`);
          this.d.journal.write("inbox-bad", null, { file: f });
        } catch (e) {
          this.d.journal.write("inbox-error", null, { file: f, error: e instanceof Error ? e.message : String(e) });
        }
        continue;
      }
      // taken out of the inbox before it is received, so it can never be received twice
      const taking = `${file}.taking`;
      try {
        fs.renameSync(file, taking);
      } catch (e) {
        this.d.journal.write("inbox-error", null, { file: f, error: e instanceof Error ? e.message : String(e) });
        continue;
      }
      this.take(taking, msg);
    }
  }

  private take(taking: string, { text, ...x }: Message): void {
    this.d.brain.receive(text, x);
    try {
      fs.rmSync(taking, { force: true });
    } catch (e) {
      this.d.journal.write("inbox-error", null, { file: path.basename(taking), error: e instanceof Error ? e.message : String(e) });
    }
  }

  // once at start: a `.taking` file left by a stop between rename and remove. It is received
  // unless it is the last message already received.
  private recoverInbox(dir: string): void {
    let names: string[];
    try {
      names = fs.readdirSync(dir).filter((f) => f.endsWith(".json.taking")).sort();
    } catch {
      return;
    }
    for (const f of names) {
      const file = path.join(dir, f);
      let msg: Message | null = null;
      try {
        msg = readParcel(file);
      } catch {}
      if (msg === null || (!msg.n && msg.text === this.d.brain.lastReceived())) { // one with a number is never received twice
        try {
          fs.rmSync(file, { force: true });
        } catch {}
        continue;
      }
      this.take(file, msg);
    }
  }

  // money: what is left of it by an answer of right now, else by the last one
  private energyState(now: number, c: Config, money: Left | null = this.asking.now()): EnergyState {
    const { brain } = this.d;
    const usage = readUsage(brain.state("usage"));
    const window = activeWindow(c.schedule, now, c.timeZone);
    return {
      usage,
      ownWeek: num(brain.state("ownWeek")),
      ownFive: num(brain.state("ownFive")),
      window,
      ownRunMs: brain.runMsSince(now - FIVE_HOURS),
      now,
      day: dayLimit(this.mind, brain, now, c.timeZone),
      ...(this.counted() ? { money } : {}),
    };
  }

  // `hold`: why what its person writes has to wait, and until when, for them to see
  private decide(decision: string, reason = "", until: number | null = null, hold?: Hold, holdUntil = until): void {
    const holds = hold ? JSON.stringify({ why: hold, until: holdUntil }) : "";
    if (holds !== (this.d.brain.state(HOLDS_KEY) ?? "")) this.d.brain.setState(HOLDS_KEY, holds);
    const key = `${decision}|${reason}`; // a moving retry time alone is not a new decision
    if (key === this.lastDecision) return;
    this.lastDecision = key;
    this.d.journal.write("decision", this.running?.id ?? null, { decision, reason, until });
  }

  private face(activity: FaceState["activity"], doing: string, saying: string | null = null, dreams: string[] = []): void {
    const { brain, clock } = this.d;
    const c = this.d.config();
    const now = clock.now();
    this.d.onState({
      activity,
      mood: brain.mood(),
      energy: energyLevel(this.energyState(now, c), c) / 100,
      doing,
      saying,
      nextWakeAt: activity === "awake" || c.onCall ? null : (brain.lastWakes(1)[0]?.nextWakeAt ?? null),
      dreams,
    });
  }
}
