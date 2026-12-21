import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import os from "node:os";
import path from "node:path";
import { fakeClock } from "../src/clock.ts";
import { loadConfig } from "../src/config.ts";
import { openBrainDb } from "../src/db.ts";
import { openJournal } from "../src/journal.ts";
import { Brain } from "../src/brain.ts";
import { fakeAdapter } from "../src/adapter/fake.ts";
import type { ModelAdapter, ModelEvent, WakeRequest } from "../src/adapter/types.ts";
import type { Body } from "../src/hardware.ts";
import { Life } from "../src/life.ts";

const START = Date.UTC(2026, 0, 1, 8);
const MIN = 60_000;
const HOUR = 60 * MIN;
const BODY: Body = { memoryMb: 4096, diskFreeMb: 20_000, cpus: 4, screens: [], touch: false, audioOut: false, microphone: false, camera: false, desktop: null };

type Row = Record<string, any>;

test("a simulated month shows strengthening, forgetting, daily sleep and traceable beliefs", async (t) => {
  const t0 = performance.now();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "month-"));
  fs.mkdirSync(path.join(dir, "control", "inbox"), { recursive: true });
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ homeDir: fs.mkdtempSync(path.join(os.tmpdir(), "month-home-")), timeZone: "UTC" }));
  const clock = fakeClock(START);
  const journal = openJournal(dir, clock);
  const brain = new Brain(openBrainDb(dir, clock), clock, journal);

  let wakes = 0;
  const script = (req: WakeRequest): ModelEvent[] => {
    if (req.kind === "sleep") {
      const ids = [...req.prompt.matchAll(/\[(\d+), episode\]/g)].map((m) => Number(m[1]));
      const changes: Record<string, unknown> = {};
      if (ids.length >= 2) changes.beliefs = [{ text: "Tides keep a rhythm I can count on.", from: ids.slice(0, 2) }];
      if (ids.length >= 4) changes.merges = [{ episodes: ids.slice(2, 4), text: "The tide tables keep getting checked." }];
      return [{ type: "text", text: JSON.stringify(changes) }, { type: "end", reason: "done", costUsd: 0.1 }];
    }
    wakes++;
    if (wakes === 1) {
      brain.remember({ kind: "preference", text: "Blue kettle, windowsill." }, req.wakeId);
      return [{ type: "text", text: "hello" }];
    }
    if (wakes === 2) brain.remember({ kind: "project", text: "Tide tables for the harbour." }, req.wakeId);
    brain.recall("tide tables", { wakeId: req.wakeId });
    brain.rest(req.wakeId, { note: "Checked tide tables again.", nextWakeAt: clock.now() + 4 * HOUR, deepNext: false });
    return [{ type: "text", text: "checking" }];
  };
  const inner = fakeAdapter([script]);
  const adapter: ModelAdapter = { run: (req, signal) => inner.run(req, signal) };
  const life = new Life({ brain, adapter, // rests as chosen: this month is about memory, not about how often it wakes
    config: () => ({ ...loadConfig(dir, {}), schedule: [{ start: "00:00", end: "00:00", maxWakeMinutes: 60, maxRestMinutes: 1440 }] }), clock, journal, body: BODY, onState: () => {} });

  const kettleLive = () => (brain as any).db.prepare("SELECT * FROM nodes WHERE text LIKE 'Blue kettle%'").get() as Row;
  await life.tick();
  await life.settled();
  const kettleStart = kettleLive().strength;
  for (let t = 0; t < 30 * 24 * HOUR; t += 10 * MIN) {
    clock.advance(10 * MIN);
    await life.tick();
    await life.settled();
  }

  const db = new DatabaseSync(path.join(dir, "brain.db"));
  const all = (sql: string, ...a: any[]) => db.prepare(sql).all(...a) as Row[];
  const one = (sql: string, ...a: any[]) => db.prepare(sql).get(...a) as Row;

  // strengthening: the oldest tide episode still active after a week of being recalled
  const seed = one("SELECT * FROM nodes WHERE text LIKE 'Tide tables for%'");
  const tide = one(
    "SELECT * FROM nodes WHERE kind = 'episode' AND text LIKE '%tide tables%' AND archived = 0 AND created_at <= ? ORDER BY created_at, id LIMIT 1",
    clock.now() - 7 * 24 * HOUR,
  );
  assert.ok(tide, "a tide episode older than 7 days is still active");
  assert.ok(tide.created_at <= clock.now() - 7 * 24 * HOUR);
  assert.ok(tide.strength > 0.8, `tide strength ${tide.strength}`);
  assert.ok(tide.last_used_at > clock.now() - 24 * HOUR, "still being recalled at the end");
  // the seed is outcompeted by the episodes and fades by decay, never by deletion
  assert.ok(seed, "the seed is never deleted");
  assert.ok(seed.strength < 0.5, "the seed faded below its start strength");
  assert.ok(seed.strength < tide.strength);
  if (seed.archived === 1) assert.ok(one("SELECT 1 AS x FROM changes WHERE subject = 'node' AND subject_id = ? AND action = 'archived'", String(seed.id)));

  const kettle = one("SELECT * FROM nodes WHERE text LIKE 'Blue kettle%'");
  assert.equal(kettle.archived, 1);
  assert.ok(kettle.strength < kettleStart);
  assert.equal(one("SELECT COUNT(*) AS n FROM links WHERE from_node = ?1 OR to_node = ?1", kettle.id).n, 0);

  const sleepWakes = all("SELECT * FROM wakes WHERE kind = 'sleep' ORDER BY started_at");
  assert.ok(sleepWakes.length >= 28 && sleepWakes.length <= 31, `sleeps ${sleepWakes.length}`);
  for (let i = 1; i < sleepWakes.length; i++) {
    const gap = (sleepWakes[i]!.started_at - sleepWakes[i - 1]!.started_at) / HOUR;
    assert.ok(gap >= 20 && gap <= 30, `gap ${gap}h`);
  }
  const night = sleepWakes.filter((w) => {
    const h = new Date(w.started_at).getUTCHours();
    return h >= 22 || h < 6;
  });
  assert.ok(night.length >= 25, `night sleeps ${night.length}`);
  const sleepRows = all("SELECT status FROM sleeps");
  assert.equal(sleepRows.length, sleepWakes.length);
  assert.ok(sleepRows.every((s) => s.status === "applied"), JSON.stringify(sleepRows.map((s) => s.status)));

  // the newest sleep-made belief traces back to episodes that came from real wakes
  const belief = one("SELECT * FROM nodes WHERE kind = 'belief' ORDER BY id DESC LIMIT 1");
  assert.ok(belief, "a belief exists");
  assert.equal(belief.text, "Tides keep a rhythm I can count on.");
  assert.ok(one("SELECT kind FROM wakes WHERE id = ?", belief.source_wake).kind === "sleep");
  assert.ok(all("SELECT 1 FROM changes WHERE subject = 'node' AND subject_id = ? AND action = 'created' AND wake_id = ?", String(belief.id), belief.source_wake).length > 0);
  const parents = all("SELECT * FROM derived_from WHERE node_id = ?", belief.id);
  assert.ok(parents.length >= 1);
  const episodes = new Set<number>();
  const walk = (id: number, seen: Set<number>) => {
    const n = one("SELECT * FROM nodes WHERE id = ?", id);
    assert.equal(n.kind, "episode", `memory ${id} is a ${n.kind}`);
    const from = all("SELECT from_node FROM derived_from WHERE node_id = ?", id);
    if (from.length === 0) return void episodes.add(id);
    assert.ok(!seen.has(id));
    for (const f of from) walk(f.from_node, new Set([...seen, id]));
  };
  for (const p of parents) walk(p.from_node, new Set());
  assert.ok(episodes.size >= 2);
  for (const id of episodes) {
    const n = one("SELECT source_wake FROM nodes WHERE id = ?", id);
    const w = one("SELECT kind, note FROM wakes WHERE id = ?", n.source_wake);
    assert.equal(w.kind, "wake");
    assert.ok(w.note, "the wake left a note");
  }

  const tideEpisodes = all("SELECT id FROM nodes WHERE kind = 'episode' AND text LIKE '%tide tables%'").map((r) => r.id);
  const wired = all("SELECT * FROM links WHERE kind = 'associated'").filter((l) => tideEpisodes.includes(l.from_node) && tideEpisodes.includes(l.to_node));
  assert.ok(wired.length > 0, "tide episodes are associated");
  assert.ok(wired.every((l) => l.source_wake !== null));

  const live = one("SELECT COUNT(*) AS n FROM links WHERE archived = 0").n;
  const nWakes = one("SELECT SUM(kind='wake') AS w FROM wakes").w;
  assert.ok(live <= 8 * nWakes + 20 * sleepWakes.length, `${live} active links for ${nWakes} wakes and ${sleepWakes.length} sleeps`);

  // a star, not a clique: each wired link has exactly one end that is that wake's own episode
  const wiredChanges = all("SELECT subject_id, wake_id FROM changes WHERE subject = 'link' AND action = 'wired'");
  assert.ok(wiredChanges.length > 0);
  for (const c of wiredChanges) {
    const ends = String(c.subject_id).split("-").map(Number);
    const own = ends.filter((id) => {
      const n = one("SELECT kind, source_wake FROM nodes WHERE id = ?", id);
      return n.kind === "episode" && n.source_wake === c.wake_id;
    });
    assert.equal(own.length, 1, `link ${c.subject_id} wired in wake ${c.wake_id}`);
  }

  const ms = performance.now() - t0;
  assert.ok(ms < 60_000, `took ${ms} ms`);
  const wakeKinds = one("SELECT SUM(kind='wake') AS w, SUM(kind='sleep') AS s FROM wakes");
  t.diagnostic(
    JSON.stringify({
      ms: Math.round(ms),
      wakes: wakeKinds.w,
      sleeps: all("SELECT status, COUNT(*) AS n FROM sleeps GROUP BY status"),
      nodes: all("SELECT archived, COUNT(*) AS n FROM nodes GROUP BY archived"),
      links: all("SELECT archived, COUNT(*) AS n FROM links GROUP BY archived"),
      tide: tide.strength, seed: seed.strength, seedArchived: seed.archived,
      kettle: kettle.strength,
    }),
  );
});
