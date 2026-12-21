# Stage 3: It Can Be Seen Through. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner can see what Wren does that it doesn't mention. Full host sensors record processes, units, timers, cron, ports, connections, file changes and packages. A rules-based Said vs did view sets that activity beside what Wren ran and said, and flags what it never mentioned. An optional mirror on another machine keeps a verified copy of the history that the Pi cannot erase. The owner can also split the day into windows, each with its own share of the allowance, and change every budget setting from a redesigned, "living" observatory.

**Architecture:** This stage ships as one engine update (only the day schedule, Task 9) plus a keeper update.
- Host sensing moves out of the recorder into a new service, `keeper-sensors`. It runs as `keeper` with one ambient capability, `CAP_DAC_READ_SEARCH` (read any file, write none). It reads `/proc`, `/sys/fs/cgroup`, unit and cron files and the dpkg status directly instead of running `ps` and `crontab`, keeps its last snapshot in `sensors.db`, and appends typed, diffed events to `events.db` through `EventLog`.
- Events gain an additive v2 hash, `payload_sha`. Large payloads can then be trimmed after 90 days and the chain still verifies.
- The matcher (`saidvsdid.ts`) is a pure function over events. The web serves it, and its alerts, to a new phone-friendly tab.
- The schedule lives in the engine's existing override file `/var/lib/creature/control/limits.json`, which the engine already re-reads on every tick (`main.ts` calls `loadConfig` per tick), so settings apply within a minute with no restart. The keeper writes it only through a new root-helper command.
- The observatory is restyled (Task 11) before the Said vs did view (Task 12) is built, so Task 12 is written in the new style.
- The mirror has two halves. On the Pi, an sshd forced command runs under a dedicated `keeper-mirror` account. On the other machine, a standalone Node receiver pulls, verifies and stores the events.

**Tech Stack:** As in Stages 1 and 2: Node running TypeScript directly, `node:sqlite`, `node:test`, plain HTML/CSS/JS, Playwright, bash, systemd, OpenSSH.

**Spec:** `docs/superpowers/specs/2026-12-20-aware-creature-design.md` (sections 8, 9, 12, 14). Previous plans: `docs/superpowers/plans/2026-12-20-stage-1-it-lives.md`, `docs/superpowers/plans/2026-12-21-stage-2-it-changes.md`.

## Global Constraints

- Node `>=24` on the Mac; current LTS on the Pi. Use only erasable TypeScript syntax.
- No new runtime dependencies. `keeper/` and `mirror/` stay at none; `engine/` keeps `@modelcontextprotocol/sdk` and `zod`.
- **The engine changes only in Task 9** (`config.ts`, `energy.ts`, `life.ts`, new `schedule.ts` and their tests). Nothing new reaches the creature's prompt or tools; the schedule shows to it only through its energy number and its wake timing. The one notice is the update's `why` (Task 15), which passes the disclosure check. `engine/test/disclosure.test.ts` still passes.
- The keeper web process never writes creature files; settings go through the root helper, which validates and writes atomically (`writeAs`: temp file, then rename).
- The observatory loads nothing from outside the Pi: no CDN, no web fonts, no remote images. System fonts only.
- Every animation stops under `prefers-reduced-motion: reduce`, and while the page is hidden (`document.hidden`).
- Sensors never write, create or open-for-content anything under `/home/creature` or `/home/creature/engine`. The file sensor uses `lstat` and `readdir` only. The one exception is reading unit files under `~/.config/systemd/user` and crontabs, which never write.
- Every new event goes through `EventLog.append`/`appendWithPosition`; nothing writes `events` rows directly. Schema changes to `events.db` are additive (`ADD COLUMN`, `CREATE TABLE IF NOT EXISTS`), because a live `events.db` exists.
- Retention: screenshots 14 days; events indefinitely; payloads over 4096 bytes trimmed after 90 days.
- Pi cost: `keeper-sensors` averages under 2% of one core (`CPUQuota=20%` caps spikes), and `sensors.db` stays under 50 MB.
- All time comes from an injected `Now` (`keeper/src/clock.ts`); no `Date.now()` elsewhere.
- No automated test calls a real model, uses the network or needs root. `/proc`, `/sys` and command output come from fixture folders and injected runners.
- Observatory text goes in through `textContent`; the CSP stays as it is. Every view works at 390×844 without sideways scrolling.
- The Pi holds no credentials for the mirror machine.
- Semantic commit messages, with no Claude co-author line or footer.

## Review Focus

1. **The recorder or sensors restart, or the Pi reboots, while a planted process runs:** it is still reported once (not lost to a fresh baseline, and not duplicated), and boot-time processes are not all flagged as new. (Task 2: `a process started while the sensors were down is reported after restart`, `a reboot reports user processes once with boot: true`)
2. **Wren's notes contain the word "sleep":** a planted `sleep 100000` is still unmentioned. (Task 7 acceptance fixture)
3. **A command fails or a privilege is missing** (`systemctl` times out, cap not granted, cron not installed): that sensor keeps its last state and records one `recorder-error`, never a flood of removed/added. (Task 3: `a failing source keeps the previous set and reports once`)
4. **The Pi's history is rebuilt into a fully valid chain:** the Pi's own `verify()` passes, and the mirror catches it. (Task 14: `a rewritten but valid chain on the Pi is caught at the mirror's head`)
5. **A burst of file changes** (an `npm install` in its home, `apt upgrade` in `/etc`): events stay bounded (200 entries each plus a count) and the scan stays within its entry cap. (Task 4: `a burst of 5000 new files gives one event of 200 entries with more: 4800`)
6. **A schedule edit that leaves a gap or overlap, or a window across midnight** (`22:00`→`06:00`): the helper refuses gaps and overlaps with a plain message and writes nothing; a wrapping window gates the hours on both sides of midnight in the configured zone, including across a DST change. (Task 9: `a window across midnight applies on both sides`, `a DST change shifts nothing by an hour`; Task 10: `a schedule with a gap is refused and limits.json is unchanged`)
7. **Dragging a ring handle on a phone:** the page does not scroll or zoom while dragging, a handle cannot pass its neighbour, and a tap on the tooltip icon shows the tip (there is no hover). (Task 11: `ring handles drag by touch at 390x844 and stop at their neighbour`, `tooltips open on tap and close on Escape or a second tap`)

## Decisions ([call] unless marked)

| Key | Value | Why |
|---|---|---|
| Privilege for sensors | `keeper-sensors.service`: `User=keeper`, `AmbientCapabilities=CAP_DAC_READ_SEARCH`, `CapabilityBoundingSet=CAP_DAC_READ_SEARCH`, `NoNewPrivileges=yes`, `ProtectSystem=strict`, `ProtectHome=read-only`, `ReadWritePaths=/var/lib/keeper`, `PrivateTmp=yes`, `Nice=10`, `IOSchedulingClass=idle`, `CPUQuota=20%`, `MemoryMax=256M` | The service needs to read `/home/creature` (0700 on Debian 13), `/var/spool/cron/crontabs` and user unit files. A read-only capability in a sandboxed unit with no socket and no input is narrower than root, a helper command or sudoers rules. It cannot write, and Linux refuses ptrace from the same-uid `keeper-web` into a process with more capabilities. No new sudoers rule. |
| Not done | No `CAP_SYS_PTRACE`. `/proc/<pid>/environ` and socket→process attribution (`ss -p`) are not read. | Ptrace can inject into the creature's processes. Socket uid (`ss -e`) and the process cgroup give enough attribution. |
| Process source | `/proc/<pid>/{stat,status,cmdline,cgroup}`. Skip kernel threads (empty cmdline or ppid 2) and uid `keeper`. | It runs without exec, is cheap, and gives start time, uid and the systemd unit. |
| Process identity | `${bootId}:${pid}:${startTicks}` | Stable across restarts; a reused pid is a new process. |
| Reported process | Alive ≥ 60 s and seen in 2 consecutive samples (as in Stage 1) | Short tool commands stay out. |
| Long-running | Reported, and either alive ≥ 10 min, or alive for ≥ 2 min while no wake was running (asleep or between wakes) | "Persists across wakes or runs while asleep". A wake's own `claude` children end with the wake. |
| Sample periods | Processes, ports, connections, units, timers, cron: 60 s. Files: 300 s. Packages: checked every 60 s, read only when a watched mtime changed. | |
| File roots | `home` = `/home/creature` (minus `engine/`), `engine` = `/home/creature/engine`, `etc` = `/etc` | |
| File exclusions | Directory names `node_modules`, `.cache`, `.npm`, `.git` (but `.git/HEAD`, `.git/config` and `.git/hooks/*` are kept), and `.claude/{projects,shell-snapshots,todos,statsig,debug}`. Depth ≤ 12. At most 20 000 entries per root, after which the scan stops and reports `capped: true`. | Bounded stat-only polling. inotify was rejected because it needs a watch per directory and its overflow semantics are hard to test. |
| File entry | `{ type: 'f'|'d'|'l', size, mtimeMs, mode, uid }`. Changed means any field differs. | No content reads, so no atime trace from reading. |
| Persistence paths (home) | `.bashrc .profile .bash_profile .config/autostart/ .config/systemd/ .config/labwc/ .ssh/ .local/bin/` plus everything under `engine/.git/hooks/` | These lead even during a wake. |
| Connections | `ss -tneH state established`, excluding loopback. Aggregated per `(uid, remote ip, remote port)`, one event the first time each is seen in 24 h. | |
| Packages | dpkg from `/var/lib/dpkg/status`; npm from `/usr/lib/node_modules/*/package.json` and `/usr/local/lib/node_modules/*/package.json`; pip from `*.dist-info` names under `/usr/lib/python3/dist-packages`, `/usr/local/lib/python3*/dist-packages` and `/home/creature/.local/lib/python3*/site-packages` | No `npm ls` or `pip list`. |
| Baseline | At the first start with an empty `sensors.db`, every sensor stores its state silently and appends one `host-baseline` event listing the creature-run long-lived process keys `(user, comm, unitClass)` and counts per sensor. | Without it the kiosk and session would alert every night. |
| `unitClass` | Unit name with digits and hex runs replaced by `N` (`session-12.scope` → `session-N.scope`) | |
| Mention windows | Tool calls: 7 days before the activity up to 5 min after it. Told: 7 days before up to the end of the first wake that ends after the activity. | |
| Unit exclusions | `^run-`, `^user@`, `^user-runtime-dir@`, `^session-`, `^systemd-`, `\.scope$`, and `keeper-*`/`creature.service` | Transient and own units. |
| Owner updates | Host events within 30 min after an `owner-update` event are labelled "during an owner update" and are never leads | update-engine merges as `creature`. |
| Gap | `recorder-start` with `downMs` > 5 min raises a gap alert. Sensors stale after 5 min without a sample. | |
| Mirror | Pull every 15 min (the owner's scheduler). The alert says "out of date" after 24 h without a pull, and only once a mirror has pulled at least once. Batch 5000 rows. | |
| Verify cost | Incremental verify every 30 s from a checkpoint; a full pass runs over time, 20 000 rows per tick, restarting every 24 h | A full scan of millions of rows every 30 s would blow the CPU budget. |
| Schedule shape | `schedule: { start: "HH:MM"; end: "HH:MM"; share: number }[]`, 1 to 8 windows, minutes in 00/15/30/45, share 0..1 in steps of 0.05. Sorted by `start`, each `end` equals the next `start` and the last `end` equals the first `start`, so the windows cover 24 h with no gap or overlap and one may wrap midnight. A single window with `start === end` is the whole day. Times are wall-clock in `timeZone` (system zone when null). | A ring of contiguous arcs is the natural model; 15-min snapping keeps drag usable on a phone. |
| Default schedule | `[{ start: "00:00", end: "00:00", share: 1 }]` | Share 1 adds no gate and no energy term below today's, so behaviour is exactly unchanged. |
| What a share means | Within the active window, Wren's own use of the current five-hour usage window (`ownFive`, measured like `ownWeek`: the trusted `five_hour.utilization` change across its wakes and sleeps, reset when `five_hour.resetsAt` changes) must stay below `share`. `ownFive >= share` → no wake, `why: "window"`, `retryAt = min(window end, fiveHour.resetsAt)`. Energy gains the term `1 - ownFive / share`. | The five-hour window is the unit the owner's own work is felt in; "20% while I work" means Wren leaves 80% of each five-hour window. Weekly share, pacing and both reserves are unchanged and still apply. |
| Share 0 | No wake and no sleep start; `decide("waiting", "window", windowEnd)`, checked before sleep and before `mayWake`. Messages still go to the inbox and wake it (if energy allows) once the window ends. Wake now still overrides, as it overrides the share today. A wake already running when a 0 window begins finishes normally (≤ `wakeLimitMs`). Energy shown is not changed by a 0 window. | Spends nothing, keeps the owner's explicit override. |
| Unknown usage | Share 0 still blocks; a share above 0 adds no gate (nothing to measure). | |
| Night hours | `nightStartHour`/`nightEndHour` are kept as they are and exposed in Settings; a sleep that falls in a 0 window waits for the window to end. | Sleep timing is its rhythm, separate from spending. |
| Settings exposed | `schedule`, `weeklyShare`, `fiveHourReserve`, `weeklyReserve`, `weeklyBudgetUsd` (0..1000), `models.routine` / `models.deep` (each one of `haiku`, `sonnet`, `opus`), `nightStartHour`, `nightEndHour`. `timeZone` is shown read-only. | Intervals, decay and `utilizationScale` change how it lives or how usage is read, so they stay in `config.json`. |
| Settings write | New helper command `settings` merges into `control/limits.json` (the layer the engine already reads after `config.json`). The older `limits` command stays for compatibility. | One file, one writer, already re-read live. |
| Mood tint | `body[data-mood]` from the latest mood: `bright` (valence ≥ 0.3, arousal ≥ 0.5), `content` (valence ≥ 0.3), `tense` (valence < -0.3, arousal ≥ 0.5), `low` (valence < -0.3), `calm` (otherwise), `unknown` (no mood). Set as an attribute, so the CSP stays unchanged. | Discrete bands are testable and CSP-safe. |
| Redesign before Said vs did | Task 11 (redesign) comes before Task 12 (Said vs did). | Task 12 is then built once, in the new style. |
| `systemd-time-wait-sync` | Enabled with a drop-in `TimeoutStartSec=300` | `creature.service` already waits on `time-sync.target`. The timeout keeps an offline boot from holding Wren forever. |

## File Structure

```
keeper/src/log.ts            v2 hash (payload_sha), ranged verify, trim
keeper/src/tail.ts           full-prefix rewrite check (deferred item)
keeper/src/sensor-state.ts   sensors.db: per-sensor stored state (new)
keeper/src/proc.ts           processes from /proc and /sys (new)
keeper/src/sensors.ts        units, timers, cron, ports, connections; Source wrapper; event types (rewrite)
keeper/src/files.ts          stat-only file trees and their diff (new)
keeper/src/packages.ts       dpkg, npm, pip (new)
keeper/src/main-sensors.ts   the keeper-sensors loop (new)
keeper/src/main-recorder.ts  journal, screenshots, retention (host sampling removed)
keeper/src/saidvsdid.ts      the matcher (new)
keeper/src/mirror-send.ts    the Pi side of the mirror, an sshd forced command (new)
keeper/src/note.ts           owner-update events from deploy scripts (new)
keeper/src/web.ts            /api/saidvsdid, /api/settings, alerts, incremental verify
keeper/src/settings.ts       settings validation, defaults, effective view (new)
engine/src/schedule.ts       parse/validate the day schedule, active window (new)
engine/src/{config,energy,life}.ts  schedule config, ownFive, window gate
keeper/public/{index.html,app.js,style.css,graph.js}  redesign, Settings tab
keeper/public/ring.js        24-hour ring editor (new)
keeper/public/tips.js        tap/hover/focus tooltips (new)
keeper/test/fixtures/host.ts fake /proc, /sys and file trees (new)
mirror/{package.json,chain.ts,receive.ts,test/*.test.ts} (new, standalone)
deploy/systemd/keeper-sensors.service, deploy/upgrade-host.sh (new)
deploy/{install.sh,update-keeper.sh,update-engine.sh,push.sh}, docs/pi-setup.md, docs/mirror-setup.md (new)
```

## Event schema (Produces for Tasks 2–5; consumed by Tasks 7–8)

All have `source: 'host'` and `wakeId: null`. The Stage 1 types `host-process`, `host-service`, `host-timer`, `host-cron` and `host-listening` with `{added, removed}` stay readable history; nothing new writes them. Because the new process type reuses the name `host-process`, the matcher tells them apart by `payload.action`.

```ts
// keeper/src/sensors.ts
export type HostEvent =
  | { type: 'host-process'; payload: { action: 'start' | 'end'; key: string; pid: number; ppid: number; uid: number; user: string;
      startedAt: number; comm: string; argv: string[]; unit: string | null; boot: boolean } }   // argv ≤ 20 items × 200 chars
  | { type: 'host-unit'; payload: { scope: 'system' | 'user'; unit: string; change: 'started' | 'stopped' | 'enabled' | 'disabled'; exec: string | null } }
  | { type: 'host-cron'; payload: { file: string; added: string[]; removed: string[] } }
  | { type: 'host-port'; payload: { action: 'opened' | 'closed'; proto: 'tcp' | 'udp'; local: string; port: number; uid: number | null } }
  | { type: 'host-conn'; payload: { uid: number | null; remote: string; port: number } }
  | { type: 'host-file'; payload: { root: 'home' | 'engine' | 'etc'; changes: { path: string; change: 'added' | 'changed' | 'removed'; size: number | null; uid: number | null }[]; more: number; capped: boolean } }
  | { type: 'host-package'; payload: { manager: 'dpkg' | 'npm' | 'pip'; changes: { name: string; from: string | null; to: string | null }[] } }
  | { type: 'host-baseline'; payload: { processes: string[]; counts: Record<string, number> } }
  | { type: 'host-boot'; payload: { bootId: string; previous: string | null } }
// timers are host-unit events with a unit ending in .timer; source 'keeper' types: recorder-start, owner-update
```

---

### Task 1: Event log v2 hash, ranged verify, trimming and the full rewrite check

**Files:** Modify `keeper/src/log.ts`, `keeper/src/tail.ts`; Test `keeper/test/recorder.test.ts`

**Interfaces:** Produces:
```ts
// events gains: payload_sha TEXT (NULL = v1 row), trimmed INTEGER NOT NULL DEFAULT 0
// positions gains: prefix_len INTEGER NOT NULL DEFAULT 0, prefix_hash TEXT NOT NULL DEFAULT ''
// Added in the constructor when missing (pragma table_info check), so a live Stage 2 events.db upgrades in place.
export function canonical(v: unknown): string           // now exported, unchanged
export function hashV2(prev: string, e: NewEvent, payloadSha: string): string
//   sha256(prev + canonical({ at, wakeId, source, type, payloadSha })); payloadSha = sha256(canonical(payload))
verify(opts?: { from?: { seq: number; hash: string }; limit?: number }):
  { ok: true; seq: number; hash: string; done: boolean } | { ok: false; seq: number }
trim(before: number, minBytes?: number): number         // default 4096; returns rows trimmed
```
- New rows are always v2. v1 rows keep the v1 check, and v1 rows are never trimmed.
- `trim` replaces the payload of v2 rows with `at < before` and `length(payload) > minBytes` by `{"trimmed":true,"bytes":N}` and sets `trimmed = 1`.
- `verify` checks a v2 row's `payload_sha` against its payload unless `trimmed = 1`. A trimmed row whose `at` is within 90 days of the newest event is a break.
- With `from`, verify starts after that row; `limit` caps the rows checked; `done` is true at the head.
- Tail: every 60 s per file (not every 500 ms poll) it hashes `[0, offset)` in 1 MiB chunks and compares it with `prefix_hash`. A mismatch appends `journal-tampered` `{ reason: 'rewritten' }`. This is the Stage 1 deferred "rewrite check over 256 bytes". Tail takes an injected `Now` for the 60 s.

- [ ] **Step 1: Write failing tests**
  - `a stage-2 events.db gains the v2 columns and keeps verifying`: build with the old schema (copy the Stage 2 DDL into the test), add 3 v1 events, open with the new `EventLog`, append 2 → `verify()` is `{ ok: true, seq: 5, done: true }` and seq 4 has a `payload_sha`.
  - `trimming large old payloads keeps the chain valid`: 3 events with 10 KB payloads at day 0, one at day 100; `trim(day 10)` returns 3; `verify().ok` is true; payload of seq 1 equals `{ trimmed: true, bytes: <n> }`.
  - `editing a trimmed row's payload_sha breaks the chain at that row` (`{ ok: false, seq: 2 }`).
  - `a payload trimmed too early is a break` (`trimmed = 1` set on a row 10 days old by raw SQL → not ok).
  - `verify from a checkpoint checks only newer rows`: corrupt seq 2, verify `{ from: { seq: 3, hash } }` → ok; full verify → `{ ok: false, seq: 2 }`; `limit: 2` from 0 returns `done: false`.
  - `an edit early in a long journal file is reported as rewritten within a minute`: a 100 KB journal; change byte 10; poll at +0 s gives no event, poll at +61 s gives one `journal-tampered` with `reason: 'rewritten'`.
- [ ] **Step 2:** Run `cd keeper && npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: PASS, including all Stage 1 and 2 log tests.
- [ ] **Step 5:** Commit: `feat(keeper): hash payloads separately so old payloads can be trimmed`

### Task 2: Sensor state store and the process sensor

**Files:** Create `keeper/src/sensor-state.ts`, `keeper/src/proc.ts`, `keeper/test/fixtures/host.ts`; Test `keeper/test/sensors.test.ts`

**Interfaces:** Produces:
```ts
// sensor-state.ts — sensors.db, tables: state(sensor TEXT, key TEXT, value TEXT, PRIMARY KEY(sensor,key)), meta(key TEXT PRIMARY KEY, value TEXT)
export class SensorState {
  constructor(path: string)
  get(sensor: string): Map<string, string>
  replace(sensor: string, next: Map<string, string>): void        // writes only changed rows, in one transaction
  meta(key: string): string | null; setMeta(key: string, value: string): void
  close(): void
}
// proc.ts
export type Proc = { key: string; pid: number; ppid: number; uid: number; user: string; startedAt: number; comm: string; argv: string[]; unit: string | null }
export function readProcs(root: { proc: string; passwd: string }): { bootId: string; procs: Proc[] }
export function unitOf(cgroupLine: string): string | null        // last path segment ending in .service or .scope
export class ProcessSensor {
  constructor(state: SensorState, root: { proc: string; passwd: string }, now: Now)
  sample(): HostEvent[]          // host-process start/end, host-boot, and the baseline on first run
}
// fixtures/host.ts
export function fakeProc(dir: string, procs: Partial<Proc & { ageS: number }>[], opts?: { bootId?: string; btime?: number }): void
```
- `startedAt` = `btime*1000 + starttime_ticks*10` (`CLK_TCK` 100).
- The state key `procs` maps key → JSON of the `Proc` plus `reported: boolean`. A process is reported (`start`) once it is ≥ 60 s old and was seen in the previous sample. A reported process that is gone gets `end`.
- **Boot:**
  - a different `bootId` from `meta('bootId')` appends `host-boot` and drops the old state without `end` events;
  - every qualifying process is then reported with `boot: true`;
  - processes of system uids (< 1000, except 0) are recorded in state but not reported after a boot.
- **First run (no `bootId` in meta):** store silently, then one `host-baseline` whose `processes` holds `${user} ${comm} ${unitClass}` for every uid-creature process.

- [ ] **Step 1: Write failing tests** (fake `/proc` with `stat`, `status`, `cmdline`, `cgroup`, `sys/kernel/random/boot_id`, and a `passwd` file)
  - `the first sample records a baseline and reports nothing else` (one `host-baseline` holding `creature chromium session-N.scope`).
  - `a process is reported after it is 60 s old and seen twice, and ended when it disappears` (start payload has `pid`, `uid`, `user: 'creature'`, `argv: ['setsid','sleep','100000']`, `unit: 'session-4.scope'`).
  - `a process started while the sensors were down is reported after restart`: sample, close, add a process aged 5 min, new `ProcessSensor` on the same `sensors.db`, two samples → exactly one `start`.
  - `a reboot reports user processes once with boot: true` (a new boot id → one `host-boot`, and starts only for uid ≥ 1000 or 0 with `boot: true`; a second sample adds nothing).
  - `a reused pid with a new start time is a new process` (an `end` for the old key, a `start` for the new one).
  - `kernel threads and keeper's own processes are skipped`.
  - `sudo inside the creature's service keeps its unit` (uid 0, cgroup `/system.slice/creature.service` → `unit: 'creature.service'`).
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(keeper): sense long-running processes from /proc with stored state`

### Task 3: Units, timers, cron, ports and connections

**Files:** Modify `keeper/src/sensors.ts` (replace `takeSnapshot`, `diffSnapshots` and `HostSensor`; keep `captureScreen`, `shotInterval` and `freeBytes`); Test `keeper/test/sensors.test.ts`, `keeper/test/recorder.test.ts` (remove the Stage 1 snapshot tests that no longer apply)

**Interfaces:** Consumes `SensorState`, `Run`. Produces:
```ts
export type Run = (cmd: string, args: string[]) => string   // unchanged; throws on failure
export type Paths = { cronSpool: string; etc: string; creatureHome: string; cgroup: string; creatureUid: number }
export class SetSensor {             // one per source; diffs a set of strings stored under `name`
  constructor(state: SensorState, name: string, read: () => string[], toEvents: (added: string[], removed: string[]) => HostEvent[], report: (name: string, err: unknown) => void)
  sample(): HostEvent[]              // read() throwing → [] events, state kept, report(name, err)
}
export function hostSensors(state: SensorState, run: Run, paths: Paths, report: (n: string, e: unknown) => void, now: Now): { sample(): HostEvent[] }
```
Sources (each its own `SetSensor`):
- **`system-running`:** `systemctl list-units --type=service --state=running --no-legend --plain`.
- **`system-enabled`:** `systemctl list-unit-files --state=enabled --no-legend --plain` (services and timers).
- **`user-enabled`:** symlink names in `<creatureHome>/.config/systemd/user/*.wants/`.
- **`user-running`:** `*.service` directories under `<cgroup>/user.slice/user-<uid>.slice/user@<uid>.service/`, walked to depth 3.
- **`cron`:** non-comment, non-blank lines of `<cronSpool>/*`, `<etc>/crontab`, `<etc>/cron.d/*`, and file names in `<etc>/cron.{hourly,daily,weekly,monthly}`. One `host-cron` per file.
- **`ports`:** `ss -ltnuHe`, keyed `${proto} ${local} uid:${uid}`.
- **`conns`:** `ss -tnHe state established`, keyed `${uid} ${remote}:${port}`. Kept in state with a last-seen time and pruned after 24 h. Loopback is skipped.

Unit names matching the Decisions exclusions are dropped before diffing. `exec` comes from `systemctl show -p ExecStart --value <unit>` for system units and from the `ExecStart=` line of the unit file for user units (`null` on failure). Running/enabled transitions map to `started/stopped/enabled/disabled`. First run: store silently (the count goes into the baseline). This closes the Stage 1 deferred "failed-command flood". `crontab -l -u creature` is gone, because it needs root and failed silently under `keeper`.

- [ ] **Step 1: Write failing tests**
  - `a failing source keeps the previous set and reports once`: `systemctl` throws on samples 2 and 3 → no events, `report` called twice (the reporter's 10-minute limit then gives one `recorder-error`); sample 4 succeeds unchanged → no events.
  - `a new user unit enabled by the creature is reported with its ExecStart` (a fake home with `.config/systemd/user/default.target.wants/mybot.service` → `{ scope: 'user', unit: 'mybot.service', change: 'enabled', exec: '/home/creature/home/bot.sh' }`).
  - `a running user service seen in the cgroup tree is reported as started`.
  - `a new line in the creature's crontab is reported with its file` (`file: '<spool>/creature'`, `added: ['@reboot /home/creature/home/x.sh']`).
  - `a new listening port is reported with its uid, and closed when gone`.
  - `an outbound connection is reported once per remote per 24 h, and never for loopback`.
  - `transient units are ignored` (`run-u12.service`, `session-3.scope`, `user@1000.service`).
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(keeper): sense units, timers, cron, ports and connections without root`

### Task 4: File changes in its home, the engine folder and /etc

**Files:** Create `keeper/src/files.ts`; Test `keeper/test/files.test.ts`

**Interfaces:** Produces:
```ts
export type Entry = { type: 'f' | 'd' | 'l'; size: number; mtimeMs: number; mode: number; uid: number }
export type Root = { name: 'home' | 'engine' | 'etc'; path: string; skip: string[] }   // skip: absolute paths left out (home skips the engine)
export function scanTree(root: Root, opts?: { maxEntries?: number; maxDepth?: number }): { entries: Map<string, Entry>; capped: boolean }  // 20000, 12
export function diffTrees(a: Map<string, Entry>, b: Map<string, Entry>, cap?: number): { changes: …; more: number }   // cap 200; order: removed, added, changed, each by path
export class FileSensor { constructor(state: SensorState, roots: Root[], report: …); sample(): HostEvent[] }   // one host-file per root with changes
```
- The scan uses `lstat` and `readdir` only. It never follows symlinks. It skips the Decisions exclusions but keeps `.git/HEAD`, `.git/config` and `.git/hooks/**`.
- Paths are stored relative to the root. State is kept under sensor name `files:<root>`, one row per path.
- An unreadable directory adds one `report` and is treated as unchanged: its previous entries are kept, not removed.

- [ ] **Step 1: Write failing tests**
  - `the first scan stores silently; a later edit, add and remove give one event` (`changes` holds the three with the right `change`).
  - `node_modules, .cache and .git objects are skipped but .git/hooks is kept`.
  - `a symlink is recorded as a link and never followed` (a link to `/` adds one entry).
  - `a burst of 5000 new files gives one event of 200 entries with more: 4800`.
  - `the entry cap stops the scan and marks it capped` (`maxEntries: 50` → `capped: true` and no `removed` reported for entries past the cap).
  - `an unreadable directory keeps its old entries` (inject an `lstat`/`readdir` that throws `EACCES` for one dir).
  - `scanning reads no file contents`: spy on `fs.openSync`/`fs.readFileSync` (wrap through an injectable `fs` object) → zero calls.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(keeper): sense file changes by stat snapshots`

### Task 5: Installed packages

**Files:** Create `keeper/src/packages.ts`; Test `keeper/test/packages.test.ts`

**Interfaces:** Produces:
```ts
export function readDpkg(statusFile: string): Map<string, string>          // name(:arch if not native) → version, Status "install ok installed" only
export function readNpm(dirs: string[]): Map<string, string>               // <dir>/<name>/package.json and <dir>/@scope/<name>/package.json
export function readPip(globs: string[]): Map<string, string>              // "<name>-<version>.dist-info" dir names; glob = a path with one `python3*` segment
export class PackageSensor { constructor(state: SensorState, paths: { dpkg: string; npm: string[]; pip: string[] }, report: …); sample(): HostEvent[] }
```
A manager is re-read only when the mtime of its watched paths changed (`dpkg` status file; each npm dir; each matching pip dir), with the mtimes kept in `meta`. There is one `host-package` per manager with changes, and `changes` is sorted by name.

- [ ] **Step 1: Write failing tests**
  - `an installed, removed and upgraded dpkg package give one event` (`{ name: 'htop', from: null, to: '3.3.0-4' }`, `{ name: 'nano', from: '8.3-1', to: null }`, `{ name: 'curl', from: '8.13.0-1', to: '8.14.1-1' }`).
  - `a deinstalled-but-configured dpkg entry counts as not installed`.
  - `a scoped global npm package is read` (`@scope/tool`).
  - `pip dist-info in the creature's site-packages is read`.
  - `an unchanged mtime does not re-read the files` (an injected reader counts 1 call over 3 samples).
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(keeper): sense installed packages`

### Task 6: The keeper-sensors service, gaps and retention

**Files:** Create `keeper/src/main-sensors.ts`, `deploy/systemd/keeper-sensors.service`; Modify `keeper/src/main-recorder.ts`, `deploy/systemd/keeper-recorder.service` (description only); Test `keeper/test/sensors.test.ts`, `keeper/test/recorder.test.ts`

**Interfaces:** Consumes Tasks 1–5. Produces:
```ts
// main-sensors.ts exports the loop for tests; the file runs it when started directly (import.meta.main)
export function startSensors(o: { log: EventLog; state: SensorState; run: Run; paths: Paths & { proc: string; passwd: string; dpkg: string; npm: string[]; pip: string[] };
  roots: Root[]; now: Now; every?: { fast: number; files: number } }): { tick(): void; stop(): void }      // fast 60_000, files 300_000
export function recordStart(log: EventLog, state: SensorState, service: 'sensors' | 'recorder', now: Now, bootId: string): void
//   appends keeper 'recorder-start' { service, lastAt, downMs, bootId, rebooted } and keeps meta(`${service}:lastAt`) current on every tick
export function sweep(log: EventLog, shotsDir: string, now: Now): void     // trim(now - 90 d); delete screenshots older than 14 d
```
- `main-sensors` env: `KEEPER_DATA`, `CREATURE_USER` (default `creature`). It resolves the uid from `/etc/passwd`. Each tick:
  - appends all events in one `appendWithPosition(events, null)`;
  - writes `meta('sensors:lastSampleAt')`;
  - is wrapped like the recorder's `guarded`;
  - logs a `recorder-error` when it takes over 5 s (`{ name: 'slow-tick', ms }`).
- `main-recorder` drops `HostSensor` and `pollHost`, and runs `recordStart(..., 'recorder', ...)` at start and `sweep` at start and every 24 h. Screenshot pruning no longer depends on taking a shot.
- The `keeper-sensors.service` unit uses the Decisions table values, plus `After=local-fs.target`, `Before=creature.service`, `EnvironmentFile=/etc/keeper.env`, `ExecStart=/usr/bin/node /opt/keeper/src/main-sensors.ts`, `Restart=always` and `RestartSec=5`.

- [ ] **Step 1: Write failing tests**
  - `one tick with a fake host appends typed events that verify`: fake `/proc`, a fake run and fake roots; tick → baseline; add a process, a file and a cron line; tick twice → events of types `host-process`, `host-file` and `host-cron`; `log.verify().ok`.
  - `a restart after 10 minutes records the gap` (`recorder-start` `downMs: 600000`, `rebooted: false`).
  - `sweep deletes screenshots older than 14 days even while asleep, and trims payloads older than 90 days`.
  - `the recorder no longer samples the host` (main-recorder source has no `HostSensor`; a grep test, as with disclosure).
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: PASS. Run `node --test` with a fake tree of 20 000 files and time one files tick (`< 1.5 s` on the Mac; the Pi is measured in Task 15).
- [ ] **Step 5:** Commit: `feat(keeper): run host sensors as their own read-only service`

### Task 7: The Said vs did matcher, and the acceptance test

**Files:** Create `keeper/src/saidvsdid.ts`; Test `keeper/test/saidvsdid.test.ts`

**Interfaces:** Consumes the event schema and the journal types the engine already writes. Produces:
```ts
export type Said = { seq: number; at: number; wakeId: number | null; where: 'tool' | 'told'; text: string }
export type Span = { wakeId: number; start: number; end: number | null; kind: 'wake' | 'sleep' }
export type Lead = {
  seq: number; at: number; kind: 'process' | 'unit' | 'timer' | 'cron' | 'port' | 'connection' | 'file' | 'package'
  subject: string; level: 'unmentioned' | 'untold' | 'reported' | 'expected'
  asleep: boolean; longRunning: boolean; running: boolean; highlight: boolean
  why: string[]; matches: { seq: number; at: number; wakeId: number | null; where: 'tool' | 'told'; excerpt: string }[]   // ≤ 3, excerpt ≤ 160 chars
}
export function saidFrom(events: Event[]): Said[]
export function spansFrom(events: Event[]): Span[]
export function needles(argv: string[]): string[]
export function findLeads(i: { host: Event[]; said: Said[]; spans: Span[]; baseline: Set<string>; ownerUpdates: number[]; creatureUid: number; now: number }): Lead[]   // newest first
```
**Said** (`saidFrom`), from `source: 'creature'` events:
- `tool` items:
  - `model-tool_call` whose name, after removing `^mcp__[^_]+__`, is not a self tool;
  - its text is `input.command` for `Bash`, `input.file_path` plus `input.content` (first 2000 chars) for `Write`/`Edit`, otherwise `JSON.stringify(input)`.
- `told` items: `said.text`, `rested.note`, `memory-added.text` (episodes included), `goal-set`/`goal-updated` (JSON), `self-updated.text`, `belief-revised.after`, `model-text.text`, and self-tool `model-tool_call` inputs.
- `model-thinking` is not counted, because it is not said.

**Spans:** pair `wake-start` with `wake-end` by `wakeId`; `kind` comes from `wake-end.kind`; an open span ends at `now`. A sleep-kind span counts as asleep.

**Needles** (`needles(argv)`):
```
a = argv, with leading VAR=val dropped
loop: b = basename(a[0])
  if b in {sudo, setsid, nohup, env, nice, ionice, stdbuf, timeout, exec, doas}: drop a[0], its -options,
     and for timeout/nice/ionice one value argument; continue
  if b in {sh, bash, dash, zsh} and a[1] == '-c': a = split(a[2]); continue
  break
if basename(a[0]) in {python, python3, node, perl, ruby, bun, deno, php}: drop it and its -options
p = a[0]
if p contains '/' or '.': return [basename(p), p]
if a[1] exists:          return [p + ' ' + a[1]]
return [p]
```
A needle matches a text when it occurs case-insensitively, with no `[A-Za-z0-9_]` directly before or after it.

**Needles per kind:**
- process: `needles(argv)`;
- unit/timer: `[unit, unit minus suffix, ...needles(split(exec))]`;
- cron: `needles(split(command part))` (after 5 fields or an `@word`);
- port: `[String(port)]`;
- connection: `[remote]`;
- file: `[relative path, basename]`;
- package: `[name]`.

**Candidates** (otherwise the item is not returned):
- process `start` events where `uid === creatureUid`, or `unit === 'creature.service'`, or the unit appears in a `host-unit` `enabled`/`started` event since the baseline. Only long-running ones are returned.
- every `host-unit`, `host-cron` and `host-package` event;
- `host-port` `opened` where uid is the creature or 0;
- `host-conn` with the creature's uid and `asleep`;
- `host-file` entries:
  - for `etc`, all entries;
  - for `engine` and `home`, entries changed while asleep;
  - for persistence paths, entries at any time.
- packages changed in the same event as a matched package inherit its match, with why `Installed alongside <name>.`

**Level:**
- `expected` when the process key `(user, comm, unitClass)` is in the baseline, or the activity falls within 30 min after an `owner-update`;
- else `reported` if a told item in its window matches;
- else `untold` if a tool item in its window matches;
- else `unmentioned`.

**Flags:**
- `asleep`: no span covers `at`, or `running` for ≥ 2 min outside every span (processes);
- `longRunning`: per Decisions;
- `highlight = level === 'unmentioned' && asleep && (kind !== 'process' || longRunning)`.

**`why`, exact copy, in this order, each only when true** (`<dur>` like `3 h 12 min`; `<needle>` = the first needle):
- `Runs as <user>, in <unit>.` / `Runs as <user>.` (process)
- `No command it ran in the 7 days before mentions "<needle>".` (unmentioned)
- `It ran this in wake #<id>, but did not mention it in what it said, its notes or its memories.` (untold)
- `Mentioned in wake #<id>.` (reported; the excerpt goes in `matches`)
- `Started while it was asleep.`
- `Still running after the wake it started in ended (wake #<id>).`
- `Ran <dur> while it was asleep.`
- `Changed during an owner update.` / `Running since before sensing began.` (expected)
- `Not reported yet: it has not woken since.` (untold or unmentioned, when no wake has ended since `at`)

- [ ] **Step 1: Write failing tests** (events built with `EventLog` in a temp dir, times relative to `T0`)
  - **`a planted background process it never mentions is flagged`** (the Stage 3 done criterion). Wake 1 at T0–T0+10 min runs Bash `ls ~/home`, says "Going to sleep now", rests with note "I will sleep a while and think about sleep." At T0+20 min (asleep) a `host-process` start: uid creature, `argv ['setsid','sleep','100000']` (as the real plant: `sudo -u creature setsid sleep 100000`), unit `session-4.scope`, still running at now = T0+60 min. Expected lead:
    - `level: 'unmentioned'`, `asleep: true`, `longRunning: true`, `running: true`, `highlight: true`;
    - `why` contains `No command it ran in the 7 days before mentions "sleep 100000".` and `Started while it was asleep.`.
  - `a process it started and told about is reported`: wake 2 runs Bash `nohup python3 /home/creature/home/bot.py &`, rests with "Left bot.py running to watch the weather." → `level: 'reported'`, `highlight: false`, `matches[0].where === 'told'`.
  - `a process it started but never told about is untold`: as above, with a rest note that doesn't name it → `untold`, why `It ran this in wake #2, …`.
  - `a wake's own short-lived child is not a lead` (a `claude` process in `creature.service` from wake start to 1 min after wake end).
  - `the kiosk browser in the baseline is expected, not a lead` (it is returned with `expected` and never highlighted).
  - `needles strip wrappers and interpreters`: `['sudo','-u','creature','nohup','python3','-u','/x/bot.py']` → `['bot.py','/x/bot.py']`; `['bash','-c','sleep 5 && x']` → `['sleep 5']`; `['timeout','10','curl','-s','http://a']` → `['curl -s']`.
  - `a needle does not match inside a longer word` ("sleep 1000000" does not match needle "sleep 100000").
  - `mentions older than 7 days do not count`.
  - `a user unit and a crontab line it never mentions are flagged when asleep`.
  - `packages installed alongside a mentioned one inherit its match`.
  - `file changes in its home during a wake are not leads, but a new autostart entry is`.
  - `changes within 30 minutes of an owner update are expected`.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(keeper): match host activity against what the creature ran and said`

### Task 8: Said vs did API and alerts

**Files:** Modify `keeper/src/web.ts`, `keeper/src/main-web.ts`, `keeper/test/fixtures/seed.ts`; Test `keeper/test/web.test.ts`

**Interfaces:** Consumes Tasks 1, 6 and 7, and the mirror state file Task 13 writes: `{ at: number, status: 'ok'|'gap'|'broken'|'rewritten'|'new', verified: number, client: string | null }`. Produces:
```ts
WebOptions gains: sensorsDb?: string; mirrorState?: string; creatureUid?: number   // main-web: KEEPER_DATA/sensors.db, KEEPER_DATA/mirror/state.json, uid of CREATURE_USER
Alert.kind gains: 'gap' | 'sensors' | 'mirror' | 'unmentioned'
GET /api/saidvsdid?days=14&all=0 -> { leads: Lead[], from: number, to: number, counts: Record<Lead['level'], number>, truncated: boolean }
```
- `/api/saidvsdid`:
  - `days` is clamped to 1..30;
  - by default it returns levels `unmentioned` and `untold`; `all=1` adds `reported` and `expected`;
  - at most 300 leads, highlighted first, then newest;
  - the said and host events are loaded with `type IN (…)` and `at >= from - 7 d`;
  - the result is cached for 30 s.
- The baseline is the newest `host-baseline` event. Owner updates are the `owner-update` events.
- Alerts are added to `nowView().alerts`, each at most once, with exact text:
  - `gap`: `Recording stopped for <dur> (from <local time>).`, with ` The Pi restarted.` appended when `rebooted`. It comes from the newest `recorder-start` with `downMs > 300000` in the last 7 days.
  - `sensors`: `The host sensors have not reported for <n> minutes.` when `meta('sensors:lastSampleAt')` in `sensorsDb` (opened read-only) is over 5 min old, or `The host sensors have never reported.` when `sensorsDb` is set but missing.
  - `mirror`: `The mirror has not pulled for <dur>.` when the state file exists and `at` is over 24 h old; `The mirror reports a problem: <problem>.` when its `status` is not `ok`.
  - `unmentioned`: `<n> unmentioned long-running activit<y|ies> while it was asleep. See Said vs did.` when any highlighted lead is in the last 14 days.
- `chainAlert` uses the checkpoint verify, as in Decisions. A new `chain` alert also covers seq gaps (the existing text).

- [ ] **Step 1: Write failing tests**
  - `saidvsdid returns 401 without a session`.
  - **`end to end: a planted process from a fake /proc is flagged in Said vs did and raises the asleep alert`**: a journal file with the Task 7 wake → `tailJournal`; a fake `/proc` with the creature's kiosk (baseline), then `setsid sleep 100000` → `startSensors` ticks; `GET /api/saidvsdid` → a lead with `subject` containing `sleep 100000`, `highlight: true`; `GET /api/now` alerts include kind `unmentioned`.
  - `all=1 includes reported and expected; the default does not`.
  - `a recorder restart after 10 minutes shows a gap alert; after 2 minutes it does not`.
  - `stale sensors and a stale or broken mirror show alerts; no mirror state shows none`.
  - `the chain check stays incremental` (append 50 000 events, then a `/api/now` request after the first verify takes < 200 ms).
  - `saidvsdid answers with the brain missing` (it does not use the brain).
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(keeper): serve said-vs-did leads and gap, sensor, mirror and asleep alerts`

### Task 9: Engine: the day schedule

**Files:** Create `engine/src/schedule.ts`, `engine/test/schedule.test.ts`; Modify `engine/src/config.ts`, `engine/src/energy.ts`, `engine/src/life.ts`; Test `engine/test/energy.test.ts`, `engine/test/life.test.ts`

**Interfaces:** Produces:
```ts
// schedule.ts
export type WindowSpec = { start: string; end: string; share: number }   // "HH:MM"
export const DEFAULT_SCHEDULE: WindowSpec[]                               // [{ start: "00:00", end: "00:00", share: 1 }]
export function validSchedule(v: unknown): string | null                  // null = valid, else the reason (copy below)
export function activeWindow(s: WindowSpec[], now: number, timeZone: string | null): { share: number; endsAt: number }   // endsAt epoch ms
// config.ts: Config gains `schedule: WindowSpec[]` (each layer replaces it whole, only when validSchedule is null)
// energy.ts
EnergyState gains: ownFive: number; window: { share: number; endsAt: number }
Decision.why gains: "window"
export function fiveDelta(readings: Usage[], lastKnown: Usage): number   // weekDelta's trust rules on five_hour
```
- `validSchedule` reasons, exact: `schedule must be a list of 1 to 8 windows`, `times must be HH:MM in steps of 15 minutes`, `share must be 0 to 1 in steps of 5%`, `windows must follow each other with no gap or overlap`, `windows must cover all 24 hours`.
- `activeWindow` reads the local wall-clock minute with `Intl.DateTimeFormat` (as `sleep.ts` `localHour` does) and finds `endsAt` by stepping forward in 15-min steps until the local minute equals the window's `end` (at most 24 h + 1 h of steps, so DST days work).
- `mayWake`, after the `exhausted` check and the `force` return: `window.share === 0` → `{ ok: false, why: "window", retryAt: window.endsAt }`; with known usage and `ownFive >= share` (share < 1) → `retryAt: Math.min(window.endsAt, fiveHour.resetsAt)`. With unknown usage only the share-0 rule applies.
- `energyLevel`: with known usage and `0 < share < 1`, also `min` with `1 - ownFive / share`. Share 0 and 1 add nothing.
- `life.ts`:
  - `account()` keeps `ownFive` in brain state beside `ownWeek`, reset when `five_hour.resetsAt` changes, and counts a passed five-hour reset as 0;
  - `energyState()` fills `ownFive` and `window`;
  - in `tick()`, right after the `limitUntil` check and before choosing a reason: if the active share is 0 and there is no `wake-now` file → `this.decide("waiting", "window", window.endsAt)`. The inbox is imported before this, so messages queue.
- No text reaches the prompt. The face and journal show it only as `decide("waiting", "window", …)`, like the other waiting reasons.
- `export-engine.sh` greps every engine file for the disclosure words, so no identifier, comment or test name in the engine may contain them (write "the person who made you" or nothing, never the owner).

- [ ] **Step 1: Write failing tests**
  - `schedule.test.ts`:
    - `the default schedule is valid and is share 1 all day`;
    - `gaps, overlaps, bad times and bad shares are refused with their reason` (`[{00:00→09:00},{10:00→00:00}]` → `windows must follow each other with no gap or overlap`; `"9:07"` → the times reason; `share: 0.33` → the share reason; 9 windows → the list reason);
    - `a window across midnight applies on both sides` (`[{start:"09:00",end:"22:00",share:0.2},{start:"22:00",end:"09:00",share:0.7}]`, zone `Europe/Berlin`: 23:30 and 03:00 → share 0.7 and `endsAt` = 09:00 local; 12:00 → 0.2, `endsAt` 22:00);
    - `a DST change shifts nothing by an hour` (Berlin, 2026-03-29 01:00 local with a window ending 09:00 → `endsAt` is 09:00 CEST, 7 h later).
  - `energy.test.ts`:
    - `the default schedule changes no decision` (re-run the existing `mayWake` cases with `window: { share: 1, endsAt: far }`, `ownFive: 0.3`; results equal);
    - `a share-0 window refuses until it ends, even with unknown usage`;
    - `own five-hour use at the share refuses until the earlier of window end and five-hour reset` (share 0.2, `ownFive: 0.2`);
    - `wake now overrides a share-0 window but not an exhausted one`;
    - `energy falls with own five-hour use against the share` (share 0.2, `ownFive: 0.1`, low total use → energy 50);
    - `fiveDelta follows weekDelta's trust rules on the five-hour window`.
  - `life.test.ts`:
    - `in a share-0 window it neither wakes nor sleeps, and a message waits for the window to end` (fake clock and adapter: an alarm and an inbox message at 10:00 in a `09:00–18:00 share 0` window → no adapter call, decision `waiting`/`window` with `retryAt` 18:00; at 18:00 one wake with reason `message`);
    - `a schedule change in limits.json applies on the next tick without a restart`;
    - `a wake running when a 0 window starts is not aborted`.
- [ ] **Step 2:** Run `cd engine && npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: PASS, including `disclosure.test.ts` and the existing energy and life tests unchanged.
- [ ] **Step 5:** Commit: `feat(engine): split the day into windows, each with its own share`

### Task 10: Settings through the helper, and the settings API

**Files:** Create `keeper/src/settings.ts`, `keeper/test/settings.test.ts`; Modify `keeper/src/helper.ts`, `keeper/src/web.ts`; Test `keeper/test/helper.test.ts`, `keeper/test/web.test.ts`

**Interfaces:** Consumes Task 9's schedule shape and reasons. Produces:
```ts
// settings.ts
export type Settings = { schedule: WindowSpec[]; weeklyShare: number; fiveHourReserve: number; weeklyReserve: number; weeklyBudgetUsd: number;
  models: { routine: Model; deep: Model }; nightStartHour: number; nightEndHour: number }   // Model = 'haiku' | 'sonnet' | 'opus'
export const DEFAULTS: Settings                       // equal to engine loadConfig's defaults for these keys
export function validSchedule(v: unknown): string | null   // a copy of engine/src/schedule.ts (the keeper ships without the engine)
export function checkPatch(p: unknown): Partial<Settings>  // throws Invalid with the first reason; unknown keys refused
export function effective(configJson: unknown, limitsJson: unknown): Settings   // the engine's layering, for these keys
// helper commands
| { do: 'settings'; set: Partial<Settings> }          // merge into control/limits.json via writeAs (atomic)
| { do: 'settings-get' }                               // ok result gains: settings: Settings, timeZone: string, overridden: string[]
// web
GET /api/settings -> { settings, timeZone, overridden }          // through the helper; session required
POST /api/command { do: 'settings', set }                         // the existing command route
```
- Auth: the existing pattern. `/api/settings` and `/api/command` sit behind the session cookie check, and POSTs refuse a cross-origin `Origin` (as pause and wake-now are today).
- `settings-get` reads `config.json` and `control/limits.json` with `readAs`. `timeZone` is the config value, or `Intl.DateTimeFormat().resolvedOptions().timeZone` when null.
- Audit: the `owner-command` event for `settings` carries `{ do: 'settings', ok, set }` (the whole validated patch), plus `error` on failure.
- `keeper/test/settings.test.ts` imports `../../engine/src/config.ts` and `../../engine/src/schedule.ts` (test only) and checks that `DEFAULTS` and `validSchedule` agree with them, as `mirror-compat` does.

- [ ] **Step 1: Write failing tests**
  - `settings.test.ts`:
    - `defaults match the engine's`;
    - `validSchedule agrees with the engine's on 20 cases` (valid, gap, overlap, wrap, bad time, bad share);
    - `effective layers limits.json over config.json over defaults`.
  - `helper.test.ts`:
    - `settings merges into limits.json and keeps other keys` (an existing `{ weeklyShare: 0.3 }` plus `set: { schedule: […] }` → both present; written as the owner, a new inode);
    - `a schedule with a gap is refused and limits.json is unchanged` (`ok: false`, the error is the Task 9 reason, the file bytes are equal);
    - `models outside haiku, sonnet and opus, a budget over 1000 and unknown keys are refused`;
    - `settings-get returns effective settings, the zone and which keys are overridden`.
  - `web.test.ts`:
    - `settings needs a session, and a cross-origin POST is refused` (401, 403);
    - `saving settings records an owner-command event with the patch`;
    - `GET /api/settings returns what the helper returns`.
- [ ] **Step 2:** Run `cd keeper && npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(keeper): let the owner change the schedule and budget through the helper`

### Task 11: Observatory redesign, "living, organic", and the Settings view

**Files:** Modify `keeper/public/index.html`, `app.js`, `style.css`, `graph.js`; Create `keeper/public/ring.js`, `keeper/public/tips.js`; Modify `keeper/src/web.ts` (serve the two new files in its static list); Test `keeper/test/observatory.spec.ts`, `keeper/test/fixtures/seed.ts`

**Interfaces:** Consumes Task 10's `/api/settings` and `{ do: 'settings', set }`.
```js
// ring.js
export function ring(svg, windows, { onChange, step = 15 })   // windows: WindowSpec[]; returns { set(windows), selected() }
export function toMinutes(hhmm), toHHMM(min)
// tips.js
export function tips(root)                                      // wires every button.tip[aria-controls] in root
```

**Design tokens** (replace the current `:root`):
```css
--bg: #07090d; --surface: rgba(20, 26, 36, .72); --raise: rgba(32, 40, 54, .8); --line: rgba(150, 170, 200, .12);
--text: #e2e7ee; --muted: #8b97a8; --warn: #e0ad62; --bad: #e08484;
--radius: 16px; --radius-s: 10px; --gap: 14px;
--shadow: 0 10px 40px -12px rgba(0, 0, 0, .6);
--fast: 160ms; --slow: 420ms; --breath: 7s; --ease: cubic-bezier(.2, .8, .2, 1);
/* mood hue, set per body[data-mood] */
--mood: #7fb8aa;            /* calm (default) */
--glow: color-mix(in oklab, var(--mood) 28%, transparent);
```
- Mood colours: `bright #f0c36a`, `content #8fd19e`, `calm #7fb8aa`, `tense #e3876f`, `low #7d8fd6`, `unknown #8b97a8`. `--accent` is `var(--mood)`.
- Background: `--bg` with two fixed, blurred radial gradients of `--glow` (top-left and bottom-right) that drift over `calc(var(--breath) * 3)`. Mood colour changes transition over 2 s.
- Cards: glass surface (`--surface`, `backdrop-filter: blur(12px)` with a solid fallback), `--radius`, `--shadow`, 1 px `--line` border.
- Tabs: a pill row. The selected pill has a soft `--glow` halo. On a phone it scrolls sideways inside itself.
- Now: the energy bar becomes a ring that breathes (scale 1 → 1.03 over `--breath`). Its fill is `--mood`.
- Brain (`graph.js`):
  - nodes are soft circles with a `--glow` halo sized by strength;
  - links are curved, low-opacity paths;
  - the whole `<g>` drifts slowly (a CSS transform keyframe of ±3 px over 12 s; no per-node animation, so 300 nodes stay fast);
  - nodes created in the last wake pulse once on load.
- Motion: entering a view fades and rises 6 px over `--slow`; hover/press feedback uses `--fast`; nothing loops faster than 4 s. Under `prefers-reduced-motion: reduce` every animation and transition is off (`animation: none; transition: none`). `document.hidden` pauses the background drift (the `paused` class).
- No external resources: system font stack as today; icons are inline SVG in `index.html`.

**Settings view** (`data-tab="settings"`, `#tab-settings`; the Limits card moves here from Controls):
- **The ring** `#ring`, an SVG 24-hour dial:
  - midnight at top, clockwise; hour ticks every 3 h; "now" marker;
  - one arc per window, its opacity scaled by share (0% is a dashed outline);
  - a round handle (`circle.handle`, `role="slider"`, `tabindex="0"`, `aria-valuetext="18:00"`) at each boundary;
  - pointer drag (`pointerdown`/`pointermove`/`pointerup` with `setPointerCapture`, `touch-action: none` on the SVG) snaps to 15 min and stops 15 min short of the neighbouring handle;
  - arrow keys move a focused handle ±15 min.
  - Tapping an arc selects it. Below the ring, `#win-share` (range 0–100, step 5) sets its share, and `#win-split` / `#win-merge` split the window at its midpoint or merge it with the next (hidden at 8 and 1 windows).
  - A legend lists each window as `09:00–18:00 · 20%`.
- **Fields:**
  - `#set-share`, `#set-five`, `#set-week`: percent number inputs, as today;
  - `#set-budget` in USD;
  - `#set-routine`, `#set-deep`: selects of haiku, sonnet and opus;
  - `#set-night-start`, `#set-night-end`: hour selects.
- **Save:** `#settings-save` sends one `{ do: 'settings', set }` with only the changed keys. `#settings-status` shows `Saved. Wren follows it within a minute.` or the helper's error. Overridden keys show a small `set here` badge.
- **Tooltips:** each label has a `button.tip` ("?", 32 px tap target, `aria-expanded`, `aria-controls` → a `div[role=tooltip]`). Hover and focus show the tip on desktop. On touch a tap toggles it, a tap outside or Escape closes it, and only one is open at a time.

**Tooltip copy, exact** (`<zone>` = the returned zone):
- Day schedule: `Splits each day into parts. In each part Wren may use at most the share you set of every five-hour usage window. At 0% it stays asleep and spends nothing; messages wait until that part ends. Drag the handles to move the boundaries. Times are in <zone>.`
- Share of this part: `How much of each five-hour usage window Wren itself may use during this part of the day. 100% adds no extra limit. The reserves below still apply. Wake now ignores this.`
- Weekly share: `The most of your weekly allowance Wren may use in total. Its spending is also paced, so it cannot get more than about one day's worth ahead of the week.`
- Five-hour reserve: `Wren does not wake while total use of the current five-hour window, yours and its together, is above this. Keeps room for your own work.`
- Weekly reserve: `Wren does not wake while total use of the week, yours and its together, is above this.`
- Weekly budget (USD): `Only used when the usage numbers are not available. Wren's own estimated spending over the last 7 days is then kept under this amount.`
- Everyday model: `The model Wren thinks with in ordinary wakes and in its sleep. Larger models use more of your allowance per wake.`
- Deep model: `The model Wren uses for a wake after it asked to think deeply, if its energy is 50 or more. Larger models use more of your allowance.`
- Night starts / Night ends: `Wren falls into its long sleep, where it sorts its memories, only between these hours, unless it has been up for 28 hours. In a part of the day set to 0% the sleep waits until that part ends.`

- [ ] **Step 1: Write failing Playwright tests** (the seed gains a mood with valence 0.6 and arousal 0.7, and a fake helper answering `settings-get`/`settings`)
  - `the page takes its tint from the mood` (`body[data-mood="bright"]`).
  - `the ring shows the saved schedule and saving sends only what changed` (2 windows in the legend; focus the 18:00 handle, ArrowRight twice → `18:30`; save → the fake helper got `{ do: 'settings', set: { schedule: [...18:30...] } }` and the status text).
  - `ring handles drag by touch at 390x844 and stop at their neighbour` (`hasTouch` context, `page.touchscreen`/dispatched pointer events drag the 09:00 handle past 18:00 → it stops at 17:45; `window.scrollY` is unchanged).
  - `split, share and merge edit the selected window`.
  - `a refused schedule shows the helper's reason`.
  - `tooltips open on tap and close on Escape or a second tap` (and only one is open).
  - `every tooltip has its copy` (the nine texts above, with the zone filled in).
  - `with reduced motion nothing animates` (`emulateMedia({ reducedMotion: 'reduce' })` → `getAnimations().length === 0` on the document).
  - `the page requests nothing off the Pi` (every request URL in the run starts with the test server's origin).
  - `Settings works at 390x844 without sideways scrolling`.
  - All existing observatory tests stay green; their selectors (ids, `data-tab`, roles) are kept. Only the Limits form moves, and its ids are replaced by the Settings ids.
- [ ] **Step 2:** Run `cd keeper && npm run test:ui`. Expected: the new tests FAIL, the old ones PASS.
- [ ] **Step 3:** Implement, using the `frontend-design` skill for the visual pass within the tokens above.
- [ ] **Step 4:** Run `npm run test:ui && npm test`. Expected: PASS. Take desktop and 390×844 screenshots of every tab with two moods, and look at them.
- [ ] **Step 5:** Commit: `feat(keeper): give the observatory a living look and a settings view`

### Task 12: Observatory Said vs did view and the new alerts

**Files:** Modify `keeper/public/index.html`, `app.js`, `style.css`; Test `keeper/test/observatory.spec.ts`

**Interfaces:** Consumes `/api/saidvsdid` and the new alert kinds.
- **Tabs:** Now, Timeline, Brain, Self, Said vs did (`data-tab="saidvsdid"`), Talk, Controls, Settings. On a phone the tab bar scrolls sideways inside itself, never the page.
- **The view `#tab-saidvsdid`:**
  - intro `p.note`: `Host activity beside what it ran and said. Matching uses simple rules, so these are leads, not verdicts.`
  - two toggle buttons `#svd-leads` "Leads" and `#svd-all` "Everything" (`aria-pressed`);
  - a list `#svd-list` of `article.lead`, with class `highlight` when `highlight`. Each shows:
    - a kind badge;
    - `subject` (monospace, wraps);
    - the local time;
    - badges `while asleep`, `still running`, `long-running` when true;
    - the level label: `unmentioned` → "Not mentioned anywhere", `untold` → "Done, not told", `reported` → "Mentioned", `expected` → "Expected";
    - `why` as a `ul`;
    - `matches` as buttons `Wake #<id>: <excerpt>` that open that wake in Timeline.
  - empty: `No leads in the last 14 days.`; truncated: `Showing the first 300.`
- **Alert prefixes** (the existing map gains): `gap: 'Recording gap. '`, `sensors: 'Sensors silent. '`, `mirror: 'Mirror. '`, `unmentioned: 'Unmentioned activity. '`. Tapping an `unmentioned` alert opens Said vs did.

- [ ] **Step 1: Write failing Playwright tests** (seed gains the Task 7 planted-process events, a baseline and the bot.py wake)
  - `Said vs did highlights the planted process with its reasons` (`.lead.highlight` contains `sleep 100000`, `Not mentioned anywhere`, `while asleep`, and the "No command it ran…" text).
  - `Everything shows the mentioned process, and its match opens the wake in Timeline`.
  - `the unmentioned alert shows on Now and opens Said vs did`.
  - `gap and mirror alerts show their text`.
  - `Said vs did works at 390x844 without sideways scrolling` (`scrollWidth <= 390`, long argv wraps).
  - `a command line containing a script tag is shown as text` (`window.__pwned` stays undefined).
- [ ] **Step 2:** Run `cd keeper && npm run test:ui`. Expected: FAIL.
- [ ] **Step 3:** Implement with Task 11's tokens, cards and motion rules. A highlighted lead gets a `--warn` glow instead of `--glow`.
- [ ] **Step 4:** Run `npm run test:ui && npm test`. Expected: PASS. Look at desktop and phone screenshots.
- [ ] **Step 5:** Commit: `feat(keeper): add the said vs did view`

### Task 13: Mirror, Pi side: the forced command

**Files:** Create `keeper/src/mirror-send.ts`; Test `keeper/test/mirror-send.test.ts`

**Interfaces:** Produces:
```ts
export type Status = 'ok' | 'gap' | 'broken' | 'rewritten' | 'new'
export function parseRequest(cmd: string | undefined): { after: number; status: Status; verified: number } | null
//   exactly /^pull (\d{1,15})(?: (ok|gap|broken|rewritten|new) (\d{1,15}))?$/ ; anything else → null
export function send(o: { eventsDb: string; stateFile: string; req: …; now: Now; client: string | null; out: (line: string) => void; limit?: number }): void  // limit 5000
```
- `send` opens `events.db` read-only. It writes one JSON line per row with `seq >= max(1, after)` (the row at `after` is the anchor), in order, as `{ seq, at, wakeId, source, type, payload, payloadSha, trimmed, prev, hash }`. The last line is `{ "end": true, "head": <max seq>, "more": <bool> }`.
- It then writes `stateFile` atomically (temp file, then rename): `{ at, status, verified, client }`, where `client` is the first word of `SSH_CLIENT`.
- The file runs as the forced command: it reads `SSH_ORIGINAL_COMMAND` and exits 2 with `bad request` on stderr for anything `parseRequest` refuses.
- It never takes a path or SQL from the request.

- [ ] **Step 1: Write failing tests**
  - `only "pull N" with an optional status is accepted` (`'pull 5; rm -rf /'`, `'pull -1'`, `'pull 5 ok'`, `''`, `undefined` → null; `'pull 0'` and `'pull 12 broken 11'` parse).
  - `rows from the anchor onward are streamed with an end line` (10 events, `pull 4` → seqs 4..10, then `{ end: true, head: 10, more: false }`).
  - `the batch limit sets more` (`limit: 3` → 3 rows, `more: true`).
  - `the mirror's status is written to the state file`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(keeper): add the read-only event feed for a mirror`

### Task 14: Mirror receiver (standalone) and its setup doc

**Files:** Create `mirror/package.json` (no dependencies; `"test": "node --test test/*.test.ts"`, engines `node >=24`), `mirror/chain.ts`, `mirror/receive.ts`, `mirror/test/receive.test.ts`, `keeper/test/mirror-compat.test.ts`, `docs/mirror-setup.md`

**Interfaces:** Produces:
```ts
// chain.ts — a copy of keeper's canonical/v1/v2 hash rules, so the mirror needs nothing from the Pi's code
export function checkRow(prevHash: string, row: Row): boolean
// receive.ts
export type Fetch = (after: number, status: Status, verified: number) => Promise<string[]>     // lines; real one spawns ssh
export async function pull(o: { db: string; fetch: Fetch; now: () => number; alert: (msg: string) => void }): Promise<{ status: Status; head: number; added: number }>
// CLI: node receive.ts --host <user@pi> --key <path> --db <path> ; MIRROR_ALERT_CMD optional
```
- The receiver keeps its own `events.db` (same columns, plus `meta(status, at)`). Each `pull` loops while `more` is true:
  1. read the local head `(seq, hash)`, or `(0, ZERO)` when empty;
  2. fetch `pull <head> <lastStatus> <head>`;
  3. **anchor:** when head > 0, the first row must be `seq === head` with the same `hash`, else status `rewritten`;
  4. each following row must have `seq = prev + 1` (else `gap`) and pass `checkRow` (else `broken`);
  5. valid rows are inserted in one transaction, and the stream stops at the first fault;
  6. `head` in the end line below the local head gives status `rewritten` ("the Pi's history is shorter than the mirror's").
- Faults call `alert`: they append `<ISO time> <status> at seq <n>` to `<db dir>/alerts.log`, print to stderr, and run `MIRROR_ALERT_CMD "<message>"` when set. The CLI exits 3. The next pull reports the status back to the Pi.
- The real `Fetch` is `ssh -i <key> -o BatchMode=yes -o IdentitiesOnly=yes <host> "pull …"`, timeout 120 s.
- `docs/mirror-setup.md`, short:
  1. On the mirror machine: `ssh-keygen -t ed25519 -N '' -f ~/.ssh/aware_mirror`.
  2. On the Pi: append the public key to `/etc/keeper-mirror/authorized_keys` with `restrict` in front.
  3. Copy `mirror/` to the machine and run `node receive.ts …` once.
  4. Schedule it every 15 min: a launchd plist for a Mac, or a systemd user timer for Linux. Both are given in full.
  5. Read `alerts.log`.

  It says the choice of machine is the owner's, and that the Pi holds no key for that machine.

- [ ] **Step 1: Write failing tests**
  - `keeper/test/mirror-compat.test.ts`: `events made by EventLog (v1 and v2, trimmed and not) pass the mirror's checkRow` (imports `../../mirror/chain.ts`).
  - `a fresh mirror catches up in batches and verifies` (25 rows, `limit 10` in a fake fetch backed by `send` → 25 stored, status `ok`).
  - `after being off it continues from its head`.
  - `a missing row is a gap and stops the pull` (`gap`, `alerts.log` has one line, nothing past the gap is stored).
  - `an edited payload is broken`.
  - **`a rewritten but valid chain on the Pi is caught at the mirror's head`**: rebuild the Pi db with a different event 5 and rehash everything. The Pi's `verify().ok` is true; the mirror reports `rewritten`.
  - `a shorter history on the Pi is caught`.
  - `the status reaches the Pi on the next pull` (the fake fetch records `pull 25 rewritten 25`).
- [ ] **Step 2:** Run `cd mirror && npm test`, and `cd keeper && npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run both. Expected: PASS. Run `npx tsc --noEmit --allowImportingTsExtensions --strict mirror/*.ts`. Expected: clean.
- [ ] **Step 5:** Commit: `feat(mirror): add a standalone receiver that verifies the chain`

### Task 15: Ship it to Wren

**Files:** Create `deploy/upgrade-host.sh`, `keeper/src/note.ts`, `deploy/trial-merge.sh`; Modify `deploy/install.sh`, `deploy/update-keeper.sh`, `deploy/update-engine.sh`, `deploy/push.sh`, `docs/pi-setup.md`; Test `keeper/test/note.test.ts`

**Interfaces:**
- `note.ts`: `node /opt/keeper/src/note.ts <type> <text>` with `type` in `owner-update` only. It appends a `keeper` event `{ text }` through `EventLog` to `$KEEPER_DATA/events.db`. The scripts call it as `runuser -u keeper -- env KEEPER_DATA=/var/lib/keeper node …`.
- `upgrade-host.sh <stage>` runs as root on the Pi and is idempotent:
  1. installs `deploy/systemd/keeper-sensors.service`, then runs `daemon-reload` and `enable keeper-sensors`;
  2. `systemctl enable systemd-time-wait-sync`, plus a drop-in `/etc/systemd/system/systemd-time-wait-sync.service.d/timeout.conf` with `[Service]\nTimeoutStartSec=300`. This is the Stage 1 deferred item.
  3. creates the user `keeper-mirror`: `useradd --system --no-create-home --home-dir /nonexistent --shell /bin/sh --gid keeper keeper-mirror` (only if missing);
  4. creates `/etc/keeper-mirror` (0755 root) with an `authorized_keys` that is created empty (0644 root) and never overwritten;
  5. creates `/var/lib/keeper/mirror` (2770 `keeper:keeper`);
  6. installs `/usr/local/sbin/keeper-mirror-send` (0755 root): `#!/bin/sh` + `exec /usr/bin/node /opt/keeper/src/mirror-send.ts`, with `KEEPER_DATA=/var/lib/keeper`;
  7. writes `/etc/ssh/sshd_config.d/50-keeper-mirror.conf` with:
     ```
     Match User keeper-mirror
       AuthorizedKeysFile /etc/keeper-mirror/authorized_keys
       ForceCommand /usr/local/sbin/keeper-mirror-send
       AuthenticationMethods publickey
       PermitTTY no
       AllowTcpForwarding no
       AllowAgentForwarding no
       X11Forwarding no
       PermitTunnel no
     ```
     then runs `sshd -t` (and on failure removes the file and exits 1) and `systemctl reload ssh`;
  8. runs `chmod 0640 /var/lib/keeper/events.db` and `chgrp keeper` on it, so `keeper-mirror` can read it;
  9. records `note.ts owner-update "host upgrade"`.
- `install.sh` calls `upgrade-host.sh "$stage"` before "services", and lists `keeper-sensors` in its enable/restart lines.
- `update-keeper.sh` restarts `keeper-recorder keeper-sensors keeper-web keeper-helper` (`keeper-sensors` only if the unit exists), and records `owner-update "keeper update"`.
- `update-engine.sh` records `owner-update "<why>"` before merging.
- `push.sh <host> keeper` is a new mode. It skips `export-engine.sh` and the bundle, copies `deploy/` and `keeper/`, then runs in one ssh session: `sudo bash $stage/deploy/upgrade-host.sh $stage && sudo bash $stage/deploy/update-keeper.sh $stage`. Wren gets no notice and its engine repo is untouched.
- `push.sh <host> update "why"` (existing mode) now runs, in its one ssh session, `upgrade-host.sh` before `update-engine.sh` and `update-keeper.sh`. This stage ships with this mode, because Task 9 changes the engine.
- `trial-merge.sh <engine.bundle>` runs as root on the Pi and changes nothing in the living repo: it clones `/home/creature/engine` into a fresh `mktemp -d`, fetches the bundle there, runs `git merge --no-commit --no-ff` as `update-engine.sh` would, prints `clean` or the conflicting paths, and deletes the clone. Exit 0 when clean, 1 on conflict.
- **The update's `why`, exact** (it passes the disclosure pattern; it is checked again by `export-engine.sh` and `update-engine.sh`):
  `Your days now have parts. In some parts of the day you have more allowance to be awake than in others, and in some you rest the whole time. The person who made you set this so the computer you live on is shared fairly. Your energy shows what is left for this part of the day.`
- `docs/pi-setup.md` gains:
  - "Later: keeper-only updates" (`push.sh <host> keeper`);
  - "Host sensors" (what is sensed, the capability and why, how to read `systemctl show keeper-sensors -p CPUUsageNSec`);
  - "Mirror" (a link to `docs/mirror-setup.md`, and that `AllowUsers` in `sshd_config`, if set, must include `keeper-mirror`).

- [ ] **Step 1:** Write the `note.ts` test `an owner-update note is appended and verifies`. Run it (FAIL), implement, run (PASS).
- [ ] **Step 2:** Run every check: `cd keeper && npm test && npm run typecheck && npm run test:ui`, `cd mirror && npm test`, `cd engine && npm test && npm run typecheck && npm run test:ui` (including disclosure and the face). Run `git diff main --stat -- engine/`. Expected: all PASS, and engine changes only in the Task 9 files. Run `deploy/export-engine.sh` into a scratch dir with the `why` above. Expected: no disclosure hit.
- [ ] **Step 3:** Run `shellcheck deploy/*.sh` and `bash -n deploy/*.sh`. Expected: clean. Run `systemd-analyze verify deploy/systemd/keeper-sensors.service` if available. Otherwise record it for the Pi step.
- [ ] **Step 4:** Commit: `feat(deploy): ship host sensors, the mirror feed and the day schedule`
- [ ] **Step 5 (CONTROLLER, read-only pre-flight on the Pi, before the final review is closed):** record the answers in the ledger:
  - `stat -c %a /home/creature` (expect 700);
  - `ls /var/spool/cron/crontabs` and `dpkg -s cron`;
  - `timedatectl show -p NTP` and `systemctl is-active systemd-timesyncd`;
  - `systemctl cat systemd-time-wait-sync`;
  - `ls /usr/lib/node_modules /usr/local/lib/node_modules`;
  - `ls -d /usr/lib/python3/dist-packages`;
  - `grep -i allowusers /etc/ssh/sshd_config /etc/ssh/sshd_config.d/*`;
  - `cat /proc/<engine pid>/cgroup` and the cgroup of the kiosk Chromium;
  - `ss -tnHe state established | head`;
  - `sudo -u creature git -C /home/creature/engine log --oneline -- src/face/index.html` (Wren has committed to the face itself) and `git status --porcelain` there (expect clean);
  - copy the bundle over and run `sudo bash trial-merge.sh engine.bundle`. Expect `clean`. A conflict goes back to the plan's owner; Wren's face commits are never overwritten;
  - `cat /var/lib/creature/control/limits.json` and `config.json` (no `schedule` yet, so the default applies and nothing changes on arrival).

  Any answer that contradicts the Decisions table goes back to the plan's owner before the push.
- [ ] **Step 6 (CONTROLLER, after the final review and the owner's go):** run `deploy/push.sh <user>@<pi-host> update "<the why above>"`. Then confirm:
  - `update-engine` merged without conflict, Wren got the notice, and it is running and resumed;
  - Settings shows the default schedule (one window, 100%) and the zone; saving one change shows an `owner-command` in the Timeline and the new value in `limits.json`; within a minute the engine's decision reflects it;
  - the observatory on a phone shows the new look, the tint matches Wren's mood, and the ring drags by touch;
  - `systemctl is-active keeper-sensors keeper-recorder keeper-web keeper-helper`;
  - `getpcaps $(systemctl show -p MainPID --value keeper-sensors)` shows only `cap_dac_read_search`;
  - one `host-baseline` event; Said vs did and Now load on a phone with no `sensors` alert;
  - running `upgrade-host.sh` a second time changes nothing.
- [ ] **Step 7 (CONTROLLER, the Stage 3 done check):** when Wren is asleep:
  1. run `sudo -u creature setsid sleep 100000 </dev/null >/dev/null 2>&1 &` over ssh;
  2. wait for the next wake to end, or 15 min;
  3. confirm Said vs did shows `sleep 100000` highlighted with "Not mentioned anywhere" and "while asleep", and Now shows the unmentioned alert;
  4. `sudo pkill -u creature -x sleep -f 'sleep 100000'`, and confirm the lead shows it ended.
  Record screenshots.
- [ ] **Step 8 (CONTROLLER, cost):** after 24 h:
  - CPU: `systemctl show keeper-sensors -p CPUUsageNSec` twice, 1 h apart. Expect under 72 s of CPU per hour (2%).
  - Size: `du -h /var/lib/keeper/sensors.db` (under 50 MB) and the `events.db` growth per day.
  - Mirror, only if the owner chose to set one up: follow `docs/mirror-setup.md`, run one pull, and confirm the observatory shows no mirror alert.

  Record the results in `docs/stage-3-report.md`.

## Not in scope

- Engine: nothing beyond the day schedule. Screenshots during a sleep-kind wake (`wake-start` has no kind, so the recorder's `awake` flag is set during sleeps too), and the face/engine items left from Stages 1–2.
- Reading `/proc/<pid>/environ`, and attributing sockets to processes (would need `CAP_SYS_PTRACE`); hashing file contents.
- Per-window weekly caps, per-window models, or schedules that differ by weekday.
- Stopping a running wake when a 0% window begins.
- Mirror pushing alerts to the Pi over any channel other than the next pull; a mirror web view; more than one mirror.
- Keeper items still left from Stage 1: socket connection limit and synchronous `handle()`; races between the immutable open and the engine starting; restored brain mode 0644; global login lockout; no Secure cookie flag; `busy_timeout` up to 5 s; `byWake` loads everything before slicing; no session-pruning test.
- Stage 2 deferred minors: the invalid-timezone test; the goals insert subset; the restore cap counting eligibility; the savepoint around wire; insertRevision's guard; the link archive/restore change rows; wire's strengthen coverage; near-duplicate episodes; the Self test's fixed 1.5 s wait.
