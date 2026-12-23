# Models, Part 1: Any Local Model Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A creature can be born on, or moved to, a model served by Ollama or any OpenAI-compatible address, chosen on a new Models page.

**Architecture:** The engine gets a second adapter that runs the Pi coding agent and emits the same `ModelEvent`s as the Claude one; which adapter runs is decided at each wake from `control/mind.json`. A new host service, the relay (port 8091), maps a creature's token to its model and forwards the call. The helper owns the model list; the web app shows it.

**Tech Stack:** Node ≥24 TypeScript run directly, node:test, node:http, Playwright, podman, `@earendil-works/pi-coding-agent` 1.11.0.

**Spec:** `docs/superpowers/specs/2026-12-23-models-design.md`. Parts 2 (paid keys and money), 3 (sign-in) and 4 (other machines) get their own plans after this one ships. Do not build them here.

## Global Constraints

- Base: `main` after board v2 is merged. Find code by name; this plan gives no line numbers.
- Pi is pinned at exactly `1.11.0`, with its updates and catalog refresh off.
- No new npm dependency in `engine/` or `keeper/`.
- Nothing a creature can read may contain: owner, keeper, observ, monitor, watch, recorder, sensor, mirror, seen. This covers `engine/`, tool names, env names, `mind.json`, and the relay's responses. "the person who made you" is fine.
- `engine/src/adapter/claude.ts` is not changed. A creature with no `control/mind.json` behaves exactly as today and is told nothing new.
- A subscription login never passes through the relay.
- No secret in a log, a command line, the journal or an API reply. The page may show a key's last four characters.
- UI text is plain English. "Pi", "MCP", "runner", "harness" and "relay" never appear in it.
- Semantic commits, author `gvart <17303517+gvart@users.noreply.github.com>`, no co-author or generated-by lines.
- Every task ends with `npm test` and `npm run typecheck` passing in each package it touched.

## Review Focus

- The local server is off or asleep when a creature wakes: the wake ends as an error, the usual wait applies, and the creature recovers by itself later. (Task 4)
- The model writes a tool call as plain text instead of calling the tool: Test says it can't use tools. (Task 6)
- The owner types `http://host:11434`, with or without `/v1` or a trailing slash: all work. (Task 5)
- A slow model sends nothing for minutes while it loads: the relay does not cut it off. (Task 3)
- A creature moves from Claude to a local model with its weekly Claude share used up: it still wakes. (Task 4)

## Files

| File | Responsibility |
|---|---|
| `engine/src/adapter/pi.ts` | starts Pi, translates its events |
| `engine/src/adapter/pi-extension.ts` | adds notices and messages after a tool call |
| `engine/src/webtools.ts` | tool server with `read_page` |
| `engine/src/mind.ts` | reads and checks `control/mind.json` |
| `keeper/src/models.ts` | the model list, assignments and tokens |
| `keeper/src/relay.ts`, `main-relay.ts` | the relay and its entry point |
| `keeper/src/model-probe.ts` | the Test run |
| `keeper/public/models.js` | the Models page and the add steps |

---

### Task 1: Prove Pi works the way its docs say

The rest of the plan rests on this. Its product is recorded output and a short findings file.

**Files:**
- Create: `engine/test/fixtures/fake-openai.mjs`, `engine/test/fixtures/pi/*.jsonl`, `docs/superpowers/notes/pi-1.11.0.md`

**Interfaces:**
- Produces: `startFakeOpenai(script: Reply[]): Promise<{ url: string; requests: unknown[]; close(): Promise<void> }>` with `Reply = { text?: string; tool?: { name: string; args: object }; status?: number; hangMs?: number }`. It serves `POST /v1/chat/completions` as a stream with a final usage chunk, and `GET /v1/models`.
- Produces: fixtures `text`, `thinking`, `builtin-tools` (bash, write, edit, read), `mcp-tool`, `error-401`, `error-429`, `error-refused`, `aborted`.

The lead already measured the main questions; see `docs/superpowers/notes/pi-1.11.0.md` for the exact flags and config. What is left is turning that into fixtures.

- [ ] **Step 1:** Install Pi 1.11.0 into a scratch folder outside the repo, and write the fake server.
- [ ] **Step 2:** Run real Pi against the fake with the flags and config in the notes. Save its output as the fixtures, with home folders and user names replaced by `/home/creature`.
- [ ] **Step 3:** Find out what is still running after Pi gets SIGTERM during `bash` with `sleep 40`, and what it takes to leave nothing. Add it to the notes.
- [ ] **Step 4:** For Part 2, record which message format Pi uses for its built-in OpenAI and Gemini providers, whether each accepts a `baseUrl`, and whether Claude Code with an API key sends every call to `ANTHROPIC_BASE_URL`. Use fake servers and dummy keys only.
- [ ] **Step 5:** Commit: `test(engine): record what pi 1.11.0 sends and prints`

### Task 2: The Pi adapter

**Files:**
- Create: `engine/src/adapter/pi.ts`, `engine/src/adapter/pi-extension.ts`, `engine/src/webtools.ts`
- Test: `engine/test/pi-adapter.test.ts`, `engine/test/webtools.test.ts`

**Interfaces:**
- Consumes: Task 1's fixtures, fake server and flags; `deliver` and `nudge` from `engine/src/nudge.ts`.
- Produces: `piAdapter(opts: { bin: string; url: string; token: string; contextWindow(): number; mcpServers(wakeId: number): Record<string, object>; wakeEndFile: string; env: NodeJS.ProcessEnv }): ModelAdapter`
- Produces: `translatePi(ev: Record<string, unknown>): ModelEvent[]`

- [ ] **Step 1: Write the failing tests**, one per fixture, plus:

```ts
test("built-in tools take Claude Code's names and inputs", () => {
  // from fixture builtin-tools
  assert.deepEqual(calls.map((c) => c.name), ["Bash", "Write", "Edit", "Read"]);
  assert.equal(calls[0].input.command, "echo hello && pwd");
  assert.equal(calls[1].input.file_path, "note.txt");
  assert.equal(typeof calls[2].input.new_string, "string");
});
test("a run always ends with exactly one end event");               // every fixture
test("401 is auth, 402 and 429 are limit, a refused connection is error, though Pi exits with 0");
test("abort ends as aborted, and no child process is left");
test("a sleep declares no tools");                                   // fake server's requests
test("the token is not in the child's arguments");
test("a unicode line separator inside a text does not split an event");
test("a waiting message and the near-the-end notice reach the model after a tool call");
test("read_page returns readable text, at most 20 000 characters, and an error for a non-http address");
```

- [ ] **Step 2:** Run `npm test` in `engine/`. Expected: the new tests fail, the module is missing.
- [ ] **Step 3: Implement.** Split output on `\n` only. Tool names other than the four built-in ones pass through unchanged. Write Pi's config to a fresh temporary agent dir per run and remove it after. `costUsd` is 0. The extension calls `deliver` and `nudge`; it holds no text of its own. On abort: SIGTERM, then after 10 seconds stop Pi, kill the process group of each of its descendants, then Pi (notes, "Stopping during `bash`", third row). What an earlier finished call left running stays, as with Claude Code: a creature may start a server on purpose. Also guard the body read in `fake-openai.mjs` against a client that leaves early.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: all pass, including `disclosure.test.ts`.
- [ ] **Step 5:** Commit: `feat(engine): a second way to think, through the pi coding agent`

### Task 3: The model list and the relay

**Files:**
- Create: `keeper/src/models.ts`, `keeper/src/relay.ts`, `keeper/src/main-relay.ts`, `deploy/systemd/keeper-relay.service`
- Modify: `deploy/container/firewall.nft`, `deploy/install.sh`, `deploy/upgrade-host.sh`, `deploy/update-keeper.sh`, `deploy/container/observatory-entry.sh`, `compose.yaml`
- Test: `keeper/test/models.test.ts`, `keeper/test/relay.test.ts`, `keeper/test/deploy-units.test.ts`

**Interfaces:**
- Produces, in `models.ts`:

```ts
export type ModelEntry = {
  id: string; name: string; provider: 'claude' | 'local'
  modelId: string; deepId: string | null
  baseUrl: string | null; keyEnd: string | null // last four characters
  contextWindow: number | null
  test: { at: number; answered: boolean; tools: boolean; error: string | null } | null
}
export function readModels(dir: string): ModelEntry[]
export function saveModel(dir: string, m: ModelEntry): void
export function removeModel(dir: string, id: string): void // throws while a creature uses it
export function assign(dir: string, creature: number, modelId: string): { token: string }
export function unassign(dir: string, creature: number): void // when a creature dies
export function assignmentOf(dir: string, creature: number): string | null
export function byToken(dir: string, token: string): { creature: number; model: ModelEntry } | null
export function tempToken(dir: string, modelId: string): { token: string; end(): void } // for a test run
export function normalUrl(raw: string): string // ends in /v1, no trailing slash
export function keyReader(dir: string): (id: string) => string | null
export const MODELS_DIR = '/etc/creature-models'
```
- Produces: `startRelay(o: { dir: string; port: number; host?: string; keyOf(id: string): string | null }): Promise<{ port: number; close(): Promise<void> }>`

Files: `models.json`, `minds.json` and `keys.json` (`{model id: key}`) in `/etc/creature-models/`, folder 0750, files 0640, all `root:keeper-relay`; in container mode a volume of its own at the same path. Only the helper writes them. The relay runs as its own user `keeper-relay`, in no other group, from its own copy of its code in `/opt/keeper-relay/`. The web process cannot read the folder: it gets the list from the helper (Task 5).

- [ ] **Step 1: Write the failing tests**

```ts
test('forwards a stream unchanged, with the key added and the creature token removed')
test('no token or a wrong one: 401')
test('a model the creature was not given: 403; its deep model is allowed')
test('only POST /v1/chat/completions exists; anything else is 404')
test('a redirect from the server is not followed')
test('a server silent for five minutes is not cut off')            // injected timer
test('a server that cannot be reached: 502 with a plain message')
test('the client leaving cancels the call to the server')
test('no reply of ours holds a forbidden word, an address or a key')
test('a changed assignment applies to the next call without a restart')
test('removeModel refuses while a creature uses it')
```

- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement.** Open tcp 8091 for `10.90.0.0/16` in the firewall, next to 8090. Listen as the board does. Log only the creature id, status and duration.
- [ ] **Step 4:** Run `npm test && npm run typecheck` in `keeper/`. Expected: pass.
- [ ] **Step 5:** Commit: `feat(observatory): saved models, and a relay that reaches them for a creature`

### Task 4: Choosing the mind at each wake

**Files:**
- Create: `engine/src/mind.ts`
- Modify: `engine/src/config.ts`, `engine/src/main.ts`, `engine/src/energy.ts`, `engine/src/life.ts`, `engine/src/context.ts`
- Test: `engine/test/mind.test.ts`, `engine/test/energy.test.ts`, `engine/test/life.test.ts`, `engine/test/context.test.ts`

**Interfaces:**
- Consumes: `piAdapter` (Task 2). Env `MIND_URL` and `MIND_TOKEN`, set by Task 5.
- Produces, the content of `control/mind.json`:

```ts
export type Mind = {
  via: "claude" | "relay"
  name: string // what the creature is told, such as "Claude Opus" or "qwen3:8b"
  model: string; deep: string | null
  contextWindow: number | null
  limit: { kind: "usage" } | { kind: "time"; minutesPerDay: number }
}
export function readMind(dataDir: string): Mind | null // null when missing or not valid
```
- Produces: `mindLine(mind: Mind, before: string | null): string`

- [ ] **Step 1: Write the failing tests**

```ts
test("no mind.json: same adapter, models, limits and prompt as before")
test("a new mind.json is used by the next wake, not the running one")
test("time limit: 60 of 60 minutes used today refuses with why 'quota' until local midnight")
test("time limit: reached during a wake, the wake is told it is ending, then ends")
test("time limit: wake-now and the last wake of a life still run")
test("a used-up Claude week does not stop a creature on a time limit")
test("energy on a time limit is the share of today's minutes left")
test("the first wake names the mind; later wakes do not repeat it")
test("after a change: 'You now think with qwen3:8b. Before, it was Claude Opus.'")
test("a server that is down: the wake ends as error, and a later wake succeeds")
test("pi adapter: a reader that pauses 1.5 s after the first event still gets every event and ends as done")
```

- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement.** In `main.ts`, wrap both adapters in one whose `run` calls `readMind` each time. `mayWake` and `energyLevel` choose their rule from `limit.kind`; the day is the creature's own time zone and counts wakes and sleeps. The first line reads `You think with <name>.` Keep the last told name in brain state `mindTold`. A null `contextWindow` counts as 32,000. The environment given to Pi has no `BOARD_*`, `ANTHROPIC_*` or `CLAUDE_*` variable.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: pass.
- [ ] **Step 5:** Commit: `feat(engine): the mind is chosen at each wake, with a limit that fits it`

### Task 5: Helper and web API

**Files:**
- Modify: `keeper/src/helper.ts`, `keeper/src/main-helper.ts`, `keeper/src/steward.ts`, `keeper/src/container.ts`, `keeper/src/web.ts`, `keeper/src/lifecycle.ts`
- Test: `keeper/test/web-models.test.ts`, `keeper/test/helper.test.ts`, `keeper/test/container.test.ts`

**Interfaces:**
- Consumes: Task 3's functions; the `Mind` shape of Task 4, copied with a test that checks both agree, as `settings.ts` does.
- Produces:

| Call | Body | Answer |
|---|---|---|
| `GET /api/models` | – | `{ models: (ModelEntry & { usedBy: { id, name }[] })[] }` |
| `POST /api/models` | `{ name, provider, modelId, deepId?, baseUrl?, key?, contextWindow? }` | the entry |
| `PATCH /api/models/:id` | any of those | the entry |
| `DELETE /api/models/:id` | – | 409 while in use |
| `POST /api/models/look` | `{ baseUrl, key? }` | `{ models: { id, contextWindow: number \| null }[] }` |
| `PUT /api/creature/model` (also under `/api/c/:id`) | `{ model, limit }` | `{ ok }` |

`creature-new` takes an optional `model` and `limit`.

- [ ] **Step 1: Write the failing tests**

```ts
test('host:11434, host:11434/, host:11434/v1 and host:11434/v1/ are one address')
test('a key is stored in the secret file and never returned; the entry shows its last four characters')
test('look lists what the server has; unreachable gives a plain reason')
test('giving a model writes mind.json and the token, and does not restart a running creature that has a token')
test('a model whose test failed on tools cannot be given: 409 with the reason')
test('a birth with a model: the first wake uses it')
test('Claude on a creature that is already connected shows as a model used by it, with no mind.json written')
test('every new route needs the login and the same-origin check the others have')
```

- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement.** `MIND_URL` and `MIND_TOKEN` go into the creature's env file once, at birth or at the helper's start, the way `boardEnv` does it. A creature that has no token yet gets it only while asleep.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: pass.
- [ ] **Step 5:** Commit: `feat(observatory): add, look up and give models`

### Task 6: Test a model for real

**Files:**
- Create: `keeper/src/model-probe.ts`
- Modify: `keeper/src/main-helper.ts`, `keeper/src/web.ts`, `deploy/container/Containerfile`, `deploy/container/Observatory.Containerfile`, `deploy/install.sh`, `deploy/upgrade-host.sh`
- Test: `keeper/test/model-probe.test.ts`

**Interfaces:**
- Produces: `probe(m: ModelEntry, o: { bin: string; relayUrl: string; token: string; timeoutMs: number }): Promise<NonNullable<ModelEntry['test']>>` and `POST /api/models/:id/test`, which returns the entry.

- [ ] **Step 1: Write the failing tests**, with the fake server from Task 1:

```ts
test('calls the tool and returns its word: answered and tools are true')
test('writes the tool call as text: tools is false')
test('guesses a word without calling the tool: tools is false')
test('wrong key, unknown model, unreachable, too slow: each has its own plain sentence')
test('its token stops working when the test ends')
```

- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement.** Run Pi through the relay as an unprivileged user in an empty temporary home, with one test tool that returns a random word. Time limit 180 seconds, since a local model may have to load first. One test at a time. After an Ollama run, store the context size it really serves, from `GET /api/ps` on the same host: it can be smaller than what the model could do. Under 64,000 tokens the entry carries a warning; under 16,000 it cannot be given to a creature. Install Pi `1.11.0` on the host and in both images.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: pass.
- [ ] **Step 5:** Commit: `feat(observatory): test a model with a real run`

### Task 7: The Models page and "Which mind?"

**Files:**
- Create: `keeper/public/models.js`, `keeper/test/models.spec.ts`
- Modify: `keeper/public/index.html`, `app.js`, `app.css`, `life.js`, `settings.js`, `claude.js`, and `web.ts`'s list of scripts

**Interfaces:**
- Consumes: Task 5's and 6's routes.
- Produces: `addModel(el: HTMLElement, onDone: (m: ModelEntry) => void)`, one component used by the page, the nursery and first-run setup.

Follow the spec's page sketch and the existing design language. "Who makes it?" shows Claude and On my own computer, plus Other. OpenAI, Gemini and OpenRouter are left out until Part 2, not shown as disabled.

- [ ] **Step 1: Write the failing Playwright tests**, at 1440 and 390 px wide:

```ts
test('add a local model: address, pick from the list, test, name, saved')
test('a model that cannot use tools is saved with a warning and cannot be picked in the nursery')
test('nursery: one ready model is preselected; "Add a new one" returns to the same step with it picked')
test('settings: change a creature\'s model, set awake minutes per day, "from its next wake"')
test('a creature on a time limit shows awake time today, not percent of Claude')
test('the model\'s name is on each creature card')
test('delete is refused while in use, and says who uses it')
test('no page text contains Pi, MCP, runner, harness or relay')
```

- [ ] **Step 2:** Run `npm run test:ui`. Expected: the new tests fail.
- [ ] **Step 3: Implement**, then look at screenshots of each new screen at both widths.
- [ ] **Step 4:** Run `npm test && npm run typecheck && npm run test:ui`. Expected: 0 failed. Read the summary line; do not pipe it to `tail`.
- [ ] **Step 5:** Commit: `feat(observatory): a models page, and which mind at a birth`

### Task 8: Read Pi creatures the same way, and the docs

**Files:**
- Modify: `keeper/src/saidvsdid.ts`, `keeper/src/origins.ts`, `README.md`, the pi-setup guide in `docs/`
- Test: `keeper/test/saidvsdid.test.ts`, `keeper/test/origins.test.ts`, `keeper/test/thread.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
test('~/.pi/agent/sessions is routine; ~/.pi/agent/extensions and mcp.json are start-up places')
test('a journal made by the Pi adapter gives the same commands, files and thread items as the Claude one')
```

- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement**, and describe local models in the README and the guide.
- [ ] **Step 4:** Run every suite in both packages. Expected: pass.
- [ ] **Step 5:** Commit: `feat(observatory): read every creature the same way, and docs for local models`

### Task 9: Whole-path check and deploy (the lead)

- [ ] **Step 1:** On the Mac, with real Ollama: a new container creature completes a wake that saves a memory and posts on the board, then a full sleep. Keep the journal lines as evidence.
- [ ] **Step 2:** Merge to `main`, check author emails in the range, check the Pi for new commits by Wren and keep them, deploy.
- [ ] **Step 3:** On the Pi: from a creature's network, 8091 answers 401 without a token and the home network is still unreachable.
- [ ] **Step 4:** Wren and Soredia each complete a wake as before, and neither prompt mentions a mind.
