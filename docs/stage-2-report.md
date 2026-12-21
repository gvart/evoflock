# Stage 2 report: "it changes"

Shipped to Wren on greenpi at 01:35 on 2026-12-21 (export e4ef1b6). Merged into main at a8b8f7c.

## What shipped
- **Links:** links (associated, supports, contradicts, caused) are wired as a star from each episode to the memories it used.
- **Decay and restore:** decay and archiving. A close reminder can restore an archived memory, which comes back at about 0.37 strength.
- **Sleep cycle:** about once a day. It reviews the day and can form or revise beliefs, and each belief records where it came from (`derived_from`).
- **Identity:** versions, with `revise_belief` keeping the old wording.
- **Observatory:** Brain view (graph) and Self view (beliefs, with a trace to their sources).

## Done criteria
- **Simulated month (fake adapter, Task 8):** 136 wakes, 30 sleeps applied, 116 active and 81 archived memories, 1048 links. It shows both strengthening and forgetting. **Passed.**
- **Tracing a belief:** the owner can pick a belief in Self and follow it to its source episodes. This works with the test data (Stage 4's Origins reuses the same trace). It has not yet been checked live, because Wren had not had its first sleep by the time of this report (first sleep expected the evening of 2026-12-21). **Pending a live check.**

## Migration on the live brain
v2 to v3 went through a pre-migration copy (`pre-migration-2.db`). Before the push, a dry-run migrate-copy matched every row count, `integrity_check` was ok, and the sha was unchanged.

## Rulings made during Stage 2
- Ruling: no Co-Authored-By lines (the owner's CLAUDE.md overrides the harness) — cost: none.
- Ruling: a restored memory returns at 0.37 (restored to 0.3, then strengthened by the recall itself) — consistent with 'recalled nodes gain strength' — cost: none.
- Ruling: wiring an archived link un-archives it — co-use is a strong cue — goes into the Task 4 dispatch — cost: none.
- Ruling: 'self'-kind nodes decay like the others; identity lives in the identity table and is never decayed — cost: Wren may lose old self-notes it never revisits, matching spec forgetting. Deferred: link archive/restore change rows; Brain.link has no created_at. Callers must pass the journal to deca
- Ruling: derived_from can still cycle across separate sleeps (A from B in one sleep, B from A in a later one), so every provenance walk (Task 9 API) must track visited nodes — goes into the Task 9 dispatch — cost: none.
- Ruling: the strength assertion targets the strongest recalled tide memory, not the wake-2 seed. Newer, equally matching episodes win the top-5 and the seed fades, which is the designed competition. The spec criterion is 'repeatedly recalled strengthens', and the seed was not repeatedly returned — co
- Ruling: wiring becomes a star (episode to up to 8 used memories) instead of a 36-link clique — keeps co-use associations reachable through the 2-hop spread, cuts link growth about 4.5x and keeps the graph informative — cost: weaker direct links between co-used memories. Follow-up for later: near-dup
- Ruling: other minors (6-9, and the deferred list the reviewer marked 'can wait') stay for later — cost: listed in the stage 2 report.
