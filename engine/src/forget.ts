import type { DatabaseSync } from "node:sqlite";
import { addChange } from "./brain.ts";
import type { Config } from "./config.ts";
import type { Journal } from "./journal.ts";
import { SELF_KINDS } from "./lock.ts";

export type DecayResult = { nodesArchived: number[]; linksArchived: number };

const f = (dt: number, half: number) => 0.5 ** (Math.max(0, dt) / half);

// Memories fade and are archived under a threshold; nothing is ever deleted.
// decayed_at is the baseline, so running this twice never compounds the same time.
export function decay(db: DatabaseSync, now: number, c: Config, wakeId: number, journal?: Journal): DecayResult {
  const nodesArchived: number[] = [];
  let linksArchived = 0;
  db.exec("BEGIN");
  try {
    // who it is does not fade in one that is kept as it is
    const kept = c.lock ? ` AND kind NOT IN (${SELF_KINDS.map((k) => `'${k}'`).join(", ")})` : "";
    const nodes = db.prepare(`SELECT id, strength, created_at, last_used_at, decayed_at FROM nodes WHERE archived = 0${kept}`).all() as {
      id: number;
      strength: number;
      created_at: number;
      last_used_at: number | null;
      decayed_at: number | null;
    }[];
    const setNode = db.prepare("UPDATE nodes SET strength = ?, decayed_at = ? WHERE id = ?");
    const archNode = db.prepare("UPDATE nodes SET archived = 1, archived_at = ? WHERE id = ?");
    for (const n of nodes) {
      const base = Math.max(n.last_used_at ?? n.created_at, n.decayed_at ?? 0);
      const strength = n.strength * f(now - base, c.nodeHalfLifeMs);
      setNode.run(strength, Math.max(now, base), n.id);
      if (strength < c.archiveStrength) {
        archNode.run(now, n.id);
        addChange(db, { at: now, wakeId, subject: "node", subjectId: String(n.id), action: "archived" });
        nodesArchived.push(n.id);
      }
    }

    const links = db
      .prepare("SELECT rowid AS rid, weight, created_at, last_used_at, decayed_at FROM links WHERE archived = 0")
      .all() as { rid: number; weight: number; created_at: number | null; last_used_at: number | null; decayed_at: number | null }[];
    const setLink = db.prepare("UPDATE links SET weight = ?, decayed_at = ? WHERE rowid = ?");
    const archLink = db.prepare("UPDATE links SET archived = 1, archived_at = ? WHERE rowid = ?");
    for (const l of links) {
      const stamps = [l.last_used_at ?? l.created_at, l.decayed_at].filter((x): x is number => x !== null);
      if (stamps.length === 0) {
        // a Stage 1 link has no baseline: it starts decaying from this pass
        setLink.run(l.weight, now, l.rid);
        continue;
      }
      const base = Math.max(...stamps);
      const weight = l.weight * f(now - base, c.linkHalfLifeMs);
      setLink.run(weight, Math.max(now, base), l.rid);
      if (weight < c.archiveWeight) {
        archLink.run(now, l.rid);
        linksArchived++;
      }
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  journal?.write("memory-faded", wakeId, { nodes: nodesArchived.length, links: linksArchived });
  return { nodesArchived, linksArchived };
}
