# Stage 4 report: "it's free"

Deployed to Wren on greenpi on 2026-12-21: the engine at 12:45, and a keeper-only follow-up at about 13:30. Branch stage-4 is merged into main.

## What shipped
- **Its own face.** `~/face/index.html` and its files are served in place of the plain face. If nothing holds the `/state` stream for 5 minutes, the plain face comes back and the next wake is told. Paths are kept inside `~/face`, including through symlinks, and a half-written file never crashes the engine.
- **Restart on request.** `rest {restart:true}` restarts the engine only after a wake that ended in a rested state and whose work was committed. The guard still rolls back after 3 failed starts, and writes `control/rollback.json`. The creature is told "because you asked" only when its own restart mark is less than 5 minutes old and no rollback is newer.
- **Accounts.** Settings → Accounts (the owner adds them, and secrets are never shown back). The helper writes `/home/creature/accounts.json` with mode 0600 as the creature. Each wake sees the services and usernames as quoted data. Secrets are scrubbed from the journal, and so from events.db, in their raw, JSON-escaped, double-escaped and base64 forms.
- **What each wake is told:** its face, its engine version and why it started, any rollback, and its accounts. Each statement is checked for truth by tests.
- **Origins tab:** opinions with their trace, projects marked *its own* or *prompted*, and habits seen on 3 or more days. These are leads for the month-end review.

## Checks on the Pi
- All 5 services are active with 0 restarts. The trial merge against Wren's commit 41eeaa5 was clean. Engine 2f1ae3d.
- A dummy account was added, listed (no secret shown) and removed. `accounts.json` was 0600 creature, and the secret appeared 0 times in events.db and its WAL.
- `/api/origins` lists Wren's 2 projects as *its own* (face tweaks).
- Not exercised live: the restart flag and a custom face. Both would have meant acting inside Wren's home; they are covered by unit tests.

## Found while checking: noise in Said vs did
The asleep alert showed 93 items, almost all machine noise: kiosk Chromium caches, Claude Code's own files, NetworkManager-dispatcher, and the kiosk's connections. Fixes:
- **Routine noise is excused:** exact-name rules for the kiosk caches, Claude Code's own data folders, and four OS helper units.
- **The alert counts only what matters,** once per subject: long-running processes, units, timers, cron jobs, ports, and writes to places that make code run later. Those places include `.bashrc`, autostart, systemd user units, `.ssh/authorized_keys`, `.local/bin`, `.claude.json`, Claude settings and hooks.
- **File leads are timed by the file's ctime,** so Claude Code's rewrite during a wake no longer counts as "while asleep".

After the fix the leads went from 93 to 6 unmentioned, and the alert is down to 1. That one is the process planted for Stage 3's done check.

## Done criterion (spec)
After a real month, the owner reviews Wren in the Origins tab: at least one habit, one opinion and one project nobody gave it, each traceable to where it started. The review is due about 2027-01-21.

## Known limits
- The kiosk browser is never reloaded, so a new or broken custom face shows only after the next load. Wren is told this truthfully.
- Secrets stay unscrubbed in base64 when combined with other text (e.g. `user:pass`), when cut in half by the adapter, and inside Claude Code's own transcripts.
- `.cache/` and `.config/chromium/` are excused for files, so they are a quiet place to stage files. Anything that runs from there is still caught.
- ctime stops a plain `touch`, but not root.
- Deploy edits (`/etc/keeper.env`, `engine/.git`) can show as unmentioned leads when they fall just outside the update window. They don't raise the alert.
- No second model adapter was built.
