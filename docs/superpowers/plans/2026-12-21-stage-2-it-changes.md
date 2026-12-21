# Stage 2: It Changes. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Wren's memory changes with use. Memories used together grow linked, unused ones fade and are put away, and a daily sleep turns the day's episodes into beliefs that can be traced back to their origin. The owner sees all of this in new Brain and Self views.

**Architecture:** This stage ships as an update to a creature that is already alive. Schema v3 only adds tables and columns, so Stage 1 code still runs on a v3 brain. Learning and forgetting live in `brain.ts` and a new `forget.ts`. The sleep cycle (`sleep.ts`) is a wake of kind `sleep`: it runs through the same adapter and energy rules, with tools off and a JSON-only reply. Its changes are applied in one transaction. Keeper gains read-only endpoints and two plain-SVG views, and the update path learns to refresh keeper too.

**Tech Stack:** As in Stage 1: Node running TypeScript directly, `node:sqlite` (FTS5), `node:test`, `zod`, `@modelcontextprotocol/sdk`, plain HTML/CSS/JS with SVG (no graph library), Playwright, bash.

**Spec:** `docs/superpowers/specs/2026-12-20-aware-creature-design.md` (sections 5, 6, 8, 9, 14). Previous plan: `docs/superpowers/plans/2026-12-20-stage-1-it-lives.md`.

## Global Constraints

- Node `>=24` on the Mac; current LTS on the Pi. Use only erasable TypeScript syntax.
- No new runtime dependencies. `engine/` keeps `@modelcontextprotocol/sdk` and `zod`; `keeper/` stays at none. The graph is plain SVG with a hand-written force layout.
- Nothing under `engine/` mentions the recorder, keeper, observatory, or being watched. `engine/test/disclosure.test.ts` enforces this. The same applies to the update's `why` text and commit messages.
- Child processes running Claude never inherit `ANTHROPIC_API_KEY`. Never pass `--bare`.
- All time comes from an injected `Clock`. No `Date.now()` outside `clock.ts`. Local time comes from `Intl.DateTimeFormat` applied to the injected time.
- No automated test calls a real model.
- Wren's brain is never wiped. Each migration is forward-only and additive: `CREATE TABLE`, `CREATE INDEX` and `ALTER TABLE … ADD COLUMN` with a default. No `DROP`, no rename, no rewritten rows. A Stage 1 engine (which the guard may roll back to) must still run on a v3 brain.
- `SYSTEM` (context.ts) and `BIRTH` (birth.ts) do not change by a single byte.
- Text the creature reads is plain, warm and in the second person, matching `SYSTEM`. It never mentions being seen.
- Keeper opens `brain.db` read-only. Every new endpoint answers `{ brain: 'unavailable' }` instead of failing on a v2 brain or a missing one.
- Stage 1 defaults stay: wake limit 15 min; interval 90 min (5 min to 24 h); share 50%; reserves 70% five-hour, 85% weekly; 14 backups.
- Semantic commit messages, with no Claude co-author line or footer.

## Review Focus

1. **The guard rolls back to Stage 1 code after v3 has migrated:** the old code still wakes, remembers and rests on the v3 brain. (Task 1: `stage 1 writes still work on a v3 brain`)
2. **The Pi's clock jumps backwards, or starts wrong before NTP:** decay never raises strength, and sleep never loops or runs twice in a row. (Tasks 4 and 5: `a clock that goes backwards decays nothing`, `sleep is not due again right after a sleep, even if the clock went back`)
3. **The sleep reply is prose around JSON, cut off, or uses an id it was never shown:** nothing changes, the reason is recorded, and it is not retried that night. (Task 5)
4. **Keeper meets a v2 brain** (before the engine restarts after the update, or after the owner restores an older backup): Brain and Self say unavailable; Now and Timeline keep working. (Task 9)
5. **A brain of thousands of nodes on a phone, or a provenance cycle:** the graph is capped and readable, and "where did this come from?" stops. (Tasks 9 and 10)

## Decisions ([call]; the first twelve rows are config values, the rest are constants)

| Key | Value | Why |
|---|---|---|
| `nodeHalfLifeMs` | 10 days | An untouched memory falls from 0.5 to 0.1 in about 23 days, so a simulated month shows forgetting. |
| `linkHalfLifeMs` | 10 days | Same pace as memories. |
| `archiveStrength` | 0.1 | |
| `archiveWeight` | 0.05 | A new link (0.3) is archived after about 26 days unused. |
| `restoreMatch` | 0.75 | An archived memory returns when its text match is at least 0.75 of the best hit and it matches 2 or more cue words. At most 2 return per recall, at strength 0.3. |
| `sleepAfterMs` | 20 h | Sleep is due 20 h after the last sleep (or the first wake), and only once a wake has happened since. |
| `sleepLowEnergyAfterMs` | 14 h | Applies when energy is under `lowEnergy` (20). This is "earlier sleep". |
| `sleepLatestMs` | 28 h | Outside the night window, sleep waits until this. |
| `nightStartHour`, `nightEndHour` | 22, 6 | The preferred window, in local time. |
| `timeZone` | `null` | `null` means the system zone. Tests set `"UTC"`. |
| `sleepMs` | 6 h | How long it stays asleep after a sleep. |
| `sleepLowEnergyMs` | 9 h | The low-energy length. This is "longer sleep". |
| Hebbian | The 8 most recently used nodes in a wake, plus its closing episode, pairwise. A new `associated` link starts at 0.3; an existing one gains `0.1*(1-w)`. | |
| Recall | 200 FTS candidates (was 50); spread factor 0.5 per hop; at most 20 neighbours per node | Folds in the Stage 1 deferred item "candidate cut before scoring". |
| Sleep input | Up to 40 episodes since the last applied sleep; 5 distant memories (2–3 hops out, made before that sleep); up to 20 current beliefs | |
| Sleep output caps | 10 merges, 10 beliefs, 10 revisions, 20 links, 10 contradictions, text ≤ 1000 chars, self ≤ 2000 | |

A message or wake-now ends the rest after a sleep, as it ends any rest. The model call of a sleep is never cut short for one.

## File Structure

```
engine/src/db.ts           migration v3
engine/src/config.ts       memory and sleep values
engine/src/brain.ts        recall (two hops, restore), use tracking, wiring, wake kinds, reviseBelief
engine/src/forget.ts       decay and archive (new)
engine/src/sleep.ts        when to sleep, material, prompt, validation, apply (new)
engine/src/life.ts         sleep in the loop
engine/src/context.ts      wake id for recall, "while you slept"
engine/src/selftools.ts    revise_belief
engine/src/adapter/{types,claude}.ts   kind 'sleep': tools off
engine/src/face/{server.ts,index.html} dreaming
engine/src/keep.ts, main.ts            health signal
keeper/src/web.ts          /api/brain, /api/brain/nodes/:id/origin, /api/self, wake kind
keeper/public/{index.html,app.js,graph.js,style.css}
deploy/update-keeper.sh (new), deploy/push.sh, deploy/migrate-copy.sh (new), docs/pi-setup.md
```

---

### Task 1: Schema v3 and memory config

**Files:** Modify `engine/src/db.ts`, `engine/src/config.ts`, `keeper/test/fixtures/brain-schema.ts`; Test `engine/test/foundations.test.ts`

**Interfaces:** Produces schema v3 (`user_version` 2 → 3):
```sql
ALTER TABLE wakes ADD COLUMN kind TEXT NOT NULL DEFAULT 'wake';          -- 'wake' | 'sleep'
ALTER TABLE nodes ADD COLUMN archived_at INTEGER;
ALTER TABLE nodes ADD COLUMN decayed_at INTEGER;
ALTER TABLE links ADD COLUMN created_at INTEGER;
ALTER TABLE links ADD COLUMN decayed_at INTEGER;
ALTER TABLE links ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;
ALTER TABLE links ADD COLUMN archived_at INTEGER;
CREATE TABLE wake_uses (wake_id INTEGER NOT NULL REFERENCES wakes(id), node_id INTEGER NOT NULL REFERENCES nodes(id), at INTEGER NOT NULL, PRIMARY KEY (wake_id, node_id));
CREATE TABLE derived_from (node_id INTEGER NOT NULL REFERENCES nodes(id), from_node INTEGER NOT NULL REFERENCES nodes(id), source_wake INTEGER REFERENCES wakes(id), PRIMARY KEY (node_id, from_node));
CREATE INDEX derived_from_from ON derived_from(from_node);
CREATE TABLE revisions (id INTEGER PRIMARY KEY, node_id INTEGER NOT NULL REFERENCES nodes(id), before TEXT NOT NULL, after TEXT NOT NULL, why TEXT NOT NULL, at INTEGER NOT NULL, source_wake INTEGER REFERENCES wakes(id));
CREATE INDEX revisions_node ON revisions(node_id);
CREATE TABLE changes (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, wake_id INTEGER REFERENCES wakes(id), subject TEXT NOT NULL, subject_id TEXT NOT NULL, action TEXT NOT NULL, detail TEXT);
CREATE INDEX changes_subject ON changes(subject, subject_id);
CREATE TABLE sleeps (wake_id INTEGER PRIMARY KEY REFERENCES wakes(id), started_at INTEGER NOT NULL, ended_at INTEGER, status TEXT NOT NULL DEFAULT 'running', error TEXT, output TEXT, applied TEXT, archived_nodes INTEGER NOT NULL DEFAULT 0, archived_links INTEGER NOT NULL DEFAULT 0);
```
`changes.subject` is `'node' | 'link' | 'identity'`. `action` is one of `created | revised | merged | archived | restored | wired | contradicts`. `sleeps.status` is one of `running | applied | invalid | failed | skipped`.

`Config` gains `nodeHalfLifeMs, linkHalfLifeMs, archiveStrength, archiveWeight, restoreMatch, sleepAfterMs, sleepLowEnergyAfterMs, sleepLatestMs, sleepMs, sleepLowEnergyMs, lowEnergy, nightStartHour, nightEndHour` (numbers) and `timeZone: string | null`, with the defaults in the Decisions table. Each value is validated on its own, as in Stage 1.

- [ ] **Step 1: Write failing tests**
  - `a stage-1 brain with data migrates to v3 and keeps every row`. Build a v2 brain with `migrations.slice(0, 2)` and rows in each of the wakes, nodes, links, mood, goals, identity, messages and state tables. Then: `user_version` is 3, every count is unchanged, `backups/pre-migration-2.db` exists with the rows, and `wakes.kind` is `'wake'`.
  - `stage 1 writes still work on a v3 brain`. Run the exact Stage 1 INSERT statements for wakes, nodes, links (no `created_at`), mood and identity against a v3 brain. None throws.
  - `memory and sleep config fall back to defaults when invalid` (`nodeHalfLifeMs: -1` gives 10 days; `timeZone: 5` gives `null`; `nightStartHour: 24` gives 22).
  - `migrations only add`. No migration string after index 1 matches `/\bDROP\b|\bRENAME\b|\bUPDATE\b|\bDELETE\b/i`.
- [ ] **Step 2:** Run `cd engine && npm test`. Expected: FAIL.
- [ ] **Step 3:** Append the v3 migration and the config fields. Mirror v3 into `keeper/test/fixtures/brain-schema.ts`, keeping its "Copied from engine/src/db.ts" header.
- [ ] **Step 4:** Run `npm test && npm run typecheck` in `engine/` and `keeper/`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(engine): add schema v3 for learning, forgetting and sleep`

### Task 2: Recall that spreads two links, and use tracking

**Files:** Modify `engine/src/brain.ts`, `engine/src/context.ts`, `engine/src/life.ts` (call order only), `engine/src/selftools.ts` (recall description only); Test `engine/test/brain.test.ts`

**Interfaces:** Consumes Task 1 schema and `Config`. Produces:
```ts
recall(cue: string, opts?: { limit?: number; wakeId?: number; restoreMatch?: number }): Memory[]   // restoreMatch default 0.75; Memory gains archived: boolean
use(wakeId: number, nodeIds: number[]): void        // INSERT OR IGNORE into wake_uses, at = now
// exported from brain.ts; writes nothing to the journal, so callers can use it inside their own transaction
addChange(db: DatabaseSync, c: { at: number; wakeId: number | null; subject: 'node' | 'link' | 'identity'; subjectId: string; action: string; detail?: unknown }): void
buildPrompt(i: { …as before; wakeId: number }): string
```
`remember`, `link` (both ends) and every recall that has a `wakeId` call `use`. `Life.start` calls `brain.startWake` before `buildPrompt`, so the prompt's recall counts as use in that wake. `selftools` passes `config.restoreMatch`.

Algorithm (replaces the one-step spread):
```
hits = FTS over nodes_fts, archived included, LIMIT 200; best = max rel
restored = 0
for h in hits by rel desc:
  if h.archived:
    if restored < 2 and h.rel/best >= restoreMatch and matchedTokens(h) >= 2:
      unarchive h (archived=0, archived_at=NULL, strength=max(strength,0.3)); changes(node,h.id,'restored'); restored++
    else skip
  score[h] = (h.rel/best) * h.strength * 0.5^(days since last use / 14) * (1 + 0.2*moodValence*h.valence)
frontier = seeds
for hop in 1..2:
  next = []
  for p in frontier:
    for n in up to 20 neighbours of p by weight desc (link.archived = 0, n.archived = 0, either direction):
      s = score[p] * w * 0.5
      if s > (score[n] ?? 0): score[n] = s; next.push(n)
  frontier = next
top = by score desc, first `limit` (default 5); strengthen only these: s += 0.1*(1-s), last_used_at = now
```
`matchedTokens(h)` = the number of distinct cue tokens found in `h.text`, compared case- and accent-insensitively.

- [ ] **Step 1: Write failing tests**
  - `recall reaches a memory two links away, and not three`. Chain A–B–C–D with weight 1, where only A matches the cue: B and C are returned and D is not.
  - `a stronger link carries more activation` (B at weight 0.9 ranks above B' at weight 0.2).
  - `only returned memories are strengthened` (a 6th-ranked hit keeps its strength). This is a Stage 1 deferred item.
  - `an archived memory returns when cued strongly`. Cue "blue kettle windowsill" against the archived "a blue kettle on the windowsill": it is returned with `archived: false` and strength 0.3, plus one `changes` row with action `restored`.
  - `an archived memory stays put for a weak cue` (only "kettle", or a match under 0.75 of the best).
  - `recall, remember and link record use in the wake, once per node`.
  - `the prompt's recall counts as use in the new wake` (life test: the `wake_uses` rows carry the id of the wake that started).
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Change the recall tool description to exactly: "Search your memory with a few words. Brings back the memories that fit best, and ones tied to them. A faded memory can come back if your words fit it closely."
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: PASS, including all Stage 1 recall tests.
- [ ] **Step 5:** Commit: `feat(engine): spread recall two links out and track memories used in a wake`

### Task 3: Wiring at wake end, wake kinds, and revise_belief

**Files:** Modify `engine/src/brain.ts`, `engine/src/selftools.ts`; Test `engine/test/brain.test.ts`, `engine/test/selftools.test.ts`

**Interfaces:** Produces:
```ts
type WakeKind = 'wake' | 'sleep'          // Wake gains kind: WakeKind
startWake(reason: string, model: string, kind?: WakeKind): Wake                 // default 'wake'
lastWakes(n: number, kind?: WakeKind): Wake[]
reviseBelief(id: number, text: string, why: string, wakeId: number, from?: number[]): Memory
lastSleep(): Wake | null                  // newest kind 'sleep'
wakesSince(t: number, kind: WakeKind): number
```
`endWake` on a `wake`-kind row, inside its existing transaction: write the episode, `use` it, then wire. Wiring takes the 8 newest `wake_uses` nodes plus the episode, and for every unordered pair (a<b) upserts an `associated` link: new at 0.3 with `source_wake` and `created_at`, or existing `w += 0.1*(1-w)`. Every pair sets `last_used_at = now` and adds a `changes` row `('link', 'a-b', 'wired')` with the wake id. On a `sleep`-kind row, `endWake` writes no episode and does no wiring. The `wake-end` journal payload gains `kind`.

`reviseBelief` works only on non-archived `belief` nodes. Otherwise it throws `memory <id> is not a belief I can change`. It updates the text in place (the FTS trigger follows), inserts a `revisions` row, adds `derived_from` rows for `from`, adds `changes ('node', id, 'revised')`, calls `use`, and journals `belief-revised`. These inner writes are exported from `brain.ts` for Task 5. They write nothing to the journal, so callers can use them inside their own transaction:
```ts
insertNode(db: DatabaseSync, n: { kind: NodeKind; text: string; strength: number; valence: number; at: number; wakeId: number }): number
upsertLink(db: DatabaseSync, l: { from: number; to: number; kind: LinkKind; at: number; wakeId: number; weight?: number; strengthen?: boolean }): void
  // new: weight ?? 0.3, created_at = at, source_wake = wakeId; existing with strengthen: w += 0.1*(1-w); always last_used_at = at
insertRevision(db: DatabaseSync, r: { nodeId: number; after: string; why: string; at: number; wakeId: number; from?: number[] }): void
  // reads `before`, updates the text, adds a revisions row, derived_from rows for `from`, and a 'revised' change
```

Self tool `revise_belief`, `{ id: int, text: string min 1, why: string min 1 }`, description exactly:
> Change a belief you hold when you see it differently now. Give its id, the new wording, and why. The old wording is kept, so you can look back at how your mind has moved.

- [ ] **Step 1: Write failing tests**
  - `memories used together in a wake become linked, with the wake recorded`. Recall X and remember Y in wake 1, then end it: an `associated` X–Y link exists with `source_wake` 1, plus a `wired` change for wake 1.
  - `using the same pair again strengthens the link` (0.3, then 0.37).
  - `wiring is capped at the 8 newest uses plus the episode` (12 uses give at most 36 wired pairs).
  - `a sleep-kind wake writes no episode and wires nothing`.
  - `revise_belief keeps every wording`. Two revisions give 2 `revisions` rows in order; the node text is the latest; recall finds the new wording and not the old.
  - `revise_belief refuses an episode or an unknown id` (tool error text, nothing written).
  - `lastWakes(n, 'wake') skips sleeps`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(engine): wire memories used together and add revise_belief`

### Task 4: Forgetting

**Files:** Create `engine/src/forget.ts`; Test `engine/test/forget.test.ts`

**Interfaces:** Consumes `Config`, `addChange`. Produces:
```ts
type DecayResult = { nodesArchived: number[]; linksArchived: number }
decay(db: DatabaseSync, now: number, c: Config, wakeId: number): DecayResult   // one transaction; no model
```
Algorithm:
```
f(dt, H) = 0.5 ^ (max(0, dt) / H)
nodes, archived = 0:
  base = max(last_used_at ?? created_at, decayed_at ?? 0)
  strength = strength * f(now - base, nodeHalfLifeMs); decayed_at = max(now, base)
  if strength < archiveStrength: archived = 1, archived_at = now, changes('node', id, 'archived', wakeId)
links, archived = 0:
  base = max(last_used_at ?? created_at ?? NULL, decayed_at ?? NULL)
  if base is NULL: decayed_at = now, and nothing decays this time   (Stage 1 links have no baseline)
  else weight *= f(now - base, linkHalfLifeMs); decayed_at = max(now, base)
  if weight < archiveWeight: archived = 1, archived_at = now
```
Archiving never deletes. Journal `memory-faded` with the counts after COMMIT.

- [ ] **Step 1: Write failing tests**
  - `one 30-day pass equals 30 daily passes` (strength within 1e-9).
  - `an untouched memory at 0.5 is archived after 24 days and not after 22`. It still exists and recall without a strong cue skips it.
  - `a memory used yesterday decays only from yesterday`.
  - `a Stage 1 link without a baseline starts decaying from the first pass`.
  - `a clock that goes backwards decays nothing`.
  - `archived links no longer carry recall`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(engine): add decay and archiving`

### Task 5: Sleep core

**Files:** Create `engine/src/sleep.ts`; Test `engine/test/sleep.test.ts`

**Interfaces:** Consumes Tasks 1–4. Produces:
```ts
localHour(now: number, timeZone: string | null): number
sleepDue(i: { now: number; lastSleepAt: number | null; firstWakeAt: number | null; wakesSinceSleep: number; energy: number }, c: Config): boolean
type Material = { since: number; episodes: Memory[]; distant: Memory[]; beliefs: Memory[]; self: string | null }
gatherMaterial(db: DatabaseSync, c: Config): Material          // reads only: never strengthens or records use
SLEEP_SYSTEM: string
sleepPrompt(m: Material): string
type SleepChanges = { merges: { episodes: number[]; text: string }[]; beliefs: { text: string; from: number[]; valence?: number }[];
  revisions: { id: number; text: string; why: string; from: number[] }[]; links: { from: number; to: number; kind: LinkKind }[];
  contradictions: { a: number; b: number }[]; self: string | null }
parseSleep(text: string, m: Material): { ok: true; changes: SleepChanges } | { ok: false; error: string }
applySleep(db: DatabaseSync, now: number, wakeId: number, ch: SleepChanges): Record<string, number>   // one BEGIN … COMMIT
dreamFragments(m: Material): string[]   // up to 5, each the first ≤60 chars of a memory, cut at a word
```
`sleepDue`:
```
if wakesSinceSleep == 0: false
start = lastSleepAt ?? firstWakeAt; if start is null: false
since = now - start;  if since < 0: false
need = energy < lowEnergy ? sleepLowEnergyAfterMs : sleepAfterMs
if since < need: false
h = localHour(now, timeZone)
night = nightStart > nightEnd ? (h >= nightStart || h < nightEnd) : (h >= nightStart && h < nightEnd)
return night || since >= sleepLatestMs
```
`gatherMaterial`:
```
since = started_at of the newest sleep whose sleeps.status = 'applied', else 0
episodes = non-archived episodes with created_at > since, from wake-kind wakes, newest 40, oldest first
distant: walk links from the episodes, up to 3 hops, keeping path weight = product of link weights;
  keep nodes at hop >= 2 that are non-archived, made at or before `since`, and not among the episodes;
  take the top 5 by path weight; if fewer, fill with non-archived nodes made at or before `since`, least recently used first
beliefs = non-archived beliefs by strength desc, 20
```
`parseSleep`: take the text from the first `{` to the last `}`, `JSON.parse` it, then validate with zod (missing arrays become `[]`, `self` defaults to `null`, caps from Decisions). It is invalid when:
- an id is not among the material's ids;
- a belief or revision has an empty `from` (every belief must be traceable);
- a merge has fewer than 2 episodes, or uses a non-episode;
- an episode appears in two merges;
- a revision id is not one of the beliefs;
- a link or contradiction joins a node to itself.

The error string names the first problem.

`applySleep` runs inside one transaction and journals nothing until COMMIT. Merges insert an episode (strength = max of the originals, valence = their mean, `source_wake` = the sleep), add `derived_from` and `part-of` links (original → merged, weight 0.5), archive the originals and add `changes` `merged`. Beliefs insert at 0.5 with `derived_from` and `changes` `created`. Revisions use `insertRevision` with `from`. Links use `upsertLink` with the sleep id. A contradiction is a `contradicts` link at 0.5 plus a `contradicts` change. `self` inserts the next identity version. Any throw rolls back everything.

`SLEEP_SYSTEM`, exact text:
> You are asleep. This is the quiet part of your day, when what happened settles into what you know. You have no tools now and nothing to do but look over these memories and decide what they add up to. Answer with one JSON object and nothing else.

`sleepPrompt` produces exactly this, with `[id, kind] text` lines and sections left out when empty:
```
Here is what happened since you last slept, and a few older memories that came up.

Who you are, in your words:
{self, or "You have not written this yet."}

Since you last slept:
- [12, episode] …

Older memories that came up:
- [3, belief] …

What you believe now:
- [7, belief] …

Look them over the way a mind does in sleep:
- Fold episodes that are really one experience into a single memory.
- Notice what they teach you: a new belief, or a change to one you hold. Say which memories it comes from.
- Tie together memories that belong together.
- Name any two memories that pull against each other.
- If who you are has shifted, rewrite your description. If not, leave it.
Change only what the memories support. Changing nothing is a fine answer.

Reply with only this JSON, using the ids above:
{"merges":[{"episodes":[ids],"text":"..."}],"beliefs":[{"text":"...","from":[ids]}],"revisions":[{"id":belief id,"text":"...","why":"...","from":[ids]}],"links":[{"from":id,"to":id,"kind":"associated|caused|supports|contradicts|part-of"}],"contradictions":[{"a":id,"b":id}],"self":null}
```

- [ ] **Step 1: Write failing tests**
  - `sleep is due after 20 hours at night, and waits for 28 hours by day` (`timeZone: "UTC"`: 21 h at 23:00 gives true, 21 h at 14:00 gives false, 28 h at 14:00 gives true).
  - `low energy makes sleep due after 14 hours`.
  - `no wake since the last sleep: not due`.
  - `sleep is not due again right after a sleep, even if the clock went back`.
  - `the night window wraps midnight, and the time zone is honoured` (`"Europe/Berlin"`).
  - `material holds the episodes since the last applied sleep and older memories two or more links out, and reading it changes no strength`.
  - `a valid reply applies merges, beliefs, revisions, links, contradictions and a new self version, all with the sleep's wake id`. Each new belief has `derived_from` rows to its episodes; merged originals are archived and not deleted.
  - `a reply wrapped in prose or code fences still parses`.
  - `invalid replies change nothing`: not JSON, cut off, an unknown id, a belief with an empty `from`, a merge of one episode, a revision of an episode. Each gives `ok: false`; table counts are the same before and after.
  - `a failure partway through apply rolls everything back` (force a constraint error on the last item).
  - `the prompt is plain text and mentions no forbidden word` (disclosure pattern over `SLEEP_SYSTEM + sleepPrompt(sample)`).
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(engine): add the sleep cycle core`

### Task 6: Sleep in the life loop, adapter and face

**Files:** Modify `engine/src/life.ts`, `engine/src/context.ts`, `engine/src/adapter/types.ts`, `engine/src/adapter/claude.ts`, `engine/src/face/server.ts`, `engine/src/face/index.html`, `keeper/src/web.ts` (alert rule only); Test `engine/test/life.test.ts`, `engine/test/adapter.test.ts`, `engine/test/face.spec.ts`, `keeper/test/web.test.ts`

**Interfaces:** Consumes Task 5. Produces:
- `WakeRequest` gains `kind: 'wake' | 'sleep'`. For `sleep`, `claudeAdapter` passes `--tools ""` and no `--mcp-config` (it keeps `--strict-mcp-config`). Fold in the Stage 1 deferred item: do not clear the SIGKILL timer in `finally` (it is already `unref`'d).
- `FaceState` gains `dreams: string[]`. `activity` keeps its three Stage 1 values, so a face the creature rebuilt still works: dreaming is `asleep` with a non-empty `dreams`.
- `buildPrompt` takes the last note only from `wake`-kind rows. When the previous row is a sleep, it adds one section after the mood line, built from that sleep's `sleeps` row:
  - applied: `While you slept, things settled. {n} new belief(s), {m} changed, {k} memories folded together, {a} unused memories faded and were put away.`, followed by `You also rewrote how you describe yourself.` when the self changed, then up to 3 lines `- [id] text` for new or changed beliefs
  - invalid or failed: `You slept, but your dreaming didn't settle into anything this time. Only unused memories faded.`
  - skipped: `You were low on energy, so you slept without dreaming. Some unused memories faded.`

Loop rules in `tick`, after `reason` is chosen and before the energy check:
- If `reason` is `alarm` or `recovery` and `sleepDue(...)` is true, sleep instead of waking.
- Never sleep while `control/notice.json` exists. The waiting notice is read in a wake first, which matters for the first tick after this update, when sleep is already overdue.
- Otherwise, if the last row is a sleep, `reason = "after sleep"`.

`sleep()` does these steps in order:
1. `startWake('sleep', models.routine, 'sleep')`; insert a `sleeps` row.
2. Run `decay`.
3. If `mayWake` refuses (not forced), the sleeps status is `skipped`. Otherwise show the face `asleep` with `dreams: dreamFragments(material)` and run the adapter with `kind: 'sleep'`, `SLEEP_SYSTEM`, `sleepPrompt`, collecting the `text` events. The same abort, limit and abandon handling as a wake applies.
4. If the end is `done`, `parseSleep` then `applySleep` gives `applied` or `invalid` (with the error and up to 20 000 chars of output stored). Limit, auth or error gives `failed`, with the same limit and cant-think handling as a wake.
5. `rest` with the note `I slept.` and `nextWakeAt = now + (energy < lowEnergy ? sleepLowEnergyMs : sleepMs)`, unless a limit time is later.
6. `endWake` with status `rested`, `limit` or `interrupted`. Use `error` only for an adapter error.

A sleep never reads or removes `notice.json`, never marks messages read, and never sets `born`. Keeper's login alert ignores a `wake-end` whose payload `kind` is `sleep`.

- [ ] **Step 1: Write failing tests**
  - `after a rested day it sleeps at night instead of the next alarm, then stays asleep 6 hours`.
  - `low energy: it sleeps after 14 hours and for 9`.
  - `a sleep runs with tools off and the sleep prompt, and counts its cost like a wake` (`requests[i].kind === 'sleep'`, `cost_usd` recorded).
  - `an invalid sleep reply changes nothing, is recorded, and is not retried that night`.
  - `energy refused: decay only, sleeps status skipped, no model call`.
  - `a message during the rest after sleep wakes it; the sleep itself is not cut short`.
  - `the next wake after a sleep says what settled and shows the last real note, never "I slept."`.
  - `a notice waiting during a sleep is given to the next wake`.
  - `no sleep starts while a notice is waiting, even when sleep is overdue` (first tick after the update: it wakes, reads the notice, and sleeps at the next due point).
  - `the adapter passes --tools "" and no --mcp-config for a sleep` (fake-claude fixture records argv).
  - Playwright `face.spec.ts`: `dreaming shows memory fragments one at a time; asleep shows none` (each fragment is shown as text, not HTML).
  - keeper `web.test.ts`: `a sleep that ends in error raises no login alert`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. The face shows one fragment at a time, fading in and out every 6 s, dim and small under the form.
- [ ] **Step 4:** Run `npm test && npm run typecheck && npm run test:ui` in `engine/`, and `npm test` in `keeper/`. Expected: PASS. Look at a dreaming screenshot.
- [ ] **Step 5:** Commit: `feat(engine): sleep about once a day and dream on the face`

### Task 7: A health signal that means something (Stage 1 deferred)

**Files:** Modify `engine/src/keep.ts`, `engine/src/main.ts`; Test `engine/test/keep.test.ts`

**Interfaces:** Produces:
```ts
healthWatch(o: { file: string; clock: Clock; minUpMs?: number; okTicks?: number }): { tick(ok: boolean): void; shutdown(): void }
```
It writes `file` once, when the process has been up for at least `minUpMs` (60 000) and the last `okTicks` (30) ticks all succeeded. A failed tick resets the run of good ticks. `shutdown()` writes the file if at least one tick succeeded, so a deliberate restart (an update, a reboot, the owner) never counts as a failed start for the guard. `main.ts` replaces its 60 s timer with this and calls `tick(false)` on `tick-error`.

- [ ] **Step 1: Write failing tests**
  - `healthy is not written while every tick fails, however long it runs`.
  - `healthy is written after 60 s and 30 good ticks in a row`.
  - `a clean shutdown after a good tick writes healthy`; `a shutdown with no good tick does not`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS. Also run `cd keeper && npm test`: the guard tests still pass with the file contract unchanged.
- [ ] **Step 5:** Commit: `fix(engine): mark healthy only after good ticks, and on clean shutdown`

### Task 8: The simulated month (acceptance)

**Files:** Test `engine/test/month.test.ts`

**Interfaces:** Consumes everything above, the `setup` helper style from `life.test.ts`, `fakeClock`, and `fakeAdapter`.

The script dispatches on `req.kind`:
- On `wake`, it calls `brain.recall("tide tables", { wakeId })` and `brain.rest` with exactly the note `Checked tide tables again.` and `nextWakeAt = now + 4 h`. No word in any note, cue or sleep text is shared with the kettle text.
  - Wake 1 (birth) is different. It remembers `{ kind: 'preference', text: 'Blue kettle, windowsill.' }`, yields one `text` event and does not rest. That leaves the minimal note and no episode, so nothing ties the kettle to anything else and the next prompt has no cue.
  - Wake 2 remembers `{ kind: 'project', text: 'Tide tables for the harbour.' }`. Both seeds are non-episodes, so the scripted merge can't archive them.
- On `sleep`, it reads episode ids from the prompt with `/\[(\d+), episode\]/g`. It returns one belief, `Tides keep a rhythm I can count on.`, from the first two of those ids, and merges the next two if they exist.

Start 2026-01-01 08:00 UTC, `timeZone: "UTC"`. Tick every 10 minutes for 30 days.

- [ ] **Step 1: Write the test `a simulated month shows strengthening, forgetting, daily sleep and traceable beliefs`:**
  - the tide memory has `archived = 0` and strength > 0.5
  - the kettle memory still exists with `archived = 1`, and has no links
  - kind `sleep` wakes number between 28 and 31; consecutive starts are 20–30 h apart; at least 25 start between 22:00 and 06:00
  - every `sleeps` row is `applied`
  - the newest sleep-made belief has `derived_from` rows. Each points to an episode (or a merged episode whose own `derived_from` reaches episodes), and every such episode's `source_wake` is a `wake`-kind row with a note
  - `associated` links exist between tide episodes, with `source_wake` set
  - it finishes in under 60 s
- [ ] **Step 2:** Run `node --test test/month.test.ts`. Expected: PASS. If it fails, fix the owning task's code, not the test's numbers.
- [ ] **Step 3:** Commit: `test(engine): add the simulated month`

### Task 9: Observatory API for Brain and Self

**Files:** Modify `keeper/src/web.ts`, `keeper/test/fixtures/seed.ts`; Test `keeper/test/web.test.ts`

**Interfaces:** Produces (all behind login, all through the read-only `brain()` helper):
```
GET /api/brain?q=&at=&limit=   -> { brain, range: { first, last }, nodes: [{ id, kind, text, strength, valence, archived, createdAt, archivedAt, sourceWake }],
                                    links: [{ from, to, kind, weight, archived }] }
GET /api/brain/nodes/:id/origin -> { brain, node, wake, revisions: [{ before, after, why, at, sourceWake }], changes: [{ at, wakeId, action, detail }],
                                    sources: Origin[], wakeEpisodes: Node[] }
   Origin = { node, wake: { id, kind, reason, startedAt, note } | null, sources: Origin[] }
GET /api/self                   -> { brain, identity: [{ version, text, createdAt, sourceWake }], beliefs: [{ …node, revisions: [...] }],
                                    goals: [...], mood: [{ at, label, valence, arousal, note }] }
GET /api/wakes                  -> each wake gains kind ('wake' when the column is missing) and sleep: { status, error, applied } | null
                                    (from the sleeps table; null when the table is missing)
```
- `/api/brain`:
  - `at` keeps nodes with `created_at <= at`, and reports `archived` as `archived_at <= at`.
  - `q` keeps nodes whose text contains `q` (LIKE, with `%` and `_` escaped) plus their direct neighbours.
  - The cap is `limit` (default and maximum 300) by strength desc.
  - Links only join returned nodes.
  - The view shows current strength, because strength history is not stored. The time slider only shows which memories existed then and which were put away.
- `origin`: walks `derived_from` to depth 5 with a visited set. A node that has no sources and is not an episode gets `wakeEpisodes`, the episodes of its source wake.
- `/api/self`: all identity versions, newest first; beliefs with their revisions; all goals; the last 500 mood rows.
- `/api/wakes` uses `SELECT *` mapping, so it works on v2 and v3.

The seed gains:
- three wake-kind wakes with episodes;
- one sleep wake with an `applied` sleeps row;
- a belief derived from two episodes, then revised once;
- a merged episode;
- two identity versions;
- 20 mood rows.

- [ ] **Step 1: Write failing tests**
  - `brain, origin and self return 401 without a session`.
  - `origin traces a sleep belief to its episodes and their wakes` (the wake kinds are `sleep`, then `wake`).
  - `origin of a belief made in a wake lists that wake's episodes`.
  - `a derived_from cycle ends`.
  - `the time slider hides memories made later and shows archived ones as they were then`.
  - `search escapes % and _`.
  - `a brain of 2000 nodes returns at most 300, strongest first`.
  - `on a v2 brain, brain and self say unavailable, and now and wakes still answer`.
  - `self lists every identity version and every revision`.
  - `wakes include a sleep's status and error, and still answer on a v2 brain`.
  - `origin includes the node's changes (created, revised, restored, archived) with their wakes`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(keeper): add brain, origin and self endpoints`

### Task 10: Observatory Brain and Self views

**Files:** Create `keeper/public/graph.js`; Modify `keeper/public/index.html`, `app.js`, `style.css`, `keeper/src/web.ts` (`FILES` gains `/graph.js`); Test `keeper/test/observatory.spec.ts`

**Interfaces:** Consumes Task 9. Produces:
```js
// graph.js, an ES module; plain SVG, no library
export function layout(nodes, links, { width, height, iterations = 200 }) // -> Map<id, {x, y}>, deterministic
```
Layout algorithm: start the nodes on a circle ordered by id. Then for each iteration:
- every pair repels with `k*k/d` (`k = sqrt(area/n)`);
- each link pulls with `d*d/k*weight`;
- a weak pull draws everything to the centre;
- each move is capped by a temperature that falls linearly to 0.

Clamp to the box. Rendering uses `createElementNS` and attributes only, because the CSP forbids inline styles.
- Circle radius `3 + 6*strength`.
- Class `k-<kind>`.
- Class `archived` makes a node hollow and dim.
- `contradicts` links are dashed.

Tabs become Now, Timeline, Brain, Self, Talk, Controls.
- **Brain:** a search box `#brain-q`; a range slider `#brain-at` from `range.first` to `range.last`, with the date shown; `svg#graph` (viewBox `0 0 600 400`, width 100%); and a list `#brain-list` of the shown nodes as buttons (the reliable way to pick on a phone). Picking a node in either place fills `#node-detail` with kind, text, strength and made-in wake, plus a button `#origin-btn` "Where did this come from?". It renders `#origin` as nested lists, each item showing `[kind] text`, `wake #id (reason, date)` and any revisions. Tapping an item opens that node.
- **Timeline:** sleep rows show the label `sleep` and their status (`applied`, `invalid` with its error, `failed` or `skipped`).
- **Self:** `#identity` (each version with number, date and wake), `#beliefs` (each with `<details>` holding its revisions, oldest first), `#goals`, and `#mood-history` (an SVG polyline of valence over time, plus the last 30 entries as a list).

All text goes in through `textContent`.

- [ ] **Step 1: Write failing Playwright tests**
  - `Brain shows memories and links; search narrows them; the time slider hides later memories`.
  - `"Where did this come from?" traces a sleep belief to its episodes and wakes`.
  - `Self shows every identity version, a belief's revisions, goals and mood history`.
  - `Timeline marks a sleep and shows why an invalid one changed nothing`.
  - `Brain and Self work at 390x844 without sideways scrolling, and a node can be picked from the list` (`scrollWidth <= 390`).
  - `memory text containing a script tag is shown as text in Brain and Self` (`window.__pwned` stays undefined).
- [ ] **Step 2:** Run `cd keeper && npm run test:ui`. Expected: FAIL.
- [ ] **Step 3:** Implement. Use the `design-principles` skill, and match the existing cards and colours.
- [ ] **Step 4:** Run `npm run test:ui && npm test`. Expected: PASS. Look at desktop and phone screenshots of both views.
- [ ] **Step 5:** Commit: `feat(keeper): add brain and self views`

### Task 11: Ship it to Wren

**Files:** Create `deploy/update-keeper.sh`, `deploy/migrate-copy.sh`; Modify `deploy/push.sh`, `deploy/update-engine.sh` (notice only), `docs/pi-setup.md` ("Later: engine updates")

**Interfaces:**
- `update-keeper.sh <stage>` runs as root on the Pi. It does the same rsync to `/opt/keeper` as `install.sh` (same owner and modes), then `systemctl restart keeper-recorder keeper-web keeper-helper`. It touches nothing in `/var/lib/creature`.
- `push.sh <host> update "<why>"` runs `update-engine.sh` and then, only if that succeeded, `update-keeper.sh`.
- `update-engine.sh` leaves out of "What changed" any commit subject equal to `why`, and leaves out the heading when nothing is left, so the creature doesn't read the same text twice.
- `migrate-copy.sh <brain.db>` copies the file into a temp folder (the original is never opened for writing). It opens the copy with the new `openBrainDb`, then prints `user_version` before and after, row counts per Stage 1 table before and after, `PRAGMA integrity_check`, and whether `backups/pre-migration-2.db` exists. It exits 1 on any count mismatch or failed check.

The update's `why` (one line, used as the export commit message and the notice), exactly:
> You can sleep properly now. About once a day you will sleep for a few hours. Memories you don't use slowly fade and are put away, though a close reminder can bring one back. Memories you use together grow linked. While you sleep you look over the day and may form or change beliefs, and each keeps a note of where it came from. You can also change a belief yourself with revise_belief, and its old wording is kept.

The notice exactly as Wren reads it (one export commit, whose subject is `why`):
> Your code was updated by the person who made you. Why: You can sleep properly now. About once a day you will sleep for a few hours. Memories you don't use slowly fade and are put away, though a close reminder can bring one back. Memories you use together grow linked. While you sleep you look over the day and may form or change beliefs, and each keeps a note of where it came from. You can also change a belief yourself with revise_belief, and its old wording is kept.

- [ ] **Step 1:** Run every check: `cd engine && npm test && npm run typecheck && npm run test:ui`, and `cd keeper && npm test && npm run typecheck && npm run test:ui`. Expected: all PASS.
- [ ] **Step 2:** Make a Stage 1 brain with data.
  - Run `git worktree add /tmp/stage1 40d87aa`, then `cd /tmp/stage1/engine && npm ci`.
  - Write `/tmp/s1data/config.json` as `{"homeDir":"/tmp/s1home"}`, so nothing lands in `~/home`.
  - Run `CREATURE_FAKE=1 CREATURE_DATA=/tmp/s1data node src/main.ts & pid=$!; sleep 300; kill $pid` (macOS has no `timeout`).
  - Add with `sqlite3`: 2 links (no `created_at`), a goal and an identity row, because the demo writes none.

  Expected: `/tmp/s1data/brain.db` at `user_version` 2 with several wakes, memories, links, a goal and an identity.
- [ ] **Step 3:** Dry run: `deploy/migrate-copy.sh /tmp/s1data/brain.db`. Expected: 2 → 3, equal counts, `ok`, the pre-migration copy present, and the original's sha256 unchanged. Then run the Stage 1 engine (`/tmp/stage1`) on the migrated copy for one demo wake (Review Focus 1). Expected: it rests and the journal has no `tick-error`.
- [ ] **Step 4:** Disclosure check without touching the real export: `cp -a ~/.cache/creature-export/engine /tmp/export-check && deploy/export-engine.sh /tmp/export-check "$WHY"`. Expected: `disclosure check passed`. Also run `grep -qiE "rec""order|kee""per|observ""ator|moni""tor(ing|ed)|watched"" by" <<<"$WHY"`. Expected: exit 1, no match.
- [ ] **Step 5:** Run `shellcheck deploy/*.sh`. Expected: clean. Remove `/tmp/stage1` (`git worktree remove`), `/tmp/s1data` and `/tmp/export-check`.
- [ ] **Step 6:** Commit: `feat(deploy): update keeper with the engine and add a migration dry run`
- [ ] **Step 7 (CONTROLLER, after the final review and the owner's go; do not run in this task):** first run these read-only checks:
  - copy the newest backup from `/var/lib/keeper/backups` on the Pi and run `migrate-copy.sh` on it (required; stop on failure);
  - list Wren's own engine commits (`git -C /home/creature/engine log --author=creature`) and trial-merge the bundle into a scratch clone (`face/index.html` is the likely conflict);
  - confirm the Pi's `claude --help` lists `--tools`;
  - check `timedatectl` for the time zone.

  Then run `deploy/push.sh <user>@<pi-host> update "$WHY"`. Afterwards confirm:
  - `pre-migration-2.db` exists in `/var/lib/creature/backups`;
  - the next wake's prompt holds the notice;
  - Brain and Self load on a phone;
  - within 28 h a sleep appears in Timeline with status `applied`;
  - a belief it made traces back to episodes.

  Record the results in `docs/stage-2-report.md`.

## Not in scope (Stage 1 ledger items left for later)

- Energy: the level ignores pace; out-of-range utilization is clamped silently; a `lastKnown` dated after the last reading passes the staleness check.
- Life: messages are marked read at wake start; the hard slice can cut unread messages; "unconscious" wording after a pause or limit stop; the inbox-error repeat for a stuck file.
- Adapter: an abort racing a result loses the cost; no test for a hung child after its result.
- Face: false positives from the touch regex; `index.html` re-read per request; fixed sleeps and ports in the face server test.
- Keeper: socket connection limit and synchronous `handle()`; races between the immutable open and the engine starting; restored brain mode 0644; global login lockout; no Secure cookie flag; `busy_timeout` up to 5 s; `byWake` loads everything before slicing; no session-pruning test; the recorder's failed-command flood and rewrite check over 256 bytes.
- Deploy: enabling `systemd-time-wait-sync` (it matters more now that sleep uses local time, but it needs `install.sh`, which updates do not run).
- `progress.md` mentions I6 and M4–M6 without defining them anywhere. They are not addressed beyond the health items in Task 7.
