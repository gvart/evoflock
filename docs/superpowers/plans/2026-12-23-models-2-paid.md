# Models, Part 2: Paid Models With Limits That Hold

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A creature can run on a paid model from OpenRouter, OpenAI, Gemini or Claude (API key), and what it spends stays under a daily and a weekly limit.

**Architecture:** The relay from part 1 becomes the cashier. Before it forwards a call it writes down the most that call can cost, and afterwards the real cost. A call that does not fit is refused. The engine asks the relay how much is left, so a wake ends with a goodbye instead of a refusal. The Models page asks for prices and limits and shows what was spent.

**Tech Stack:** as in part 1: Node ≥24 TypeScript run directly, `node:http`, `node:sqlite` (already used by engine and keeper), `node:test`, Playwright, Pi 1.11.0, Claude Code.

**Spec:** `docs/superpowers/specs/2026-12-23-models-design.md`. **Facts about the providers:** `docs/superpowers/notes/providers-2026-12.md`. **What Pi and Claude Code do:** `docs/superpowers/notes/pi-1.11.0.md`. Parts 3 (sign-in) and 4 (other machines) are not built here.

## Decisions

The owner asked the lead to go on alone; on 2026-12-23 the lead took every recommendation below. 1, 2 and 3 change the most.

| # | Question | Recommendation | Cost if wrong |
|---|---|---|---|
| 1 | Where is the count kept? The spec says the observatory; each relay draws an amount from it | **In the relay of this machine.** Part 2 has one machine per model, so the relay is that one place. The count sits behind `Spend`, so part 4 can hand amounts to other relays. Until then a machine added as a host (part 1's host mode) gets no paid models | Part 4 moves one file's data to another process |
| 2 | How much is set aside per call? A safe bound is several times the usual cost, so a day ends early (table below) | **Accept it, and bring the bound down by using the provider's own count of the creature's previous call.** Default memory for a paid model: 64,000 tokens. The page refuses a daily limit under one largest call and suggests one that fits | A looser bound lets spending pass the limit. A tighter memory makes creatures forget sooner within a wake |
| 3 | Claude with an API key: directly, or through the relay? | **Through the relay.** Anthropic documents it, and only this keeps the limit. Comparison in Task 9 | A Claude Code update could change what it sends. The relay then refuses the call, so the creature stops, but does not overspend |
| 4 | OpenAI's and Gemini's own formats, or the older chat format? | **Their own formats.** OpenAI's new models refuse tools on chat; for Gemini on chat, Pi 1.11.0 shows no handling of the signatures its tool calls need. Both are separate tasks: if one fails its trial, that provider goes through OpenRouter for now | One relay format per provider to maintain |
| 5 | Where do prices come from? | **Filled in from a list, confirmed by the owner.** OpenRouter: its live list, plus a hard price cap on every call. OpenAI, Gemini, Claude: the list inside the installed Pi. The two disagree on real models, so no list is used unseen | A price that rises unnoticed makes the count too low. The page shows the date it was checked and asks again after 30 days |
| 6 | When do a day and a week begin? | **At midnight in this machine's zone; the week on Monday.** Easy to say on a page. Not the zone in a creature's own settings: it can write that file, and moving midnight would buy it a second day | Rolling windows are smoother but nobody can say when money comes back |
| 7 | A creature is stopped in the middle of an answer: cut the call off, or let it finish? | **Let it finish, for up to 2 minutes.** Many providers bill it anyway, and the end brings the real cost. Stopping would keep the whole reserve | A few unread answers are paid for, each inside its reserve |
| 8 | How much is held back for the last wake of a creature with a lifespan? | **Enough for one opening call and one goodbye** (about $0.40 on a middle-priced model), at most a quarter of the day's limit | Too little: no last words. Too much: a day of less money for the others |
| 9 | Web search with an own key? The spec puts it in this part | **Leave it out.** It is one more key, one more bill to count, a tool and a page step. Creatures keep `read_page` and the shell | Creatures not on a Claude login search less well until it gets its own small plan |
| 10 | A model whose price nobody knows, and "Other" services saved in part 1? | **They keep a limit in hours, and the page says plainly that their money is not counted.** Adding a price turns counting on | An owner overlooks the sentence |
| 11 | An answer breaks off, or the provider answers with a server error. Was it billed? No provider says | **Count the whole reserve, and pause the model for 10 minutes after two of them in a row**, so an outage does not eat the day. The page shows this amount by itself | Counting nothing could pass the limit. Counting it may waste up to two reserves per try |

### What one call sets aside

Dollars, at the highest price that can apply (cache write, long-prompt rate), answer capped at 16,000 tokens.

| Model | Usual call, 60,000 tokens of memory | Next call of a wake, 60,000 | First call or a new shape, 60,000 | Goodbye call (answer capped at 2,000) |
|---|---|---|---|---|
| Haiku 5.5 | 0.002 | 0.02 | 0.19 | 0.01 |
| GPT-6 Luna | 0.002 | 0.02 | 0.04 | 0.01 |
| Gemini 3.8 Flash, 2027 price | 0.02 | 0.24 | 0.48 | 0.12 |
| GPT-6.1 Terra | 0.01 | 0.18 | 0.38 | 0.09 |
| GPT-6.2 Sol, Sonnet 5.6 | 0.03 | 0.36 | 0.76 | 0.19 |
| Opus 5.6 | 0.05 | 0.71 | 1.52 | 0.38 |
| GPT-6.3 Astra | 0.10 | 1.43 | 3.04 | 0.75 |

"Usual" is 56,000 tokens from the cache, 4,000 new and 1,000 out: our example, not a measurement. The reserve is only held while the call runs. With $2 a day, Sol stops with about $0.36 unspent, and Astra cannot run at all. That is the price of "must not go over"; the page says it when the limit is set. At 120,000 tokens Sol's first call would be $2.64, which is why the memory default is 64,000.

## Global Constraints

Carried over from part 1:
- Pi is pinned at exactly `1.11.0`, updates and catalog refresh off. No new npm dependency in `engine/` or `keeper/`.
- Nothing a creature can read may contain: owner, keeper, observ, monitor, watch, recorder, sensor, mirror, seen. This covers `engine/`, tool and env names, `mind.json`, and every answer of the relay. "the person who made you" is fine.
- `engine/src/adapter/claude.ts` is not changed. A creature with no `control/mind.json`, or on Claude's subscription, behaves exactly as today and is told nothing new.
- A subscription login never passes through the relay.
- No secret in a log, a command line, the journal or an API reply. The page may show a key's last four characters.
- UI text is plain English. "Pi", "MCP", "runner", "harness", "relay", "token" and "API" never appear in it, except "API key", which is what the providers call it. A model's memory (as in part 1) and its price are given in tokens, because the providers' own pages do.
- Semantic commits, author `gvart <17303517+gvart@users.noreply.github.com>`, no co-author or generated-by lines.
- Every task ends with `npm test` and `npm run typecheck` passing in each package it touched, and `npm run test:ui` when the page changed (read its summary line; no `tail`).

New:
- **The relay is the only judge of money.** `mind.json`, the engine and the page may only be stricter. Nothing a creature can write is read to decide what it may spend.
- **When in doubt, it counts more.** No usage: the whole reserve counts. The count cannot be written: the call is refused. Two prices: the higher.
- Only the relay opens the count. Everyone else asks the relay.
- Money is whole nano-dollars inside (`$1 per million tokens` = 1,000 a token), rounded up, and dollars at the edges.
- No test calls a real provider. A real paid call needs the owner's key and yes.

## Review Focus

The five ways this could hurt a person:

1. **A bill over the limit**, because a kind of cost was not counted: thinking, cache writes, long prompts, an image, a search the provider runs itself, a faster tier. (Tasks 2, 4, 7, 8, 9)
2. **A bill over the limit through timing:** several calls at once, a crash between setting aside and settling, a clock that jumps. (Tasks 2, 4)
3. **A key that leaks**, to a creature, the page, a log, or another address. (Tasks 3, 4, 9)
4. **A creature cut off without a goodbye**, or whose last words are lost, because the money ran out first. (Task 5)
5. **A page that lies by being vague:** "left" that is not left, or a limit that does not apply to a key a creature holds itself. (Tasks 6, 9)

## Files

| File | Responsibility |
|---|---|
| `keeper/src/money.ts` | prices, what a call can cost at most, what it did cost. Pure |
| `keeper/src/spend.ts` | the count: set aside, settle, totals, days and weeks |
| `keeper/src/formats.ts` | per format: check a request, cap its answer, find its usage |
| `keeper/src/relay.ts`, `main-relay.ts` | uses the three above |
| `keeper/src/prices.ts` | price lists that fill in the form |
| `keeper/src/models.ts`, `minds.ts` | providers, prices, limits, shares |
| `engine/src/purse.ts` | asks the relay what is left |
| `engine/src/adapter/gateway.ts` | Claude Code with an API-key model |
| `keeper/public/models.js` | providers, prices, limits, what was spent |

`money.ts`, `spend.ts` and `formats.ts` run inside the relay: Task 4 adds them to both copy lists.

The order matters for one reason: after Task 6 everything works with OpenRouter and can be used. Tasks 7, 8 and 9 each add one provider and can be dropped or postponed alone.

---

### Task 1: Prove what the paid formats do

**Files:**
- Create: `engine/test/fixtures/fake-providers.mjs`, `engine/test/fixtures/paid/*.jsonl`
- Modify: `docs/superpowers/notes/pi-1.11.0.md` (new section "Paid formats")

**Interfaces:**
- Produces: `startFakeProvider(kind: 'chat' | 'responses' | 'gemini' | 'messages', script: Reply[]): Promise<{ url: string; requests: { path: string; headers: object; body: any }[]; close(): Promise<void> }>` with `Reply = { text?: string; tool?: { name: string; args: object }; usage?: object | null; status?: number; body?: object; headers?: object; cutAfter?: number; hangMs?: number }`. `usage: null` leaves it out; `cutAfter` breaks the connection after that many events.

Fake servers and dummy keys only, with a proxy that refuses every other address, as in part 1.

- [ ] **Step 1:** Write the fake with streams in the shapes of the provider note.
- [ ] **Step 2: Pi.** A provider named `mind` in `models.json` with `api: "openai-responses"`, then `"google-generative-ai"`, and a made-up model id. Record for each: the path; how `$MIND_TOKEN` is sent; which request fields it sets; whether it runs a **two-turn tool call** and returns the reasoning item or the signature unchanged; what `errorMessage` says for 402 and 503.
- [ ] **Step 3: Claude Code**, flags of `adapter/claude.ts`, with `ANTHROPIC_BASE_URL` and `ANTHROPIC_AUTH_TOKEN`. Record:
  - every model id asked for in a wake, a sleep and a `WebFetch`, with and without `ANTHROPIC_DEFAULT_HAIKU_MODEL`;
  - `max_tokens` with and without `CLAUDE_CODE_MAX_OUTPUT_TOKENS=16000`;
  - cache lifetimes with and without `FORCE_PROMPT_CACHING_5M=1`;
  - tools whose `type` is not a plain one, `speed`, `service_tier`, `inference_geo`;
  - for our own "no money" answer as 402 and as 429 with `x-should-retry: false`: how many tries, and which end reason `claude.ts` gives;
  - whether a refused background call harms the wake.
- [ ] **Step 4: Sizes.** From the requests of part 1 and these: bytes and billed tokens of a wake's first call, of a later one, and of the call that shortens the memory; also one in German and one in Ukrainian. Billed tokens come only from the local Ollama or part 1's notes; say so where there are none. Write the two numbers for `sizes()`.
- [ ] **Step 5: Gate.** Write a line for each of Tasks 7, 8 and 9: go, or no and why. "No" for 7 or 8 means that provider is offered through OpenRouter only. "No" for 9 means Claude keys stay as they are today, and only the sentence on the page changes.
- [ ] **Step 6:** Commit: `test(engine): record what the paid formats send and expect`

### Task 2: The arithmetic and the count

**Files:**
- Create: `keeper/src/money.ts`, `keeper/src/spend.ts`
- Test: `keeper/test/money.test.ts`, `keeper/test/spend.test.ts`

**Interfaces:**

```ts
// money.ts
export type Rate = { input: number; cached: number; write: number; output: number } // dollars per million
export type Price = Rate & { call?: number; over?: Rate & { above: number } }       // call: dollars per call
export type Used = { prompt: number; cached: number; write: number; output: number } // prompt includes cached and write
export const CAP = 16_000, FLOOR = 2_000
export function most(p: Price, inputTokens: number, cap: number): number  // nano-dollars
export function cost(p: Price, u: Used): number                           // nano-dollars
export function capFor(p: Price, inputTokens: number, room: number): number | null // CAP, less, or null under FLOOR
export function sizes(p: Price, window: number, bytesPerToken?: number): { largest: number; opening: number; goodbye: number; hold: number }
export const usd = (nano: number): number

// spend.ts
export type Limits = { day: number; week: number }              // nano-dollars
export type Share = { day: number | null; week: number | null } // nano-dollars
export type Ask = { model: string; creature: number; need: number; total: Limits; share: Share | null; held: Limits }
export type Room = { day: number; week: number; open: number }  // left after everything set aside; open: set aside now
export type Answer = { ok: true; id: number } | { ok: false; why: 'busy' | 'day' | 'week'; whose: 'model' | 'share'; more: number }
export interface Spend {
  reserve(a: Ask): Answer
  settle(id: number, cost: number | null): void                 // null: the reserve is the cost
  release(id: number): void                                     // the call was never made
  room(a: Omit<Ask, 'need'>): Room
  totals(model: string, creature?: number): { day: number; week: number; broken: number } // broken: today's reserves kept without a known cost
  spentSince(creature: number, since: number): number
  close(): void
}
export function openSpend(file: string, o: { zone(): string; now?(): number }): Spend
export function dayStart(now: number, zone: string): number
export function weekStart(now: number, zone: string): number    // Monday
```

**Decisions:**
- `most` uses the highest of `input` and `write`, and the `over` rates once `inputTokens` passes `above`.
- `sizes`: `largest` = `most(bytesPerToken × window, CAP)`, with 6 bytes per token, and 9 for the `responses` format, whose encrypted thoughts are longer (both measured in Task 1); `opening` = `most(80_000, CAP)`; `goodbye` = `most(1.05 × window + 4_000, FLOOR)`; `hold` = `most(80_000, FLOOR) + goodbye`.
- 6, 9 and 80,000 were measured in Task 1 (the largest first call was 62,265 bytes). They only decide what the page suggests and when a wake may start; the limit itself never rests on them. A call whose bound is over the room is refused, however it came about.
- One table, one row per call: `id, at, model, creature, reserved, cost`; `cost` is null while open. What a row counts for is `cost ?? reserved`. Journal mode DELETE, `synchronous=EXTRA`.
- `reserve` checks and inserts in one `BEGIN IMMEDIATE` with no `await` between. `busy` means it would fit once open calls settle; the relay then waits (Task 4).
- A sum takes every row with `at >= start`, **with no upper bound**. A clock that goes back takes the start back with it, so earlier rows still count. Rows written while a clock ran ahead count until their time has passed.
- After a change of zone, the day and the week count from the earlier of the old and the new start until the old one would have ended. The zone last used is kept in the file.
- A call belongs to the day it was set aside in, also when it settles after midnight.
- On opening, rows still open stay at their reserve for good: nobody knows what they cost. Rows older than 60 days are deleted.
- A cost above the reserve is written as it is, and logged with model and amount only.
- `dayStart` uses the algorithm of `localDay` in `engine/src/mind.ts` (days of 23 and 25 hours). The relay has no engine code, so it is copied, and a test compares the two.

- [ ] **Step 1: Write the failing tests**

```ts
// money
test('a call is priced at its dearest: cache write, and the long rate for the whole of it', () => {
  const sol = { input: 2, cached: 0.1, write: 2.5, output: 10, over: { above: 272_000, input: 4, cached: 0.2, write: 5, output: 15 } }
  assert.equal(usd(most(sol, 60_000, 16_000)), 0.31)
  assert.equal(usd(most(sol, 480_000, 16_000)), 2.64)
})
test('what it cost never comes out above what was set aside, for 10,000 random calls within the bound')
test('a price of 0.0825 is rounded up, never down')
test('capFor lowers the answer to fit, and says null rather than go under 2,000')

// spend
test('two calls at once that fit alone but not together: one is ok, the other is busy, and after the first settles low it fits')
test('the day, the week, a share of the day and a share of the week each stop it, and the answer says which')
test('one creature at its share does not stop another; the total stops both')
test('killed between reserve and settle: opened again, the whole reserve counts')          // a child process, SIGKILL
test('settled without a usage: the whole reserve counts; released: nothing')
test('23:59:59 and 00:00:00 in Europe/Berlin, on both days the clocks change, and Sunday to Monday')
test('the clock goes back a day: nothing is free again. It ran ahead a day and is put right: those calls still count')
test('another zone, in both directions: nothing spent today or this week becomes free again')
test('100 children take from one file at once: the sum stays within the limit')
test('a file that cannot be written: reserve throws')
test('dayStart agrees with localDay of the engine on every hour of 2026 in four zones')
```

- [ ] **Step 2:** Run `npm test` in `keeper/`. Expected: the new tests fail, the modules are missing.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: pass.
- [ ] **Step 5:** Commit: `feat(models): count what a call can cost before it is made`

### Task 3: Prices and limits in the list

**Files:**
- Create: `keeper/src/prices.ts`
- Modify: `keeper/src/models.ts`, `minds.ts`, `look.ts`, `helper.ts`, `steward.ts`, `main-helper.ts`
- Test: `keeper/test/{prices,models,minds,steward,helper}.test.ts`

**Interfaces:**

```ts
// models.ts
export type Provider = 'claude' | 'local' | 'openrouter' | 'openai' | 'gemini' | 'anthropic'
export type Format = 'chat' | 'responses' | 'gemini' | 'messages'
export type Money = { price: Price; deepPrice: Price | null; day: number; week: number; checkedAt: number } // dollars
// ModelEntry: provider: Provider, and money?: Money. An entry without money has a limit in hours.
export type Limit = { kind: 'usage' } | { kind: 'time'; minutesPerDay: number } | { kind: 'money'; day: number | null; week: number | null }
export const BASE: Record<Exclude<Provider, 'claude' | 'local'>, string>   // fixed, never entered
export const formatOf = (m: ModelEntry): Format                            // local and openrouter: chat
// Given: also lifeEnds?: number
export type Desk = { timeZone: string; ask: string }                       // desk.json
export function readDesk(dir: string): Desk
export function saveDesk(dir: string, d: Desk): void

// prices.ts
export type Listed = { id: string; contextWindow: number | null; price: Price | null }
export function fromOpenRouter(body: unknown): Listed[]                    // the highest of its overrides, and of completion and internal_reasoning; -1 is null
export function fromInstalled(provider: 'openai' | 'gemini' | 'anthropic', dir?: string): Listed[]
export function higher(a: Price | null, b: Price | null): Price | null     // field by field
```

**Decisions:**
- `desk.json` in `/etc/creature-models` is written by the helper at each start: **the machine's own zone**, and a random word with which the helper may ask the relay for totals (Task 4). The zone comes from the system (`TZ` in container mode), never from `settings-get`, which reads the creature's `config.json`. If the machine is still on UTC, the page says when a day begins and how to change it.
- The creature's `mind.json` says only `{"kind":"money"}` as its limit, with no amounts, plus `format` when it is not `chat`. The amounts are in `minds.json`, which it cannot read.
- `lifeEnds` is copied from the helper's own life record whenever a model is given, a life begins or a lifespan changes. Not from the creature's folder.
- `checkGive`: an entry with `money` takes `kind: 'money'` or nothing (no share); one without takes `kind: 'time'`. A share above the model's own limit is refused.
- **A daily limit under `sizes(price, window).largest` is refused**: "One answer from this model can cost up to $0.80. The daily limit must be at least that." The week must be at least the day. Default window for a paid model: 64,000, or less if the model has less; the owner can raise it.
- `deepId` needs `deepPrice`. A model id ending in `:online` is refused, because it adds searches.
- The key and address rules of part 1 stay. A provider with a fixed address refuses `baseUrl`; the key is saved with that address.
- `look` learns two lists: OpenRouter's (ids, windows and prices) and `GET /v1beta/models` with `x-goog-api-key` (ids and windows). OpenAI's gives ids only; price and window come from `fromInstalled`. Claude: `GET /v1/models` with `x-api-key`. An id in no list can still be typed.
- `fromInstalled` reads `/opt/pi/node_modules/@earendil-works/pi-ai/dist/providers/data/*.json`, also where npm nests it. Missing or odd: an empty list, and the owner types the price.
- A test compares the saved price with the list again. A list price that is now higher (`higher`) counts from then on, and the page asks the owner to confirm it. A lower one changes nothing until the owner confirms it.
- Raising a limit works at the next call, because the relay reads the files at each call.
- Commands: `model-prices {provider, modelId}`, `model-spend` (all totals, through the relay). `model-add` and `model-change` take `money`. `wake-now` asks the relay first; without room for an opening call it is refused with 409: `The money for today is used up.` or `… for this week …`.

- [ ] **Step 1: Write the failing tests**

```ts
test('an OpenRouter price in dollars per token becomes dollars per million, with the dearest override')
test('a model with no fixed price has none, and cannot be saved with money')
test('the installed list gives gpt-6.1-terra with its long rate; a missing or broken file gives an empty list')
test('a file of part 1 reads the same, and a local model with a key keeps its limit in hours')
test('mind.json has no amount, no price, no share and no end of life')
test('a daily limit under one largest call is refused, with the amount in the sentence')
test('a list price that rose counts at once; one that fell waits for the owner')
test('giving a paid model without a limit works; with minutes it is refused; a share above the total is refused')
test('a changed address on openrouter is refused, and its key is only ever returned for that address')
test('a zone written into the creature\'s config.json or limits.json does not reach desk.json')
test('the end of life comes from the life record, not from life.json in the creature\'s folder')
test('wake-now with no money left is 409 and writes no file; with the relay away it is 503 and writes none')
test('no command answers with a key, the word of desk.json or a creature\'s token')
```

- [ ] **Step 2:** Run. Expected: fail.
- [ ] **Step 3: Implement.** `clean()` must learn the new fields, or a save drops them.
- [ ] **Step 4:** `npm test && npm run typecheck`. Expected: pass.
- [ ] **Step 5:** Commit: `feat(models): prices, a daily and a weekly limit, and a share for each creature`

### Task 4: The relay counts, starting with OpenRouter

**Files:**
- Create: `keeper/src/formats.ts`
- Modify: `keeper/src/relay.ts`, `main-relay.ts`, `deploy/systemd/keeper-relay.service`, `deploy/install.sh`, `deploy/update-keeper.sh`, `compose.yaml`, `deploy/container/observatory-entry.sh`
- Test: `keeper/test/{formats,relay,relay-money,deploy-units,install-modes}.test.ts`

**Interfaces:**

```ts
// formats.ts
export type Checked = { bytes: number; rest: string; items: { hash: string; bytes: number }[]; asked: number | null; send(cap: number): Buffer }
  // rest and the hashes: for the bound; asked: the answer length the creature wants; send: the body with the relay's cap
export type FormatRules = {
  path(url: string): { model: string | null } | null           // null: not this format
  check(raw: Buffer, o: { money: boolean; provider: Provider; price: Price | null }): Checked  // throws a Refusal
  meter(): { feed(chunk: Buffer): void; end(): { used: Used | null; cost: number | null } }                 // cost: dollars, if it says
  auth(key: string): OutgoingHttpHeaders
}
export const FORMATS: Partial<Record<Format, FormatRules>>     // chat here; the others in Tasks 7 to 9
export function inputBound(c: Checked, last: Last | null): number
export type Last = { rest: string; items: string[]; prompt: number; output: number }

// relay.ts
startRelay(o: { …as before; spend: Spend }): Promise<{ port: number; close(): Promise<void> }>
```

| Address | Who | Answer |
|---|---|---|
| `GET /v1/left?since=<ms>` | a creature, own word | `{ share: 0..1, opens: boolean, ending: boolean, more: ms \| null, say: string \| null, spent: dollars }`; `spent` is this creature's own since then |
| `GET /spend` | the helper, the word in `desk.json` | `{ [entry id]: { day, week, held: { day, week }, open, broken, creatures: { [n]: { day, week } } } }` in dollars; a model with held money is listed also when nothing was spent. The helper's reader from Task 3 takes `held` as one number: change it with this |

**How a paid call goes:**
1. `check` rebuilds the body from part 1's list of fields. For a paid model it also: refuses anything but text in a message; refuses tools that are not `type: "function"`; forces `stream_options.include_usage` when streaming; and for OpenRouter sets `provider: { max_price, require_parameters: true }` from the saved price. Not streaming is allowed: the usage is in the answer.
2. **Input bound** = the smaller of
   - the bytes of the body + 2,000 (a token of our own text is at least one byte; the 2,000 are for what a provider adds itself: its words around tools and roles, which no request shows), and
   - if the creature's last settled call had the same `rest` (all but the messages, the cap and `cache_control`) and its messages begin this one: 1.05 × its billed prompt + the larger of (bytes of the new messages, its billed output) + 16 for each new message. What the provider adds itself is already in that billed prompt.
   The second is not a proof; it trusts that the same text counts the same twice. If a settled cost ever passes its reserve, that model uses bytes only until the relay restarts.
3. `capFor` chooses the cap from the room, never above what the creature asked. If only open calls are in the way, wait for them first (step 4) rather than shorten the answer. It is written as `max_completion_tokens`, or `max_tokens` for OpenRouter and "Other".
4. `spend.reserve`. On `busy` the call waits for others to settle, up to 2 minutes, then 503: `The model is busy. Try again in a few minutes.` On a refusal: **402** with the sentence.
5. Forward. If the creature leaves, the relay reads on for up to 2 minutes, drops what it reads, and settles. After 2 minutes it cuts the call off and the reserve stays.
6. Settle: OpenRouter's `cost`, or the higher of it and `cost_details.upstream_inference_cost`; otherwise tokens × price, output = total − prompt where a total is given. A refused connection or a 4xx other than 408 releases the reserve. A 408, a 5xx, a broken stream or an error inside a stream without usage keeps it.
   A creature may ask for an answer under 2,000 itself (Pi does when its memory is nearly full): then its own number is the cap, and only whether that fits is checked; `FLOOR` never raises it.
   After two kept reserves in a row, in every format, the model is refused for 10 minutes with 402: `The model does not answer properly at the moment. Try again later.`
7. A provider's "no credit" (402, or a 429 whose code is `credit_balance_exhausted`, `insufficient_quota` or ends in `_spend_limit_exceeded` or `_usage_limit_exceeded`) reaches the creature as 402, so it does not try again.

**What a creature reads:** `The money for today is used up. More comes at midnight.` and `The money for this week is used up. More comes on Monday.` The same sentences for its share and for the total: which of the two it was is for the page.

**`ending`** is true when the room is below the larger of (its next call at `CAP`) and (a goodbye at its present size + 3 × what its last call really cost). **`opens`** is true when `sizes().opening` fits. `share` is the smallest of left ÷ limit over the limits that apply.

**Last wake:** on the local day, and in the week, that contain `lifeEnds` of any creature with this model, `hold` (at most a quarter of the day's limit, for each such creature) counts as held. It is opened to that creature alone from 15 minutes before `lifeEnds` (the length of a last wake, Task 5), also above its own share, never above the total.

**Test runs** (creature 0) count against the model's total. A test uses a cap of 1,000; `FLOOR` is for creatures only.

**The clock.** Calls made while the clock is wrong count for the wrong day, so a limit could be spent twice (a computer without a clock battery starts with an old time after a power cut). No paid call leaves before the clock was compared with the `Date` header of the provider's own address, in a request without a key. It is compared again when the wall clock and the monotonic clock drift apart by more than a minute, and with the `Date` of every answer. More than 5 minutes apart, or no answer: 503, `The time on this computer is not right yet. Try again in a few minutes.`, and nothing is set aside. This needs no systemd, so it also holds in container mode. The unit also gets `time-sync.target` in `After=` and `Wants=`.

**Every entry with `money` is counted**, whatever its provider, also `local` and "Other"; an entry of a paid provider without `money` has its limit in hours, as in part 1.

**From the review of Task 2:** a cost is checked to be a finite number before it is multiplied (`"" * 1e9` is 0). A `need` above the whole limit is told `One answer from this model costs more than its limit allows.`, not that more comes at midnight. The count goes by the model's fixed id in the list, never by its name.

**Deploy:** `StateDirectory=keeper-relay`, `StateDirectoryMode=0700`; the file is `/var/lib/keeper-relay/spend.db`. The new files go into both copy lists. In container mode the relay becomes a service of its own in `compose.yaml`: same image, `network_mode: host`, `mem_limit: 512m`, `/etc/creature-models` read-only, `/var/lib/keeper-relay` its own. That also closes part 1's "no memory limit for the relay". The address creatures use stays the same.

- [ ] **Step 1: Write the failing tests** (`relay-money.test.ts`, against Task 1's fake; first teach the fake to add up what it would bill, and to send an error inside a 200 stream)

```ts
test('8 creatures with 40 calls each at once: what the fake billed never passes the day, and the relay counts at least that')
test('calls made with curl and the creature\'s own word, around its engine, are counted')
test('the creature asks for 200,000 tokens of answer: the provider is asked for 16,000; near the end for less, never under 2,000')
test('no usage, a broken stream, a 500, an error inside a 200: the whole reserve counts. A 400 and a refused connection: nothing')
test('the creature leaves early: the answer is read to its end, and its real cost counts')
test('killed while a call runs, and started again: that reserve still counts')
test('second call of a wake: the bound is near the first one\'s billed prompt; with another tool list it is the bytes')
test('a provider that bills 700 tokens more than the text it was sent stays inside the reserve, also for a tiny first call')
test('a cost above its reserve is counted, logged without any text, and turns the bound back to bytes')
test('an image, a hosted search tool, :online, service_tier, a second model or plugins never reach the provider')
test('openrouter gets the saved price as a hard maximum')
test('two broken answers in a row: ten minutes of 402 with a true sentence, and then it is tried again')
test('a creature that asks for 900 tokens of answer gets 900, never 2,000, and is refused only when 900 does not fit')
test('no credit at the provider arrives as 402, a rate limit as 429')
test('the clock is a day behind, a day ahead, or jumps while it runs: no paid call leaves until it agrees with the provider, and a local model works on')
test('no Date and no answer from the provider: no paid call leaves')
test('a call larger than the whole limit is told so, and not to wait for midnight')
test('the count cannot be written: 503, and nothing is forwarded')
test('held money is refused to the others and to the creature itself, and opens 15 minutes before its end')
test('/left never says a higher share than the room; /spend with a creature\'s word is 401')
test('every sentence the relay can say is free of the forbidden words')
test('a local model works as before, and writes no row')
```

- [ ] **Step 2:** Run `npm test` in `keeper/`. Expected: the new tests fail.
- [ ] **Step 3: Implement.** `GET /v1/left` must stay cheap: the engine asks every few seconds.
- [ ] **Step 4:** `npm test && npm run typecheck`, then start the unit in a Linux container once and see it write its file. Expected: pass; `spend.db` is there, 0600, owned by `keeper-relay`.
- [ ] **Step 5:** Commit: `feat(models): no paid call leaves without room for all it can cost`

### Task 5: The engine rests before the money ends

**Files:**
- Create: `engine/src/purse.ts`
- Modify: `engine/src/mind.ts`, `energy.ts`, `life.ts`, `selftools.ts`, `adapter/pi.ts`
- Modify: `keeper/src/minds.ts` (its copy of `Mind`)
- Test: `engine/test/{purse,mind,energy,life,selftools,lifespan,disclosure}.test.ts`

**Interfaces:**

```ts
// mind.ts — Mind.limit also { kind: "money" } (only via "relay"); Mind.format?: "chat" | "responses" | "gemini" | "messages"
// purse.ts
export type Left = { share: number; opens: boolean; ending: boolean; more: number | null; say: string | null; spent: number };
export type Purse = { now(): Left | null; ask(since?: number): Promise<Left | null> }; // now(): the last answer, null when older than 2 minutes
export function purse(url: string, token: string, clock: Clock): Purse;
// energy.ts — EnergyState.money?: Left | null; Decision.why also "money"
```

**Decisions:**
- Asked before a wake or sleep starts and after it ended, every 5 seconds while one runs, once a minute otherwise. A creature without a money limit never asks.
- `mayWake` with a money limit: not when `opens` is false, **also with `force`**; `retryAt` = `more`. No answer: wait a minute and ask again. `energyLevel` = `share × 100`.
- A wake that is running and hears `ending` takes the way out that exists for energy: `r.ending = "quota"`, the end moved to at most 3 minutes from now, the usual notice after the next tool call. Also in a wake started by "Wake now". The notice's present words are true for money too.
- **A model it cannot read is never replaced by Claude.** Today an engine that finds something wrong in `mind.json` drops the whole file and thinks with Claude, on the login of the person who pays. From now on it keeps the last mind it could read, and without one it does not wake and says why in the journal. Only a missing file means Claude. For engines from before this task: the helper refuses to give a model with money (409, in plain words: update the creature first) when the creature's engine has no `src/purse.ts`.
- A sleep needs `opens`. Refused in the middle, it ends as it does today when a limit is reached.
- **The last wake.** Today the wake that reaches `diesAt` is the last one, however early it began, and resting in it ends the life. With money that could end a life hours early, with the held money unused. So with a money limit only: every wake ends at the latest 15 minutes (`LAST_WAKE_MS`) before `diesAt`; it is not the last and is not told so. The last wake starts then, whatever is left, and ends at `diesAt`. That is also when the held money opens.
- **What a wake cost.** `timed()` becomes "has a limit of its own", true for time and money, so Claude's leftover usage is not looked at; `outOfEnergy` stays for Claude, and money has its own check. When a wake or sleep ends, stopped or not, `charge` takes `spent` from `/v1/left?since=<its start>`. No answer: 0, and a line in the journal. Never a guess.
- After an end by `limit` the next wake is at `more`, not by the back-off steps.
- `rest` and `check_energy` run in another process without the word for the relay: `life.ts` saves the last `Left` in the brain's state and they read that.
- **After an accepted rest:** with `via: "relay"`, a wake that goes on for more than 3 tool calls or 60 seconds after its rest was accepted is stopped, and ends as `rested`. This is part 1's small model that called rest twenty times; now each of those costs money. Claude's subscription is not touched.
- The Pi adapter passes `maxTokens: 16000` and `contextWindow`, so Pi shortens its memory in time.

- [ ] **Step 1: Write the failing tests**

```ts
test('no money: an alarm, a message, wake-now and a due sleep all wait until more comes')
test('it hears "ending": the notice comes after the next tool call, there is time for rest, and the wake ends as rested')
test('no answer about money: no wake starts, and a running one goes on')
test('a mind.json it cannot read: it keeps the last one, without one it does not wake, and never asks Claude')
test('a model with money is refused for a creature whose engine does not know money')
test('a mind.json that a creature changed to {"kind":"time"} changes when it wakes, and not what it can spend')   // with the real relay
test('the day is used up 30 minutes before its end: it rests, wakes 15 minutes before its end on the held money, and leaves last words')   // with the real relay
test('a wake that was stopped, and one that ended by itself, both show what the relay counted')
test('rest accepted, then 20 more calls of rest: stopped after three, status rested')
test('the same with Claude and no mind.json: nothing changes')
test('energy is the smaller of the day and the week')
test('nothing the engine says or writes about money has a forbidden word')
```

- [ ] **Step 2:** Run `npm test` in `engine/`. Expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** `npm test && npm run typecheck` in `engine/` and `keeper/`. Expected: pass, and every life test of a creature on Claude passes unchanged.
- [ ] **Step 5:** Commit: `feat(engine): a wake ends while there is still money for a goodbye`

### Task 6: The Models page

**Files:**
- Modify: `keeper/src/web.ts`, `keeper/public/models.js`, `settings.js`, `life.js`, `app.css` where needed
- Test: `keeper/test/{web-models,page-words}.test.ts`, `keeper/test/models.spec.ts`

**Interfaces:**
- `GET /api/models`: each entry also has `provider`, `money: { price, deepPrice, day, week, checkedAt, spentDay, spentWeek, held } | null`.
- `GET /api/models/prices?provider=&modelId=` → `{ price: Price | null, contextWindow: number | null, page: string }`; `page` is the provider's price page.
- `PUT /api/creature/model` takes `limit: { kind: 'money', day, week }`.
- `modelView` lists its fields one by one: add these there, and nothing else.

**What the owner sees.** Who makes it: Claude, OpenRouter, On my own computer, Other. OpenAI, Gemini and "Claude with an API key" appear with Tasks 7 to 9.

Steps for a paid one: who → key → which model → **what it costs** → **how much it may spend** → test and name.

```
What does it cost?                                  Step 4 of 6
We filled this in from a list. Please compare it with the provider's page ↗
  Reading    $2.00    Reading again   $0.10    Storing to read again   $2.50
  Writing   $10.00     in dollars per million tokens, as on their page
  Long texts cost more: above 272,000 …                          [change]
  [ I don't know the price ]   → this model gets a limit in hours, and its money is not counted

How much may it spend?                              Step 5 of 6
  A day  $ 2.00        A week  $ 10.00
  All creatures with this model share this. It stops a little before the limit:
  one answer can cost up to $0.80, and we never start one that might not fit.
  Also set a limit at OpenRouter ↗. If a price here is wrong, that one still protects you.
```

- On the list: `Spent today $0.42 of $2.00 · this week $3.10 of $10.00`. With money held back: `$0.40 is kept for Ada's last wake on Friday.` When it is used up: `Used up for today. More at midnight.` and **[Raise the limit]**.
- When some of it is not known: `$0.72 of this is for answers that broke off; the real cost may be lower.`
- An open call counts as spent, so "left" is never too high.
- `checkedAt` older than 30 days: `You checked this price on 23 December. Is it still right?` with the link.
- Suggested limits: $2 and $10, or, when two largest calls are more than $2, that amount rounded up to whole dollars, and five times it.
- "Test" says: `This makes one short paid call.`
- **Choosing it for a creature:** the same step asks for the limit that fits. For money: `Up to all of it` (default) or `At most $__ a day, $__ a week`. From hours to money and back, the old number is not carried over.
- "Wake now" without money: `The money for today is used up.` and **[Raise the limit]**.
- An entry of part 1 with a key at an outside address: `Its money is not counted. The limit is in hours.` and **[Count its money]**, which opens the price step. `keyNote()`'s "Nothing here counts money yet" goes.
- A machine that is only a host: no paid models there yet, and the picker says so.
- From Task 3: `/api/command` turns the 409 and 503 of `wake-now` into 502; pass the real status on. Show `limitWarning` and `confirm`. A creature's share that ended up under one largest call after a price rose: say so beside it. `whyEnded` in `thread.ts` learns the relay's sentences for money, a busy model and a wrong clock. Send `price` only when the person confirmed it on this page; for a new limit send only `day` and `week`. With a `price` or `deepPrice` for an entry that already has money goes the `money.priceMark` the form was filled from (`modelView` passes it on); out of date or missing is 409, and after any refusal the page loads the entry again before it is sent once more. `modelView` passes on `broken` and `money.varies`. An entry with `broken: true` is shown as one whose settings cannot be read, with nothing but Remove; never as a model with a limit in hours.

- [ ] **Step 1: Write the failing tests**

```ts
test('add OpenRouter: key, model, price filled in, limits, test, saved; the page never gets the key back')
test('without a price it asks for hours, and says that money is not counted')
test('a limit under one answer is refused beside the field, with the amount')
test('Claude to a paid model and back asks for the right limit in the same step')
test('spent, left and held add up to the limit, also while a call runs')
test('wake now without money offers to raise the limit; after raising, it wakes')
test('"counts money yet" is nowhere; no forbidden word is on any step')
test('375 px wide, by keyboard only, and with a screen reader\'s names')
```

- [ ] **Step 2:** Run `npm run test:ui`. Expected: the new tests fail.
- [ ] **Step 3: Implement**, inside the existing steps and `mindPicker`.
- [ ] **Step 4:** `npm test && npm run typecheck && npm run test:ui`. Expected: pass, no skips.
- [ ] **Step 5:** Commit: `feat(observatory): paid models with prices, limits and what was spent`

### Task 7: OpenAI

Only if Task 1 said go.

**Files:** Modify `keeper/src/formats.ts`, `relay.ts`, `model-probe.ts`, `engine/src/adapter/pi.ts`, `keeper/public/models.js`. Test: `keeper/test/{formats,relay-money,model-probe}.test.ts`, `engine/test/pi-adapter.test.ts`, `keeper/test/models.spec.ts`.

**Interfaces:**
- `FORMATS.responses`: `POST /v1/responses`. Pi gets `api: "openai-responses"` when `mind.format` is `responses`; the test run too.

**Decisions:**
- Fields passed on: `model, input, instructions, tools, tool_choice, parallel_tool_calls, reasoning, text, temperature, top_p, include, stream, prompt_cache_key, max_output_tokens`. Forced: `store: false`, `service_tier: "default"`, `max_output_tokens`. Dropped, so never sent: `background`, `previous_response_id`, `conversation`, `prompt`, and the cache fields, which could buy the dearer 12-hour write.
- Tools: `function` and `custom` only. Input items: `message` with text only, `function_call`, `function_call_output`, their `custom` twins, `reasoning` (its bytes count like any other). Any other item is refused.
- Usage from `response.completed`, `response.incomplete` or `response.failed`. OpenAI's own page did not confirm which of them carry it; one without usage keeps the reserve.
- If the answer's `service_tier` is not `default`, the call counts its reserve.
- Found in Task 1: Pi puts the system prompt in `input` as an item with role `developer` or `system` and no `type`: accept it. Its error text reads `mind API error (402): …`: `endFrom` in `pi.ts` must take 402 and 429 from it as `limit`, and 401 and 403 as `auth`. Pi's model entry needs `reasoning: true`, or no encrypted reasoning is asked for: the model entry keeps whether the model thinks, filled in from the price list where that says so, else true for this provider. A picture is an `input_image` inside `function_call_output.output`, which is then a list: check there too.
- `whyNot` reads OpenAI's "no credit" 429 as no credit, not as "too many calls".

- [ ] **Step 1: Write the failing tests:** Task 4's money tests run for this format too (one table of formats, one set of tests), plus: a hosted tool, an image (also inside `function_call_output.output`), a file and a stored answer are refused or dropped; thinking counts as output; the long rate starts above 272,000; a reasoning item comes back unchanged on the second turn.
- [ ] **Step 2:** Run. Expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** `npm test && npm run typecheck` in both, `npm run test:ui`. Expected: pass.
- [ ] **Step 5:** Commit: `feat(models): OpenAI models`

### Task 8: Gemini

Only if Task 1 said go. Same files as Task 7.

**Interfaces:**
- `FORMATS.gemini`: `POST /v1/models/<id>:streamGenerateContent?alt=sse`, sent on to `/v1beta/models/…`. The model is in the **path**, so it is checked there against the creature's model. The creature's word arrives as `x-goog-api-key`; accept it there for this format only.

**Decisions:**
- Passed on: `contents, systemInstruction, tools, toolConfig, generationConfig` (`temperature, topP, topK, stopSequences, responseMimeType, responseSchema, thinkingConfig, maxOutputTokens`). `candidateCount` is 1. `cachedContent`, `safetySettings` and `serviceTier` are dropped.
- Tools: `functionDeclarations` only; `googleSearch`, `codeExecution`, `urlContext` and the like are refused. Parts: `text`, `functionCall`, `functionResponse`, with `thought` and `thoughtSignature` unchanged; no `inlineData` or `fileData`.
- Found in Task 1: a picture can sit in two places: inside `functionResponse.parts` (Gemini 3 and 4), or as `inlineData` in a user turn of its own (ids below 3). Check both. The relay's own refusals go out in Google's error form with a numeric `code`, and `endFrom` in `pi.ts` reads 402 and 429 from that JSON as `limit`, and 401 and 403 as `auth`. `reasoning: true` in Pi's model entry, as in Task 7.
- Usage: the last `usageMetadata`. Output = `totalTokenCount − promptTokenCount`, so thinking is in it.
- Prices: on 2027-01-01 Gemini 3.8 and 3.6 Flash double. The installed list already has the January price for 3.8 and is filled in as it is. From 2027-01-12 Gemini 4 charges 1.25 × input for cache writes while the list says 0: `fromInstalled` sets `write` to at least 1.25 × `input` for Gemini 4.
- A free-tier key still counts at the paid price. The page says so: `If your key is on Google's free plan, less is charged than we count.`

- [ ] **Step 1: Write the failing tests:** the shared money tests, plus: another model in the path is refused; a signature comes back unchanged on the second turn; search is refused; a picture is refused in both places; `write` for Gemini 4 is never under 1.25 × input.
- [ ] **Step 2:** Run. Expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** As Task 7. Expected: pass.
- [ ] **Step 5:** Commit: `feat(models): Gemini models`

### Task 9: Claude with an API key

Only if Task 1 said go.

| | Today: the key at the creature | Through the relay (recommended) |
|---|---|---|
| Is it supported? | Yes | Yes: Anthropic documents gateways with `ANTHROPIC_BASE_URL`, and names budgets as a purpose |
| Can the creature use the key around the count? | Yes, it is in its environment | No, it never has it |
| What is known about cost | An estimate at the end of a wake; nothing for one that was stopped | Every call, from Anthropic's own usage |
| Can the limit be kept? | No. `--max-budget-usd` is checked after an answer, so it can pass | Yes |
| What can break | Nothing new | A new Claude Code may send something the relay does not know: refused, the creature stops |
| Said on the page | `Nothing here can hold this creature's spending. Set a limit at Anthropic.` | The same money lines as for every paid model |

**Files:**
- Create: `engine/src/adapter/gateway.ts`
- Modify: `keeper/src/formats.ts`, `relay.ts`, `model-probe.ts`, `engine/src/main.ts`, `mind.ts`, `keeper/public/{models,settings,life}.js`
- Test: `engine/test/gateway.test.ts`, `keeper/test/{formats,relay-money,web-claude}.test.ts`, `keeper/test/models.spec.ts`

**Interfaces:**
- `gatewayEnv(env: NodeJS.ProcessEnv, url: string, token: string, mind: Mind): NodeJS.ProcessEnv` = `relayEnv(env)` plus `ANTHROPIC_BASE_URL` (the address without `/v1`), `ANTHROPIC_AUTH_TOKEN`, all four `ANTHROPIC_DEFAULT_*_MODEL` variables (Haiku, Sonnet, Opus, Fable) = the model, `CLAUDE_CODE_AUTO_COMPACT_WINDOW=100000` (it then shortens its memory at about 80,000; a smaller number changes nothing, so `sizes()` takes a window of at least 100,000 here), `CLAUDE_CODE_MAX_OUTPUT_TOKENS=16000`, `FORCE_PROMPT_CACHING_5M=1`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`, and a `CLAUDE_CONFIG_DIR` of its own, so an old login is neither used nor changed.
- `mindAdapter(claude, relay, gateway, env)`, with `gateway: (mind: Mind, url: string, token: string) => ModelAdapter`: takes `format: "messages"`. It is `claudeAdapter` with this environment. `claude.ts` stays as it is. Its settings also deny `WebSearch`, which is a paid search at Anthropic. Helpers it starts itself use the same model and are counted like any call.
- `FORMATS.messages`: `POST /v1/messages`, any query.

**Decisions:**
- **The body is checked and never changed**: changing it breaks signatures and the cache. So the relay cannot lower the cap. It refuses `max_tokens` above 16,000 and sets aside what is asked for. For this format `ending` is therefore true below **two** next calls, and the goodbye uses the normal cap.
- Input bound: `POST /v1/messages/count_tokens` (free, "an estimate") × 1.1, with only the fields that address takes; the bytes of the body if it does not answer within 5 seconds. An image counts 4,784 in the bytes bound.
- Refused: server tools (any `type` that is not a plain tool), `speed`, `inference_geo`, a `service_tier` other than `standard_only` or absent, a cache lifetime of `1h`, `mcp_servers`, `container`, any part by link, `document` parts when `count_tokens` did not answer (a page costs more than its bytes may show), and any model id but the creature's two. Claude Code asks for others in the background; Task 1 showed whether a wake survives that. Its headers `anthropic-version` and `anthropic-beta` go through; `authorization` is replaced by `x-api-key`.
- Found in Task 1: after an error inside a 200 stream Claude Code tried 7 times in a minute, so the pause after two kept reserves must work here, answered in the "no money" form below; test it.
- Found in Task 1: refuse a request with **403**, never 400: a 400 brings four tries: the 2nd is the same, the 3rd leaves out `context_management`, the 4th also the `system` messages and writes out all tools (45 KB became 81). A refused side call does not end the wake. `WebFetch` asks `api.anthropic.com` whether a site is safe; leave that check on.
- "No money" here is **429 with `x-should-retry: false`** and the same sentence, the shape Claude Code documents for a gateway. `claude.ts` reads 429 as `limit`. `/v1/messages/count_tokens` from a creature: 404.
- Anthropic's own limits (400 "You have reached your specified…", 402, 429 `enforced_spend_limit_reached`) become the same 429.
- Usage: `message_start` for input, cache reads and writes; the last `message_delta` for output. A stream without the second keeps its reserve.
- **A key pasted before this:** the creature goes on as today, and its page shows the sentence of the left column with **[Move this key to Models]**. That makes a model from it, asks price and limits, gives it to the creature, and removes the key from its environment after the next wake began. New keys are only taken on the Models page.

- [ ] **Step 1: Write the failing tests:** the shared money tests, plus:

```ts
test('the bytes that arrive at the provider are the bytes that were sent')
test('server tools, one-hour cache, fast mode and a third model are refused')
test('used up: one try, the wake ends as limit, and the next is when money comes')
test('the creature\'s environment and home hold no key')
test('a creature with a login of its own: the same arguments and environment as before this task')
test('a moved key: gone from the creature, and what it spends is counted')
```

- [ ] **Step 2:** Run. Expected: fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** `npm test && npm run typecheck` in both, `npm run test:ui`. Expected: pass, `git diff main -- engine/src/adapter/claude.ts` empty.
- [ ] **Step 5:** Commit: `feat(models): Claude API keys stay with the relay and have a limit`

### Task 10: Leftovers, documentation and the whole thing once

**Files:**
- Create: `deploy/container/pi/package.json`, `deploy/container/pi/package-lock.json`, `keeper/test/money-e2e.test.ts`
- Modify: `deploy/upgrade-host.sh`, `deploy/container/{Containerfile,Observatory.Containerfile}`, `deploy/install.sh`, `README.md`, `docs/pi-setup.md`

- [ ] **Step 1: Pi's own dependencies.** Pi was pinned, what it pulls in was not. `npm ci --ignore-scripts --omit=dev` from the committed lockfile in all three places. The host installs again when the lockfile differs from the one beside the installed copy. Test: `image.test.ts` finds no `npm install` of Pi left.
- [ ] **Step 2: `install.sh`.** Check what still needs `utilizationScale`, `birth-check.sh` included. Then make the warning true: it matters only for a creature on a Claude login, and blocks no birth on another model. Test in `install-modes.test.ts`.
- [ ] **Step 3: The whole thing**, `money-e2e.test.ts`: the real relay, helper and engine with a stand-in for Pi that makes real calls, and the fake provider, which bills by its own arithmetic. Limit $1. Three creatures wake at once; one is woken by hand; one sleeps; one lives its last wake; one calls with `curl`; the relay is killed twice. **Expected: the fake's bill is at most $1, the page's "spent" is at least the bill, and the last wake left last words.**
- [ ] **Step 4: Documents.** README and pi-setup: the providers, what "stops a little early" means, that a limit at the provider is worth setting too, that a creature with admin rights can read a key, where the count is kept, and that a backup should include it.
- [ ] **Step 5: Container mode for real.** `docker compose up` on a Linux machine or VM the lead names, one creature, the fake provider: a wake, a used-up day, a restart of the relay's service. Part 1's notes say this mode looked broken before; what is broken for other reasons is reported, not fixed here. Without a machine: reported as **not checked**.
- [ ] **Step 6: Review.** Read the whole diff against Review Focus. Search it for the forbidden words, keys and prices in logs.
- [ ] **Step 7:** Everything: `npm test`, `npm run typecheck` in both, `npm run test:ui`. Expected: pass, no skips.
- [ ] **Step 8:** Commit: `feat(models): paid models, from the first call to the last`
- [ ] **Step 9: After the deploy** (its own yes from the owner). Update the engines first: an older engine does not know a money limit and stays with what it had. Wren and Soredia wake as before. With the owner's key and yes: one wake each on OpenRouter and on every provider built, compared with the provider's own bill. Without a key this is reported as **not checked**.

## Not in this part

- Web search with an own key (decision 9).
- Sharing one limit across machines (part 4). Signing in with a subscription (part 3).
- Images for paid models other than Claude. Other currencies: every provider here charges in dollars.
- Reading prices from web pages, comparing prices, switching models by itself.
- A life that begins again in the same place keeps this week's spending of the one before it: it is the same money.
- Left from part 1, unchanged: "You can stay up 0 min"; a notice used up by a wake that failed; the brain read as root, which needs its own task before the project is shared; hours counted across a change of limit; `restCap` one part ahead; the cut of "Received arguments:"; a model that answers itself (engine-gaps); a container firewall that fails to load; no 3 minutes of grace at a limit in hours; the wording of plain helper errors.
