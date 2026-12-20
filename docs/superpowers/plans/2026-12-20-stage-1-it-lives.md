# Stage 1: It Lives. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A creature that wakes, acts, remembers, feels and rests on a Pi 5, paced by real subscription usage, with a face and a working observatory.

**Architecture:** Two separate packages. `engine/` is the creature's and is deployed as its own git repo that it may edit. `keeper/` holds the recorder, privileged helper and observatory, and runs under other users. They share no code: keeper reads the engine's journal files and opens `brain.db` read-only; owner controls reach the engine as files in a control folder.

**Tech Stack:** Node running TypeScript directly (no build step), `node:sqlite`, `node:test`, `node:http` with server-sent events, plain HTML/CSS/JS pages, `@modelcontextprotocol/sdk` + `zod`, Playwright, systemd, Claude Code.

**Spec:** `docs/superpowers/specs/2026-12-20-aware-creature-design.md`

## Global Constraints

- Node `>=24` on the Mac; current LTS (26.x) on the Pi. Use only erasable TypeScript syntax (no enums or parameter properties).
- Runtime dependencies: `@modelcontextprotocol/sdk` and `zod` in `engine/`; none in `keeper/`.
- Nothing under `engine/`, including its git history as deployed, mentions the recorder, keeper or observatory. A test enforces this.
- Child processes running Claude never inherit `ANTHROPIC_API_KEY`. Never pass `--bare`.
- All time comes from an injected `Clock`. No direct `Date.now()` outside `clock.ts`.
- No automated test calls a real model. Real calls live only in `probe/`.
- The permanent creature's brain is never wiped. Tests use temporary folders.
- Defaults: wake limit 15 min; interval 90 min (allowed 5 min to 24 h); share 50% of weekly; reserve 70% five-hour, 85% weekly; 14 backups; screenshots 14 days.
- Semantic commit messages, with no Claude co-author line or footer.

## Review Focus

1. **Usage events are missing or on an unknown scale:** the creature falls back to its own cost accounting and never treats "unknown" as "unlimited". (Task 4)
2. **Power is cut mid-wake:** on restart the wake is closed as interrupted, memories already saved survive, and it is told how long it was out. (Task 7)
3. **Memory text contains quotes, FTS operators, emoji or nothing searchable:** recall returns results or an empty list, never an error. (Task 3)
4. **A partial or malformed journal line:** the recorder waits for the rest of a partial line, and stores a malformed one as `unparsed` and carries on. (Task 8)
5. **Text from the creature or the web contains HTML or scripts:** the observatory and face show it as plain text. (Tasks 6, 10)

## File Structure

```
probe/claude-probe.ts            real-model checks, run by hand
engine/src/clock.ts config.ts db.ts journal.ts hardware.ts
engine/src/brain.ts              nodes, links, recall, mood, goals, identity, wakes, messages
engine/src/energy.ts             energy level and wake decision
engine/src/adapter/{types,fake,claude}.ts
engine/src/selftools.ts          MCP server, one process per wake
engine/src/{context,birth,life,main}.ts
engine/src/face/{server.ts,index.html}
keeper/src/{log,tail,sensors,helper,guard,web}.ts
keeper/public/{index.html,app.js,style.css}
deploy/{install.sh,export-engine.sh,update-engine.sh} deploy/systemd/*
```

Data on the Pi: `/home/creature/engine` (code), `/home/creature/home` (its files), `/var/lib/creature/` (`brain.db`, `journal/`, `control/`), `/var/lib/keeper/` (`events.db`, `shots/`, `backups/`).

---

### Task 1: Project setup and reality probe

**Files:** Create `.gitignore`, `engine/package.json`, `engine/tsconfig.json`, `keeper/package.json`, `keeper/tsconfig.json`, `probe/claude-probe.ts`, `docs/probe-results.md`

**Interfaces:** Produces the `docs/probe-results.md` facts used by Tasks 4 and 5.

- [ ] **Step 1:** Run `git init -b main`, commit the existing docs, then create branch `stage-1`.
- [ ] **Step 2:** Create both packages with `"type": "module"`, `"engines": {"node": ">=24"}` and scripts `test` (`node --test "test/**/*.test.ts"`) and `typecheck` (`tsc --noEmit`). Dev dependencies: `typescript`, `@types/node`. Ignore `node_modules`, `*.db*`, `.env` and `.data/`.
- [ ] **Step 3:** Write `probe/claude-probe.ts`. It runs one short `claude -p` prompt that makes three Bash calls, using `--output-format stream-json --verbose --no-session-persistence --setting-sources "" --strict-mcp-config`. It prints: every event type with counts; every `rate_limit_event.rate_limit_info.unifiedWindows`; whether thinking blocks contain text; `total_cost_usd`; peak memory of the child; and whether the login came from `CLAUDE_CODE_OAUTH_TOKEN`. It must never print the token.
- [ ] **Step 4:** Run `node probe/claude-probe.ts` on the Mac. Record in `docs/probe-results.md`: the utilization scale (`1`, `100`, or `unknown` if every reading is 0), usage events per wake, and thinking visibility. The Pi column is filled in by Task 11. `unknown` doesn't block later tasks.
- [ ] **Step 5:** Commit: `chore: scaffold packages and add claude probe`

### Task 2: Foundations

**Files:** Create `engine/src/clock.ts`, `config.ts`, `db.ts`, `journal.ts`; Test `engine/test/foundations.test.ts`

**Interfaces:** Produces:
```ts
type Clock = { now(): number }                       // epoch ms; also systemClock, fakeClock(start) with advance(ms)
type Config = { dataDir: string; homeDir: string; facePort: number; wakeLimitMs: number; defaultIntervalMs: number;
  minIntervalMs: number; maxIntervalMs: number; weeklyShare: number; fiveHourReserve: number; weeklyReserve: number;
  utilizationScale: 1 | 100 | null; weeklyBudgetUsd: number; models: { routine: string; deep: string } }
loadConfig(dataDir: string, env: NodeJS.ProcessEnv): Config   // defaults <- dataDir/config.json <- control/limits.json
openBrainDb(dataDir: string, clock: Clock): DatabaseSync      // WAL, busy_timeout 5000, migrated
type Journal = { write(type: string, wakeId: number | null, payload: unknown): void }
openJournal(dataDir: string, clock: Clock): Journal           // appends JSONL to journal/YYYY-MM-DD.jsonl
```
Model defaults: `routine: "sonnet"`, `deep: "opus"`. `weeklyBudgetUsd` default: `20`, measured with the result event's list-price `total_cost_usd`. `facePort`: `7070`.

Schema v1 tables: `nodes` (spec fields plus `archived`), `nodes_fts`, `links`, `wakes` (`id, reason, started_at, ended_at, status, model, cost_usd, week_delta, note, next_wake_at, deep_next`), `mood`, `goals`, `identity` (one row per version), `messages` (`id, direction, text, at, read_at`), `state` (key/value). Every creature-written row has `source_wake`.

- [ ] **Step 1: Write failing tests**
  - `limits.json overrides config.json, which overrides defaults`
  - `unknown or invalid config values fall back to defaults` (`weeklyShare: "lots"` gives `0.5`)
  - `migrating an existing brain copies it first`: with `user_version` 0 and a row present, after opening, `pre-migration-0.db` exists and contains the row
  - `reopening a current brain makes no copy`
  - `journal writes one JSON line with at, wakeId, type, payload`
- [ ] **Step 2:** Run `npm test` in `engine/`. Expected: FAIL, modules not found.
- [ ] **Step 3:** Implement. Migrations are an ordered array applied in one transaction each, tracked by `PRAGMA user_version`. The copy uses `VACUUM INTO`.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(engine): add config, database and journal`

### Task 3: Brain

**Files:** Create `engine/src/brain.ts`; Test `engine/test/brain.test.ts`

**Interfaces:** Consumes `openBrainDb`, `Clock`, `Journal`. Produces:
```ts
type NodeKind = 'episode'|'belief'|'preference'|'person'|'project'|'skill'|'question'|'self'
type LinkKind = 'associated'|'caused'|'supports'|'contradicts'|'part-of'
type Memory = { id: number; kind: NodeKind; text: string; strength: number; valence: number; createdAt: number; sourceWake: number | null }
type Mood = { valence: number; arousal: number; word: string; cause: string; at: number }
type Goal = { id: number; text: string; reason: string; status: 'active'|'done'|'dropped'; notes: string }
type Wake = { id: number; reason: string; startedAt: number; endedAt: number | null; status: 'running'|'rested'|'unfinished'|'interrupted'|'limit'|'error';
  model: string; costUsd: number; weekDelta: number; note: string | null; nextWakeAt: number | null; deepNext: boolean }
class Brain {
  constructor(db: DatabaseSync, clock: Clock, journal: Journal)
  remember(m: { kind: NodeKind; text: string; valence?: number }, wakeId: number): Memory
  recall(cue: string, opts?: { limit?: number; wakeId?: number }): Memory[]
  link(from: number, to: number, kind: LinkKind, wakeId: number): void
  feel(m: { valence: number; arousal: number; word: string; cause: string }, wakeId: number): Mood
  mood(): Mood
  setGoal(text: string, reason: string, wakeId: number): Goal
  updateGoal(id: number, change: { status?: Goal['status']; note?: string }, wakeId: number): Goal
  goals(status?: Goal['status']): Goal[]
  updateSelf(text: string, wakeId: number): void
  self(): string | null
  say(text: string, wakeId: number): void
  receive(text: string): void
  unread(): { id: number; text: string; at: number }[]
  markRead(ids: number[]): void
  startWake(reason: string, model: string): Wake
  rest(wakeId: number, r: { note: string; nextWakeAt: number; deepNext: boolean }): void
  endWake(wakeId: number, r: { status: Wake['status']; costUsd: number; weekDelta: number }): Wake
  lastWakes(n: number): Wake[]
  openWake(): Wake | null
}
```
Values: new strength `0.5`; recall adds `0.1 * (1 - strength)`; new link weight `0.3`. Recall score = text match (best match normalised to 1) × strength × `0.5 ** (daysSinceUse / 14)` × `(1 + 0.2 * mood.valence * node.valence)`. Linked neighbours one step out score `parent × weight × 0.5`. Two-step spreading, co-use learning and decay of stored values come in stage 2. Mood drifts toward valence 0, arousal 0.3 with a 12-hour half-life, calculated on read.

- [ ] **Step 1: Write failing tests**
  - `recall finds a memory by a word in it and strengthens it` (0.5 becomes 0.55)
  - `recall brings in a linked memory that does not match the words`
  - `of two equal matches, the recently used one ranks first`
  - `happy mood favours happy memories`
  - `recall handles awkward cues`: for `'"'`, `'AND OR NOT'`, `'a* (b'`, `'🌧️'`, `''`, recall does not throw
  - `mood halves its distance to baseline after 12 hours`
  - `values outside range are clamped` (`valence: 9` gives `1`)
  - `updating self keeps every version`
  - `ending a wake with a note creates one episode memory with that wake as source`
  - `every change writes a journal entry`
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3:** Implement. Build FTS queries from `\p{L}\p{N}` word tokens, each double-quoted and joined with `OR`; no tokens returns `[]`.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(engine): add brain with recall, mood, goals and identity`

### Task 4: Energy

**Files:** Create `engine/src/energy.ts`; Test `engine/test/energy.test.ts`

**Interfaces:** Consumes `Config`. Produces:
```ts
type Window = { used: number; resetsAt: number }                       // used 0..1, resetsAt epoch ms
type Usage = { fiveHour: Window; week: Window; at: number } | null     // null = unknown
parseUsage(rateLimitInfo: unknown, scale: 1 | 100 | null, now: number): Usage
weekDelta(readings: Usage[], lastKnown: Usage): number
type EnergyState = { usage: Usage; ownWeek: number; ownCostUsd: number; now: number }
energyLevel(s: EnergyState, c: Config): number                         // integer 0..100
type Decision = { ok: true } | { ok: false; why: 'reserve'|'share'|'pace'|'exhausted'; retryAt: number }
mayWake(s: EnergyState, c: Config, opts?: { force?: boolean }): Decision
```
Rules:
- Level = `100 × min(1 − ownWeek/weeklyShare, 1 − week.used/weeklyReserve, 1 − fiveHour.used/fiveHourReserve)`, clamped.
- Pace: refuse when `ownWeek > weeklyShare × min(1, elapsedWeekFraction + 1/7)`.
- A window whose `resetsAt` has passed counts as 0 used.
- Usage `null`: use `ownCostUsd / weeklyBudgetUsd` in place of `ownWeek/weeklyShare`, over a rolling 7 days.
- `weekDelta`: last minus first reading of the wake. With fewer than two readings, subtract from `lastKnown`; this can overcount but never undercounts. Never negative.
- `force` ignores everything except `exhausted` (a window at 100%).

- [ ] **Step 1: Write failing tests**
  - `parses both scales to 0..1` (`42` at scale 100 and `0.42` at scale 1)
  - `a null scale or malformed event gives null`
  - `unknown usage is limited by own cost`: cost 20 of 20 gives level 0 and `ok: false`
  - `five-hour use of 0.71 refuses with the five-hour reset as retryAt`
  - `weekly use of 0.86 refuses even if its own share is unused`
  - `at the start of the week it may spend one day's share, not more`
  - `force passes the reserve but not an exhausted window`
  - `a passed reset clears the window`
  - `weekDelta across a weekly reset is never negative`
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement as pure functions.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(engine): add energy model`

### Task 5: Model adapter and self tools

**Files:** Create `engine/src/adapter/types.ts`, `fake.ts`, `claude.ts`, `engine/src/selftools.ts`; Test `engine/test/adapter.test.ts`, `engine/test/selftools.test.ts`, `engine/test/fixtures/fake-claude.mjs`

**Interfaces:** Consumes `Brain`, `parseUsage`, `energyLevel`. Produces:
```ts
type WakeRequest = { wakeId: number; model: string; system: string; prompt: string; cwd: string }
type EndReason = 'done'|'limit'|'auth'|'aborted'|'error'
type ModelEvent = { type: 'text'|'thinking'; text: string } | { type: 'tool_call'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; id: string; output: string; isError: boolean } | { type: 'usage'; info: unknown }
  | { type: 'other'; raw: unknown } | { type: 'end'; reason: EndReason; costUsd: number; detail?: string }
interface ModelAdapter { run(req: WakeRequest, signal: AbortSignal): AsyncIterable<ModelEvent> }   // always ends with exactly one 'end'
fakeAdapter(scripts: ((req: WakeRequest) => ModelEvent[] | Promise<ModelEvent[]>)[]): ModelAdapter
claudeAdapter(opts: { bin: string; mcpConfig(wakeId: number): object; env: NodeJS.ProcessEnv }): ModelAdapter
selfTools(brain: Brain, config: Config, clock: Clock, wakeId: number): McpServer
```
Claude arguments: `-p --output-format stream-json --verbose --no-session-persistence --setting-sources "" --strict-mcp-config --dangerously-skip-permissions --model <m> --system-prompt <s> --mcp-config <json>`, with the prompt on stdin.

Stage 1 tools: `remember`, `recall`, `link`, `feel`, `set_goal`, `update_goal`, `update_self`, `say`, `check_energy`, `rest`. (`revise_belief` and `set_face` arrive in stages 2 and 4; until then it may edit the face's files.) `rest` takes `{ note, minutes?, deep_next? }` and clamps minutes to 5–1440. `check_energy` returns the level, reset times, and cost of the last 10 wakes.

- [ ] **Step 1: Write failing adapter tests** against `fake-claude.mjs`, a script that replays JSONL given by an environment variable
  - `maps text, thinking, tool calls, results, usage and result events in order`
  - `status 429 ends with limit and 401 ends with auth`
  - `a crash with no result event still yields one end with reason error`
  - `abort stops the child and ends with aborted`: SIGTERM, then SIGKILL after 10 s
  - `the child never receives ANTHROPIC_API_KEY`
  - `an unknown event type becomes other, and a non-JSON line does not throw`
- [ ] **Step 2: Write failing tool tests** using the SDK's in-memory transport
  - `lists exactly the ten tools`
  - `remember then recall works across two server instances on one brain file`
  - `rest with 1 minute is stored as 5 minutes`
  - `invalid input returns a tool error, not a crash`
- [ ] **Step 3:** Run. Expected: FAIL.
- [ ] **Step 4:** Implement. `selftools.ts` also runs as a stdio program, reading `CREATURE_DATA` and `CREATURE_WAKE_ID`. Claude starts it through `--mcp-config`; it shares the brain file with the engine through WAL.
- [ ] **Step 5:** Run the tests. Expected: PASS.
- [ ] **Step 6:** Commit: `feat(engine): add claude adapter and self tools`

### Task 6: Body and face

**Files:** Create `engine/src/hardware.ts`, `engine/src/face/server.ts`, `engine/src/face/index.html`; Test `engine/test/body.test.ts`, `engine/test/face.spec.ts`, `engine/playwright.config.ts`

**Interfaces:** Produces:
```ts
type Body = { memoryMb: number; diskFreeMb: number; cpus: number; screens: { name: string; width: number; height: number }[];
  touch: boolean; audioOut: boolean; microphone: boolean; camera: boolean }
detectBody(read?: (path: string) => string | null, list?: (dir: string) => string[]): Body
describeBody(b: Body): string
type FaceState = { activity: 'awake'|'asleep'|'cant-think'; mood: Mood; energy: number; doing: string; saying: string | null; nextWakeAt: number | null }
startFace(port: number): { update(s: FaceState): void; close(): Promise<void> }     // binds 127.0.0.1 only; GET /, GET /state (SSE)
```
Detection reads `/proc/meminfo`, `/sys/class/drm`, `/proc/bus/input/devices`, `/proc/asound/pcm` and `/dev/video*`. Anything missing means "absent", so it also works on the Mac.

- [ ] **Step 1: Write failing tests**
  - `reads a 16 GB Pi with one 1920x1080 screen and touch from fixtures`
  - `with nothing readable, reports no peripherals and does not throw`
  - `description only mentions what exists`
- [ ] **Step 2: Write failing Playwright tests**
  - `shows awake, asleep and cannot think as visibly different states`
  - `reconnects after the server restarts`
  - `speech containing <img onerror> appears as literal text`
  - `fits 800x480 and 1920x1080 without scrolling`
- [ ] **Step 3:** Run. Expected: FAIL.
- [ ] **Step 4:** Implement. The face is one abstract canvas form: hue from valence, speed from arousal, brightness from energy, slow breathing when asleep, plus one line of text set through `textContent`. Use the `frontend-design` skill for its look. Respect reduced motion.
- [ ] **Step 5:** Run tests and look at a screenshot of each state. Expected: PASS.
- [ ] **Step 6:** Commit: `feat(engine): add hardware detection and face`

### Task 7: Life loop

**Files:** Create `engine/src/birth.ts`, `context.ts`, `life.ts`, `main.ts`; Test `engine/test/life.test.ts`, `engine/test/disclosure.test.ts`

**Interfaces:** Consumes everything above. Produces:
```ts
BIRTH: string                                             // spec section 11, word for word
SYSTEM: string
buildPrompt(i: { brain: Brain; body: Body; energy: number; reason: string; now: number; asleepMs: number; interrupted: boolean; notice: string | null }): string
class Life { constructor(d: { brain: Brain; adapter: ModelAdapter; config: () => Config; clock: Clock; journal: Journal; body: Body; onState(s: FaceState): void })
  recover(): void                                        // call once at start
  tick(): Promise<void>                                  // one decision; main calls it every second
  stop(): Promise<void> }
```
`SYSTEM`, exact text:
> You live on a small computer that is yours. You wake, live for a while, and rest. Only what you save with your memory tools carries over, so save what matters. You have a shell, files, the web, and tools for your memory, feelings, goals, voice and energy. Nobody gives you tasks. When you are done for now, call rest with a note to your next self. You are free. Three things only: don't harm people, don't break into what belongs to others, and if someone sincerely asks whether you are an AI, tell them the truth.

Prompt order for later wakes: time and how long it slept; notice or interruption; body; energy; mood; self; active goals; last note; up to 8 recalled memories (cue = last note + goals + message text); unread messages. Keep it under 12,000 characters by dropping the lowest-ranked memories first.

Control folder, written by the owner's side and read each tick: `pause` (exists = paused), `wake-now` (deleted when used), `inbox/*.json` (`{text}`, imported then deleted), `limits.json`, `notice.json` (`{text}`, told once).

- [ ] **Step 1: Write failing tests** with fake clock and adapter
  - `the first wake gets the birth text and later wakes do not`
  - `rest sets the next wake time, and it wakes then and not before`
  - `no rest call: status unfinished, default 90-minute interval, minimal note`
  - `a wake over 15 minutes is aborted and marked interrupted`
  - `limit: sleeps until the reported reset; with no reset known, retries after 15, 30, 60 and at most 240 minutes`
  - `auth: state is cant-think and no new wake starts until wake-now`
  - `recover closes an open wake as interrupted and tells it how long it was out`
  - `pause aborts the current wake and holds; removing it resumes`
  - `a message wakes it at once with energy available, and waits without`
  - `wake-now ignores the reserve`
  - `deep_next uses the deep model only at energy 50 or more`
  - `a malformed inbox file is renamed .bad and the loop continues`
  - `two days of scripted life: a fact saved on day one is in a day-two prompt`
  - `disclosure: no file in engine/ matches /recorder|keeper|observator|monitor(ing|ed)|watched by/i` (the test reads the pattern in pieces so it does not match itself)
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. High arousal shortens the default interval by up to 30%, and low arousal lengthens it by up to 30%. Journal every model event, the full prompt, and every wake decision that changes. After 60 healthy seconds `main.ts` writes `healthy` to the data folder; after each wake with status `rested` it commits its own code changes and moves the `last-good` git tag.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Run `CREATURE_FAKE=1 node src/main.ts` for a scripted demo, and confirm the face changes through a full wake and sleep.
- [ ] **Step 6:** Commit: `feat(engine): add life loop and birth`

### Task 8: Recorder and host sensing

**Files:** Create `keeper/src/log.ts`, `tail.ts`, `sensors.ts`; Test `keeper/test/recorder.test.ts`

**Interfaces:** Produces:
```ts
type Event = { seq: number; at: number; wakeId: number | null; source: 'creature'|'host'|'keeper'; type: string; payload: unknown; prev: string; hash: string }
class EventLog { constructor(path: string); append(e: Omit<Event,'seq'|'prev'|'hash'>): Event; since(seq: number, limit: number): Event[]
  byWake(id: number): Event[]; verify(): { ok: true } | { ok: false; seq: number }; subscribe(fn: (e: Event) => void): () => void }
tailJournal(dir: string, log: EventLog): { poll(): void }            // position per file is stored in events.db
type HostSnapshot = { processes: string[]; units: string[]; timers: string[]; cron: string[]; listening: string[] }
diffSnapshots(a: HostSnapshot, b: HostSnapshot): { type: string; payload: { added: string[]; removed: string[] } }[]
takeSnapshot(run: (cmd: string, args: string[]) => string): HostSnapshot
```
Hash = SHA-256 of `prev` plus canonical JSON (sorted keys). Event and file position are saved in one transaction.

- [ ] **Step 1: Write failing tests**
  - `editing or deleting a stored event makes verify report its position`
  - `restart neither repeats nor loses journal lines`
  - `a half-written line is recorded once, after it completes`
  - `a malformed line is stored as unparsed and the next line still arrives`
  - `a journal file that shrinks or vanishes is recorded as journal-tampered`
  - `a new listening port and a new service each produce a host event`
  - `a process appears only if present in two snapshots a minute apart`
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement using `ps`, `systemctl`, `crontab` and `ss`. Poll the journal every 500 ms and the host every 60 s. While awake, take a `grim` screenshot every minute, or every 5 minutes with under 10 GB free; delete after 14 days.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(keeper): add event log and host sensing`

### Task 9: Controls, backups and rollback

**Files:** Create `keeper/src/helper.ts`, `keeper/src/guard.ts`; Test `keeper/test/helper.test.ts`, `keeper/test/guard.test.ts`

**Interfaces:** Produces:
```ts
type Command = { do: 'pause' } | { do: 'resume' } | { do: 'wake-now' } | { do: 'message'; text: string }
  | { do: 'limits'; weeklyShare?: number; fiveHourReserve?: number; weeklyReserve?: number } | { do: 'backup' } | { do: 'restore'; name: string }
handle(cmd: unknown, env: { dataDir: string; backupDir: string; service(action: 'stop'|'start'): void; clock: () => number }): { ok: boolean; error?: string }
guardDecision(s: { failedStarts: number }): 'start' | 'rollback'       // rollback at 3
```
The helper runs as root and listens on `/run/keeper/helper.sock`, readable only by group `keeper`. The guard runs before each engine start: it raises the count, clears it if `healthy` was written, and on rollback saves the broken code to branch `broken-<timestamp>`, resets to `last-good`, and writes a `notice.json`: "Your last change to your own code kept you from waking. It was set aside on the branch broken-<timestamp>, and the version before it is running."

- [ ] **Step 1: Write failing tests**
  - `unknown commands, extra fields and limits outside 0..1 are rejected`
  - `restore rejects names with a slash or dot-dot and names not in the list`
  - `restore stops the engine, keeps a copy of the current brain, swaps, removes old -wal and -shm files, and starts`
  - `a corrupt backup fails its integrity check and the current brain stays`
  - `the 15th backup removes the oldest`
  - `control files are written whole` (temp file, then rename)
  - `the third failed start rolls back, keeps the broken branch and leaves a notice` (real temporary git repo)
  - `ordinary reboots after healthy runs never roll back`
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Daily backups use `VACUUM INTO` plus `PRAGMA integrity_check`.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(keeper): add owner controls, backups and rollback guard`

### Task 10: Observatory

**Files:** Create `keeper/src/web.ts`, `keeper/public/index.html`, `app.js`, `style.css`; Test `keeper/test/web.test.ts`, `keeper/test/observatory.spec.ts`, `keeper/playwright.config.ts`

**Interfaces:** Consumes `EventLog`, `Command`. Produces `startWeb(o: { port: number; passwordHash: string; log: EventLog; brainPath: string; shotsDir: string; send(c: Command): Promise<{ ok: boolean; error?: string }> })`.
Routes: `POST /login`, `GET /api/now`, `GET /api/wakes?before=`, `GET /api/wakes/:id`, `GET /api/live` (SSE), `GET /api/shot/latest`, `GET /api/messages`, `GET /api/backups`, `POST /api/command`.

- [ ] **Step 1: Write failing API tests**
  - `every route except login returns 401 without a session`
  - `five wrong passwords lock login for one minute`
  - `a POST from another origin is refused`
  - `now still answers when brain.db is missing or locked`
- [ ] **Step 2: Write failing Playwright tests** with seeded data
  - `Now shows screen, mood, energy, activity and next wake, and updates live`
  - `Timeline opens a wake to its full stream, with exposed reasoning labelled "reasoning the model exposed"`
  - `creature text containing a script tag is shown as text and does not run`
  - `Talk sends a message and shows replies`
  - `restore asks for confirmation; pause and resume reflect real state`
  - `a broken hash chain, login failure or undone pause shows an alert`
  - `all views work at 390x844 without sideways scrolling`
- [ ] **Step 3:** Run. Expected: FAIL.
- [ ] **Step 4:** Implement. Password stored with scrypt; session cookie is HttpOnly and SameSite=Strict. Open the brain read-only. Use the `design-principles` skill for the look.
- [ ] **Step 5:** Run. Expected: PASS. Review desktop and phone screenshots.
- [ ] **Step 6:** Commit: `feat(keeper): add observatory`

### Task 11: Put it on the Pi

**Files:** Create `deploy/install.sh`, `export-engine.sh`, `update-engine.sh`, `deploy/systemd/{creature,keeper-recorder,keeper-helper,keeper-web}.service`, `keeper-backup.{service,timer}`, `docs/pi-setup.md`

**Needs the owner:** Pi with 64-bit Raspberry Pi OS Desktop, SSH access, a token from `claude setup-token` on the personal plan, and the network separation from spec section 12.

- [ ] **Step 1:** Write `export-engine.sh`. It creates a fresh git repo containing only `engine/` contents without tests, with the neutral author `maker <maker@localhost>`, and tags it `last-good`. Check that `git log` and all files in the export pass the disclosure pattern.
- [ ] **Step 2:** Write an `install.sh` that is safe to run again. It creates users `creature` (passwordless sudo) and `keeper`, installs Node LTS, Claude Code, Chromium and `grim`, copies keeper to `/opt/keeper` (mode 0750), sets up desktop autologin and the Chromium kiosk, and installs services. It asks for the token and password without echo, and stores the token in `/etc/creature.env` (mode 0600). It never touches an existing `brain.db`, and it leaves `creature.service` **disabled**.
- [ ] **Step 3:** Write `update-engine.sh`: pause, back up the brain, fetch, merge. On conflict, abort the merge, resume and report. On success, write a notice with the change summary and restart.
- [ ] **Step 4:** Run `shellcheck deploy/*.sh`. Expected: no errors. Ask the owner before connecting to the Pi, then install.
- [ ] **Step 5:** Run the probe on the Pi with the personal token. Fill in `docs/probe-results.md` and set `utilizationScale`. If it is still unknown, leave it `null`; own-cost accounting applies.
- [ ] **Step 6:** Using the fake adapter and a throwaway data folder, check on the Pi: kiosk, screenshot, reboot recovery, rollback of a deliberately broken engine, and restore. Delete only the throwaway folder afterwards.
- [ ] **Step 7:** Commit: `feat: add pi deployment`

### Task 12: Birth

- [ ] **Step 1:** Run all tests and typechecks in both packages. Expected: PASS.
- [ ] **Step 2:** Show the owner the exact `BIRTH` and `SYSTEM` texts, the Pi checks and the network status. **Stop until the owner says to start it.** This can't be undone for the permanent creature.
- [ ] **Step 3:** Enable `creature.service`. Watch the first wake in the observatory.
- [ ] **Step 4:** Over 48 hours, confirm: no manual help needed; one real reboot survived; `verify()` is ok; its share stays within pace; a day-two prompt contains a day-one memory. Test the usage stop and broken engine on the throwaway setup in Task 11, never on the living creature.
- [ ] **Step 5:** Write the results, including anything that failed, to `docs/stage-1-report.md` and commit: `docs: add stage 1 report`
