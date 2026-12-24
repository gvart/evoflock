import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BIRTH, birthText } from "../src/birth.ts";
import { Brain } from "../src/brain.ts";
import { fakeClock } from "../src/clock.ts";
import { loadConfig } from "../src/config.ts";
import { SYSTEM, systemText } from "../src/context.ts";
import { openBrainDb } from "../src/db.ts";
import { FIRST_NATURE, GENES_FILE, NATURE, NATURE_BORN, VOICE, bornWith, readNature, readVoice, takeGenes, temperament } from "../src/genes.ts";
import { openJournal } from "../src/journal.ts";
import { applySleep, gatherMaterial, parseSleep } from "../src/sleep.ts";

const T = Date.UTC(2026, 11, 24, 8);
function world() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "genes-"));
  const clock = fakeClock(T);
  const journal = openJournal(dir, clock);
  const brain = new Brain(openBrainDb(dir, clock), clock, journal);
  const file = path.join(dir, GENES_FILE);
  const give = (v: unknown) => {
    fs.writeFileSync(file, typeof v === "string" ? v : JSON.stringify(v));
    takeGenes(brain.db, dir, journal);
  };
  const said = () => {
    const j = path.join(dir, "journal");
    return fs.existsSync(j) ? fs.readdirSync(j).map((f) => fs.readFileSync(path.join(j, f), "utf8")).join("") : "";
  };
  return { dir, brain, file, give, said };
}
const GENES = {
  v: 1, made: T - 1000, name: "Wren", nature: { curious: 90, careful: 20, playful: 50, talkative: 70, restless: 10 }, voice: ["Short sentences"], self: "I count birds.",
  nodes: [{ kind: "belief", text: "Mornings are quiet.", strength: 0.9, valence: 0.2 }, { kind: "skill", text: "Drawing", strength: 0.6, valence: 0 }, { kind: "episode", text: "A magpie came once.", strength: 0.4, valence: 0 }],
  goals: [{ text: "Name the fourth bird", reason: "it has none" }],
};

test("without genes everything is told as it always was", () => {
  const { brain } = world();
  assert.equal(systemText(readNature(brain.state(NATURE))), SYSTEM);
  assert.match(SYSTEM, /By temperament you are curious and restless\. You enjoy making things, learning how things work, and leaving traces of your work behind: files, pages, code, notes\. Keep your own ideas/);
  assert.equal(bornWith(brain), null);
  assert.equal(birthText(false), BIRTH);
});

test("a nature is told in words, and what cannot be read of it is the first one", () => {
  assert.match(temperament(GENES.nature), /^By temperament you are very curious, daring, talkative and very calm\./);
  assert.match(temperament({ curious: 50, careful: 50, playful: 50, talkative: 50, restless: 50 }), /even/);
  assert.doesNotMatch(temperament({ ...FIRST_NATURE, curious: 10 }), /learning how/);
  assert.deepEqual(readNature('{"curious":"x","careful":300,"playful":-4}'), { ...FIRST_NATURE, careful: 100, playful: 0 });
  assert.deepEqual(readNature("no"), FIRST_NATURE);
});

test("a birth from genes fills the brain once, numbered as they were given, and the file is gone", () => {
  const w = world();
  w.give(GENES);
  const nodes = w.brain.db.prepare("SELECT id, kind, text, created_at AS made, strength, source_wake AS wake FROM nodes ORDER BY id").all().map((r) => ({ ...r }));
  assert.deepEqual(nodes.map((n) => [n.id, n.kind, n.made, n.wake]), [[1, "belief", T - 1000, null], [2, "skill", T - 1000, null], [3, "episode", T - 1000, null]]);
  assert.equal(w.brain.self(), "I count birds.");
  assert.equal(w.brain.state("name"), "Wren");
  assert.deepEqual(readNature(w.brain.state(NATURE_BORN)), GENES.nature);
  assert.deepEqual(w.brain.goals("active").map((g) => [g.text, g.reason]), [["Name the fourth bird", "it has none"]]);
  assert.equal(fs.existsSync(w.file), false);
  // its journal is kept for good: it says how many, not what
  assert.match(w.said(), /genes-taken/);
  assert.doesNotMatch(w.said(), /magpie|Mornings/);
  w.give(GENES);
  assert.equal(w.brain.db.prepare("SELECT count(*) AS n FROM nodes").get()!.n, 3);
  assert.equal(fs.existsSync(w.file), false);
  assert.equal(w.brain.recall("magpie")[0]!.id, 3);
});

test("at its birth it is told what it has, and not where from", () => {
  const w = world();
  w.give(GENES);
  const t = bornWith(w.brain)!;
  for (const x of ["I count birds.", "- Short sentences", "- [1] Mornings are quiet.", "- [2] Drawing", "Name the fourth bird", "1 thing that recall"]) assert.ok(t.includes(x), x);
  assert.doesNotMatch(t, /parent|born of|copy|magpie/i);
  assert.match(birthText(false, true, "Wren"), /^You are waking for the first time\. Your name is Wren, and you have no job\./);
  assert.ok(birthText(false, true, "$& $1").includes("Your name is $& $1,"));
});

test("genes that are not whole change nothing, and it lives all the same", () => {
  for (const bad of ["{", { ...GENES, v: 2 }, { ...GENES, nodes: [...GENES.nodes, { kind: "person", text: "Ada" }] }, { ...GENES, nodes: [{ kind: "belief", text: " " }] }, { ...GENES, goals: [{}] }]) {
    const w = world();
    w.give(bad);
    assert.equal(w.brain.db.prepare("SELECT count(*) AS n FROM nodes").get()!.n, 0);
    assert.equal(w.brain.state("name"), null);
    assert.match(w.said(), /genes-refused/);
  }
  const w = world();
  w.brain.startWake("birth", "m");
  w.give(GENES);
  assert.equal(w.brain.self(), null);
});

const reply = (o: object) => JSON.stringify({ merges: [], beliefs: [], revisions: [], links: [], contradictions: [], self: null, ...o });
test("a night moves its nature a little and writes down how it speaks", () => {
  const w = world();
  const id = w.brain.startWake("sleep", "m", "sleep").id;
  const m = gatherMaterial(w.brain.db, loadConfig(w.dir, {}));
  assert.deepEqual([m.nature, m.voice], [FIRST_NATURE, []]);
  const p = parseSleep(reply({ nature: { playful: 4, restless: -2 }, voice: ["Asks before it answers"] }), m);
  assert.ok(p.ok);
  assert.deepEqual(applySleep(w.brain.db, T, id, p.changes), { merges: 0, beliefs: 0, revisions: 0, links: 0, contradictions: 0, self: 0, nature: 1, voice: 1 });
  assert.deepEqual(readNature(w.brain.state(NATURE)), { ...FIRST_NATURE, playful: 54, restless: 78 });
  assert.deepEqual(readNature(w.brain.state(NATURE_BORN)), FIRST_NATURE);
  assert.deepEqual(readVoice(w.brain.state(VOICE)), ["Asks before it answers"]);
  applySleep(w.brain.db, T, id, { ...p.changes, nature: { careful: 1 } });
  assert.deepEqual(readNature(w.brain.state(NATURE_BORN)), FIRST_NATURE, "where it began does not move");
});

test("a nature or a voice that is wrong is dropped, and the rest of the night stays", () => {
  const w = world();
  const m = gatherMaterial(w.brain.db, loadConfig(w.dir, {}));
  // a whole new number instead of by how much
  for (const o of [{ nature: { curious: 82 } }, { nature: { brave: 1 } }, { nature: "more" }, { voice: "short" }, { voice: ["a", "b", "c", "d", "e"] }, { voice: ["..."] }]) {
    const p = parseSleep(reply({ self: "I am still me.", ...o }), m);
    assert.ok(p.ok);
    assert.equal(p.changes.self, "I am still me.");
    assert.equal(p.changes.nature, undefined);
    assert.equal(p.changes.voice, undefined);
    assert.equal(p.dropped.length, 1);
  }
  const p = parseSleep(reply({ nature: null, voice: null }), m);
  assert.ok(p.ok && p.dropped.length === 0 && !("nature" in p.changes) && !("voice" in p.changes));
});
