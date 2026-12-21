# Stage 4 "it's free": design addendum

Extends `2026-12-20-aware-creature-design.md` §14 Stage 4. The owner asked for stages 3 and 4 to be finished and deployed autonomously, so the calls below are the builder's and can be reversed.

## Done criterion (spec)
After a real month, the owner reviews Wren against the success definition: at least one habit, one opinion and one project nobody gave it, each traceable to its origin. Stage 4 has to make that review possible and the freedoms real. It does not have to produce the month itself.

## Scope

1. **Its own face, kept safe.** Wren may keep its own face in `~/face/` in its home, outside the engine repo, so engine updates never conflict with it. The face server serves `~/face/index.html` and that folder's assets when they exist, and the default face otherwise. Spec §10 says "if its replacement fails to show anything for five minutes, the default returns". The signal for this: while the custom face is active, no client holds the `/state` stream for 5 minutes. The server then serves the default, records `face-fallback` in the journal, and the next wake's context says plainly that its face stopped showing and the default came back. Wren is told about `~/face/` once, in an update note, and in the context it gets each wake.
2. **Deeper self-modification, done safely.** `rest` gains an optional `restart: true`. The engine finishes the wake, writes its note, and exits cleanly so systemd starts it again with Wren's edited code. The existing guard keeps rolling back to `last-good` after three failed starts. The context tells Wren which engine version it is running, whether its last restart came from its own request, and whether a rollback happened ("your engine was set back to the last version that worked"). This is already a fact of its life; the new part is that it is told every wake.
3. **Its own accounts.** The owner adds accounts in Settings → Accounts: service, username, secret and an optional note. The helper writes them to `/home/creature/accounts.json` (mode 0600, owned by the creature), using `writeAs` as the Stage 3 settings code does. Each wake's context lists the services and usernames, and points to the file for the secrets. Secrets never go into events.db, the journal or the API. Only "account added: service/username" is logged. Accounts can be removed. The owner's own logins never go on the Pi (spec §12), and the UI says so.
4. **Origins view, for the done review.** A new observatory tab, "Origins", with three lists:
   - **Opinions:** beliefs with their provenance trace. Reuse the Stage 2 trace.
   - **Projects:** goals, marked *its own* or *prompted*. A goal is *prompted* when a message from the owner came in that same wake, or within the wake before, and the goal's text shares a needle with that message. Otherwise it is *its own*. Each project shows the wake and episode where it began.
   - **Habits:** recurring actions taken from the event log, such as a normalised command (argv0 plus its first meaningful word) or a self-tool pattern, seen on 3 or more different days. Each habit shows its first occurrence and how often it has recurred since.

   These are leads, not verdicts, using the same honesty wording as Said vs did.
5. **Second model adapter:** not built. The spec says "if wanted", the owner hasn't asked, and the adapter boundary already exists. Ruling recorded.
6. **Ship** as an engine update with a creature-facing `why` that passes the disclosure check. The update script handles the keeper side, as in Stage 3.

## Constraints
- All Stage 1–3 global constraints apply: no disclosure words on the engine side, no Co-Authored-By trailer, TypeScript on Node 26, node:sqlite, injected clock, and TDD.
- Never wipe the brain. Schema changes ship as migrations with a backup first.
- Wren's existing commits and its `src/face` edits must merge cleanly. A trial merge happens before the push.
