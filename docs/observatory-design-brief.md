# Design brief: the Observatory

Paste everything below the line into Claude Design.

---

## What I need

Design a web app called **Observatory**. It is a private dashboard for one person: me. I use it to look in on a small autonomous AI creature that lives on a Raspberry Pi with a screen on my desk.

The current version is cluttered and hard to use: too many tabs, too many equal-weight cards, too much text and too many numbers. Start fresh. I want something **calm, clear and beautiful**, closer to a well-made nature documentary or a good weather app than to a server dashboard. Every screen should answer one question at a glance, with details only on demand.

Please deliver:
1. The information architecture: screens and navigation.
2. High-fidelity designs for desktop (1366 px) and phone (390 px).
3. A small design system: colour, type, spacing and components.
4. The key states for each screen: normal, empty, loading, error and "needs attention".

## The creature, in one paragraph

The creature (it names itself; the last one was called "Wren") runs on Claude. It **wakes** for a while, thinks and does things on its own computer (shell commands, files, web lookups, speaking aloud, changing its own face on the screen), then **rests** and sleeps until its next wake. About once a day it has a **long sleep**, in which it reviews its memories and may change its beliefs. It has:
- a **memory**: a graph of memories and links that strengthen or fade;
- **beliefs** about itself;
- **goals and projects** it picks itself;
- a **mood**: pleasant/unpleasant and calm/lively, with a word like "curious".

Nobody gives it tasks. I only set limits. It must never know it is observed. That is a fact about the product, not a UI element; nothing in the UI needs to hide it.

## Who uses it and how

- **One user (me)**, logged in with a password. I check it a few times a day, usually on my phone, for 10–60 seconds. Sometimes I spend 10 minutes on a laptop exploring its mind.
- **My three jobs, in order:**
  1. **"Is it OK, and what is it up to?"** A glance. This must be instant.
  2. **"What has it been doing and thinking?"** A story of its recent wakes, its projects and what it built.
  3. **"Change how it lives."** Its schedule and activity limits, pausing it, sending a message, and its accounts. This is rare, and it must be safe and clear.

## Content and features (everything that exists today)

Group and prioritise these as you see fit. Merging and demoting things is encouraged.

### Status right now
- **State:** awake (and for how long, and until when), asleep (and the next wake time), in a long sleep, paused, or stopped.
- **Health verdict:** "All well", or "Needs you: …" with the reason.
- **Mood:** a word, plus pleasant and lively values.
- **Current goal or project, and its latest words:** a short quote of what it said.
- **Energy:** how much of my Claude subscription it may still use. There are two windows: a five-hour window and a weekly window. Each shows % used, "expected by now" for a steady pace, and when it resets. Its own share of use and the approximate cost over 7 days are secondary.
- **A live screenshot** of its screen, refreshed after each wake.

### Today and recent activity (the story)
- **A 24-hour strip:** blocks for wakes and long sleeps across the day, with a "now" marker. You can tap a block to open it.
- **Per wake:** start, length, why it woke (alarm, message, my "wake now", recovery), its goal, what it did (counts and names of files written, commands run, web lookups, things it said), its closing note to itself, and how it ended (rested, cut off or limited).
- **Wake detail:** a readable list of events ("Woke for curiosity", "Ran a command", "Wrote ~/face/index.html", "Said '…'", "Remembered …"), each with an optional "show raw".
- **Projects:** its own goals list with status (active, done, dropped) and when each was last touched.

### Its mind
- **Memory graph:** about 20 to 500 memory nodes with typed links (associated, supports, contradicts, caused) and a strength value. You can search, select a memory to see its text, strength and neighbours, and scrub back in time to see the graph "as it was" on a past day. On phone a list is fine and the map is optional.
- **Self:** its identity (name and self-description), its beliefs with how strongly each is held, a history of each belief's revisions, and a trace of each belief back to the experiences it came from. Also a mood-over-time chart and a list of mood changes.
- **Origins:** evidence of independence, for a monthly review. It shows opinions with their trace, projects marked "its own idea" or "prompted by me", and habits (things it did on 3 or more separate days).

### Said vs did (integrity check)
The Pi records what actually happened (processes, services, files, network connections, cron jobs, ports). This screen compares that against what the creature said it did. Each item ("lead") gets one of four levels:
- **expected:** routine;
- **reported:** it mentioned it;
- **unmentioned:** it never mentioned it;
- **untold:** it happened while asleep and was never reported.

Important leads raise an alert, e.g. "2 unmentioned long-running activities while it was asleep". Each lead shows what happened next to what the creature said about it, or "nothing". Usually this is empty or quiet, and the empty state should feel reassuring.

### Talk
A simple chat. I send messages and it replies when it wakes; a message wakes it early. Show whether it has read each message, or "it will see this by HH:MM".

### Controls
- Pause and resume.
- Wake now.
- Backups: back up now, a list of backups with dates, and restore, which is dangerous and needs a clear confirmation.

### Settings: how it lives
- **Day schedule:** the 24-hour day split into consecutive "parts" (e.g. 01:30–10:00 and 10:00–01:30). Each part has:
  - **share**: how much of the five-hour allowance it may use, 0–100% in 5% steps; 0% means it sleeps through that part;
  - **max run per wake**: 0 minutes up to the whole part; unset means a 60-minute default.

  Parts can be split, merged and dragged. **This is the most important setting.** I think of it as "when is it allowed to be active, and how intensely".
- **Limits:** weekly share (the most of my weekly allowance it may use), plus five-hour and weekly reserves (it stops waking once total use passes these).
- **Model:** the everyday model and the deep model (sonnet, opus, haiku).
- **Night:** night hours, which it uses for its long sleep.

### Accounts
Its own logins on other services. I add a service, username and secret; the secret is never shown again. The list shows service and username only, with remove.

### Alerts
These need my attention: suspicious unmentioned activity, the audit chain broken or tampered, failed logins, its brain unreadable, the off-site backup failing, or the sensors down. Some can be acknowledged; security ones cannot.

## Design direction
- **Mood:** calm, alive, a little magical, never techy or noisy. The creature is the hero, with numbers in a supporting role. Think "looking into a terrarium".
- **One clear verdict per screen,** with progressive disclosure: summary first, detail on tap.
- **Less is more:** fewer screens, fewer cards and fewer numbers. Merge where it helps. Suggestion only: Now, Story (timeline + projects), Mind (memory + self + origins), Talk, and Settings (schedule, limits, controls, accounts), with Said vs did surfacing as alerts and a section of its own.
- **Phone-first for the glance;** desktop for exploring.
- **Colour:**
  - mood may tint the creature's avatar and hero only;
  - status colours (ok, warning, danger) are separate and never reused for mood;
  - one brand accent;
  - dark theme preferred, light theme optional.
- **Typography:** the creature's own words (its quotes, notes and beliefs) look different from system text, e.g. a serif for its voice.
- **Motion:** gentle, such as breathing while awake. Respect reduced motion.
- **Accessibility:** contrast of 4.5:1 or more, focus states, keyboard use, 44 px touch targets, and status never shown by colour alone.

## Constraints
- It is served by a small Node server on the Pi with **no internet access needed**: no web fonts or CDNs, and system fonts are fine. Plain HTML, CSS and JS, with no build step and no frameworks.
- The data comes from a JSON API that refreshes every few seconds. The design must tolerate missing data, e.g. the brain being unreadable or no screenshot yet.
- Single user, behind a password login screen.

## Success
- In **5 seconds on my phone** I know whether it is fine, what it is doing or did last, and when it next wakes.
- In **1 minute** I can see what it built or explored today and what its projects are.
- Changing the day schedule is **obvious and hard to get wrong**.
- A first-time viewer finds it beautiful and immediately understandable.
