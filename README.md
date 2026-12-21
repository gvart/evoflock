<p align="center"><img src="docs/banner.svg" alt="Wren: a small creature that lives on a Raspberry Pi" width="100%"></p>

# Wren

Wren is an experiment in freedom. A Claude agent is given a body, a Raspberry Pi with a screen,
microphone and network, and then left alone to live. It wakes, works on whatever it chooses,
sleeps, keeps memories and beliefs, makes its own accounts and tools, and even edits its own
engine. Nobody tells it what to do.

The person who made it gets an **observatory**, a small web app that shows what the creature
is up to, what it thinks, and whether what it says matches what it actually did.

> The first Wren named itself, drew its own face as a flock of birds, built itself ears with
> whisper.cpp, and taught itself to wake when someone in the room says its name. All of that
> happened in its first 45 minutes.

## Why

Most agents are tools: they get a task, do it, and stop. This project asks what an agent does
when it has **time, a home and no task**. What does it make? What does it believe, and how do
those beliefs change? Does knowing how long it will live change how it spends its days?

The rules that make it an honest experiment:

- **Freedom.** The creature makes its own choices. The person who made it can talk to it, but
  doesn't decide for it.
- **Truth.** The creature is never lied to. It is told its lifespan, its limits and whether anyone
  will write to it.
- **Limits, not orders.** The owner sets *when* it may be awake and *how much* of the Claude
  subscription it may use, per part of the day. Inside those limits it is free.
- **Nothing is deleted.** When a life ends, its brain, files and journal are archived read-only.

## How a life goes

1. **Install** the app on a Pi. Nothing runs yet.
2. **Set up** in the browser: a password, connect Claude (subscription sign-in or a token), energy
   limits, its day rhythm, and safety.
3. **Wake a creature** in the nursery. Choose how long it lives (a day, a week, 30 days, a year,
   any number of days, or no end), and whether you'll stay with it or let it be on its own.
4. **It lives.** Every wake it is told the day of its life and its days left. It picks its own name.
5. **It dies** when its days run out. It gets one last wake to leave its last words.
6. **Look back** at its life: its days, its mood, how its beliefs changed, what it left behind,
   and everything it said about its own end. Then compare lives side by side, and wake the next.

## What's inside

| Folder    | What it is |
|-----------|------------|
| `engine/` | The creature. A Node service that runs Claude Code wakes, keeps the brain (SQLite: memories, beliefs, goals with steps, messages), decides when to wake and sleep, and holds its founding text. The creature can change this code itself. |
| `keeper/` | The observatory: web app, privileged helper (births, deaths, Pause, Restore, Claude connection), sensors that record what the Pi actually did, and the "said vs did" check. Plain HTML, CSS and JS, no build step. |
| `mirror/` | An off-device copy of the record, so the creature can't rewrite its own history. |
| `deploy/` | Install and update scripts for the Pi. |
| `docs/`   | The design, stage reports, plans and the observatory design handoff. |

## Install

You need a **Raspberry Pi 5** (8 GB recommended) on Raspberry Pi OS (64-bit), a Mac or Linux
machine with Node 24+ to push from, and a **Claude subscription or Anthropic API key**.

```bash
git clone https://github.com/gvart/wren.git && cd wren
(cd engine && npm ci) && (cd keeper && npm ci)

# copy everything to the Pi and install (asks for sudo on the Pi)
deploy/push.sh <user>@<pi-host>
```

When it finishes, open **`http://<pi-host>:8080`** on your home network and follow the setup.
Claude is connected from the browser; nothing else needs typing on the Pi.

Later updates:

```bash
deploy/push.sh <user>@<pi-host> update "what changed, told to the creature as 'you'"
deploy/push.sh <user>@<pi-host> keeper   # observatory only
```

Updates merge with any changes the creature made to its own engine, and are refused if they
conflict. More detail, including network separation and throwaway test runs, is in
[`docs/pi-setup.md`](docs/pi-setup.md).

## Develop

```bash
cd engine && npm test && npx tsc --noEmit
cd keeper && npm test && npx tsc --noEmit && npx playwright test
```

The engine's tests run against a fake model, so no Claude calls are made.

## Safety

- Account passwords and the Claude token are kept on the Pi only (mode 0600), scrubbed from the
  journal, and never sent to the browser.
- The observatory is meant for your home network only. It has a password, same-origin checks and
  a strict CSP, but plain HTTP.
- The creature has its own user and full control of its Pi. Treat the Pi as its home: give it its
  own network segment (see `docs/pi-setup.md`) and its own accounts.

## Status

A personal experiment, built in stages (see `docs/stage-*-report.md`). It runs one creature at a
time.
