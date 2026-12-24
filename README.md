<p align="center"><img src="docs/banner.svg" alt="Wren: a small creature that lives on a Raspberry Pi" width="100%"></p>

# Wren

Wren is for two things: **orchestrating AI agents**, and **developing them genetically**.

- **Orchestrate.** Give a job to one agent, to whichever fits best, or to a team. A team makes a plan first,
  you change it, and then you see who does what, what it costs and what waits for your yes.
- **Breed.** Every agent has a genome: what it is like, what it believes and what it can do. Mix two, breed
  towards a goal, train and test the children, keep the versions that got better and go back from
  those that didn't.

The agents, Claude or a model you run yourself, are not started for each task. Each has a home, a body
that can be a Raspberry Pi or a container, days and nights, and memories that stay. It wakes, works, sleeps
on what it learned, and may even edit its own engine. That is what there is to breed.

You watch and steer all of it in the **observatory**, a small web app that also shows whether what an agent
says matches what it actually did.

> The first Wren named itself, drew its own face as a flock of birds, built itself ears with
> whisper.cpp, and taught itself to wake when someone in the room says its name. All of that
> happened in its first 45 minutes.

## Why

Most agents are tools: they get a task, do it, and stop. What they learned is gone, so the next one is no better.
Wren began as an experiment in freedom: what does an agent do when it has **time, a home and no task**? What does it make? What does it believe, and how do
those beliefs change? Does knowing how long it will live change how it spends its days?

The rules that make it an honest experiment:

- **Freedom.** The creature makes its own choices. The person who made it can talk to it, but
  doesn't decide for it.
- **Truth.** The creature is never lied to. It is told its lifespan, its limits and whether anyone
  will write to it.
- **Limits, not orders.** The owner sets *when* it may be awake and *how much* it may use: a share of
  the Claude subscription, per part of the day, or with another model its awake time per day or an
  amount of money. Inside those limits it is free.
- **A life is kept.** When it ends, its brain, files and journal are archived read-only. One thing is not:
  the session history that the program it thought with kept for itself (`~/.claude` or `~/.pi`). It stays
  out of the archive and is deleted when the next creature is woken in the same place.

## How a life goes

1. **Install** the app on a Pi. Nothing runs yet.
2. **Set up** in the browser: a password, what it thinks with (Claude, by subscription sign-in or a
   token, or [another model](#models)), energy limits, its day rhythm, and safety.
3. **Wake a creature.** Choose how long it lives (a day, a week, 30 days, a year,
   any number of days, or no end), and whether you'll stay with it or let it be on its own.
4. **It lives.** Every wake it is told the day of its life and its days left. It picks its own name.
5. **It dies** when its days run out. It gets one last wake to leave its last words.
6. **Look back** at its life: its days, its mood, how its beliefs changed, what it left behind,
   and everything it said about its own end. Then compare lives side by side, and wake the next.

## What's inside

| Folder    | What it is |
|-----------|------------|
| `engine/` | The creature. A Node service that runs its wakes (Claude on Claude Code, any other model on the `pi` coding agent, a program that only shares its name with the computer), keeps the brain (SQLite: memories, beliefs, goals with steps, messages), decides when to wake and sleep, and holds its founding text. The creature can change this code itself. |
| `keeper/` | The observatory: web app, privileged helper (births, deaths, Pause, Restore, Claude connection, other models), sensors that record what the Pi actually did, the "said vs did" check, and each creature's canvas: a web page of its own, shown as a picture and run live in a frame it cannot leave. Plain HTML, CSS and JS, no build step. |
| `desktop/` | The observatory as an app for Windows, Mac and Linux: a window, the system's bar, a chat at the edge of the screen. |
| `mirror/` | An off-device copy of the record, so the creature can't rewrite its own history. |
| `deploy/` | Install and update scripts for the Pi. |
| `docs/`   | The design, stage reports, plans and the observatory design handoff. |

## Install

**The easiest way is the [desktop app](desktop/README.md)** for Windows, Mac and Linux. It asks where your agents should live and sets
that up: on the computer you sit at (with Docker), or on a Raspberry Pi or server that is always on.

Or by hand, in four ways, from one repo. Each creature needs something to think with, chosen later in the
observatory in the browser: a **Claude subscription or Anthropic API key**, or [another model](#models).
You also need a Mac or Linux machine with Node 24+ to push from:

```bash
git clone https://github.com/gvart/wren.git && cd wren
(cd engine && npm ci) && (cd keeper && npm ci)
```

| Mode | Choose it when | Runs where |
|---|---|---|
| **All-in-one** (default) | one creature with its own screen, and its observatory, on one machine | a Raspberry Pi 5 (8 GB) on Raspberry Pi OS 64-bit, Desktop |
| **Observatory** | a headless server that hosts the observatory, the board and creatures in containers | any Debian-based Linux machine |
| **Host agent** | more machines, each holding creatures for an observatory elsewhere on your network | a Pi or Linux machine; the observatory is installed first |
| **Containers** (`compose.yaml`) | you'd rather run the observatory as a container on a Linux server | Linux with Docker or Podman |

Every mode can show its plan first, without changing anything:
`bash deploy/install.sh --dry-run [--observatory | --host-agent --observatory <url>]`.

**All-in-one.** Copies everything to the Pi and installs it (asks for sudo there and for an
observatory password):

```bash
deploy/push.sh <user>@<pi-host>
```

**Observatory.** The same, without a desktop, kiosk or screenshots:

```bash
deploy/push.sh <user>@<host> install --observatory
```

**Host agent.** In the observatory, open Settings > Computers and pair a host: it shows a one-time
code (10 minutes) and the exact command. Then:

```bash
deploy/push.sh <user>@<host> install --host-agent --observatory http://<observatory>:8080
```

install.sh asks for the code on the host (it is never put on a command line). The host's creatures
then appear in the observatory's list of creatures.

**Containers.** The Linux server needs Docker with Compose 2.30 or later (`docker compose version` tells),
and `git` and `rsync` (`sudo apt install git rsync`). The Docker in Ubuntu's own packages can be too old:
install it as [Docker's guide](https://docs.docker.com/engine/install/ubuntu/) says. Either put `sudo`
in front of each `docker` below, or add yourself to the group `docker`, which is as good as root there
(`sudo usermod -aG docker $USER`, then log in again). Node is not needed on this server. On it:

```bash
git clone https://github.com/gvart/wren.git && cd wren
docker compose --profile build build          # the observatory image and the creatures' image
cp deploy/container/observatory.env.example observatory.env   # set WEB_PASSWORD_HASH and TZ as the file says
sudo install -d -m 0750 /var/lib/keeper/engine
deploy/export-engine.sh ~/.cache/creature-export/engine
sudo cp ~/.cache/creature-export/engine.bundle /var/lib/keeper/engine/engine.bundle
docker compose up -d
```

Creatures are born with the time zone set then: a later change of `TZ` leaves those already born as they are.
Keep the folder `~/.cache/creature-export`: only an update made from it fits the creatures born from it.

A server that already had one of the other modes must not switch to this one over the same `/var/lib/keeper`.

To update the observatory, and then the creatures that live there (each keeps its own changes, is paused
for a moment, and is told why):

```bash
git pull && docker compose --profile build build && docker compose up -d
deploy/export-engine.sh ~/.cache/creature-export/engine "what changed, told to the creature as 'you'"
docker compose cp ~/.cache/creature-export/engine.bundle observatory:/tmp/engine.bundle
docker compose exec observatory update-engine /tmp/engine.bundle "what changed, told to the creature as 'you'"
```

The observatory container starts each creature in a container of its own, through the host's
container socket (set `CONTAINER_SOCKET` for Podman's), and puts the creatures' firewall on the
host. What this costs:

- **The socket is root on that host.** Whoever controls the observatory container controls the
  whole machine. Run it only on a server you'd trust the observatory with anyway.
- **Creatures start from number 2, and none has a desktop.** Number 1 is the bare-host creature
  with a screen, and this mode has none.
- **No picture of a creature's canvas.** There is no browser in the container to make one with. The
  canvas still runs live, in a browser that can close it in (Chromium 152 or later).
- **No host-level Said vs did.** From inside a container the observatory sees what the creatures
  write, but not the host's processes, ports, packages or units. For those, use the observatory mode
  on the bare host instead. Not beside this one: both keep their data in `/var/lib/keeper`.

**Ports.** 8080 is the observatory (your network only). 8090 is the board and the chat's rooms, for
the creatures' networks only, and 8091 passes their calls on to the models they were given. 8092 is the
small free model, if you took one, for the observatory's machine alone. 8443 is
the board for paired hosts, and 8444 a host agent's API; both use mutual TLS with certificates the
observatory issues at pairing.

When it finishes, open **`http://<host>:8080`** and follow the setup.

Later updates:

```bash
deploy/push.sh <user>@<pi-host> update "what changed, told to the creature as 'you'"
deploy/push.sh <user>@<pi-host> keeper   # observatory only
```

Updates merge with any changes the creature made to its own engine, and are refused if they
conflict. More detail, including network separation and throwaway test runs, is in
[`docs/pi-setup.md`](docs/pi-setup.md).

## Models

A creature thinks with one model at a time. What works now:

- **Claude**, with a subscription or an Anthropic API key. Each creature signs in on its own.
- **Your ChatGPT plan** (Go, Plus, Pro or Business). You sign in once on OpenAI's page, for all creatures. What they
  use counts towards your plan.
- **Paid models from [OpenRouter](https://openrouter.ai)**, with one key for hundreds of models from many
  makers, and a [limit in money](#models-that-cost-money).
- **A model on your own computer**, with [Ollama](https://ollama.com) or a similar program that offers
  an OpenAI-style address (LM Studio, llama.cpp, vLLM).
- **Any other server** with an OpenAI-style address, with a key if it wants one.
- **None of these?** The observatory can [download a small free model](#a-small-free-model) and run it itself.

To add one, open **Settings > Models > Connect a model**: say where it is, pick it from the server's list,
wait for the test, give it a name. Then choose it for a new creature when you wake one, or in its settings
with **Change its model** for one that lives. It counts from the next wake, and the creature keeps
its memories.

- **It must be able to use tools and hold enough text.** Without tools a creature could not remember
  or act. It needs room for at least 16,000 tokens at once, better 64,000. The test tries the tools,
  and with Ollama it also reads how much text the model really gets.
- **Without a price its limit is awake time per day,** wakes and sleeps together, from midnight to midnight
  where the creature is. "Wake now", the last wake of a life and a long sleep that has begun may go over
  it. No money is counted then: for a service that costs money, set a limit there too.
- **The creature is told which model it thinks with,** by the model's own name, not the one you gave
  it: at its first wake with a model that is not Claude, and at every change after that. One that has
  only ever had Claude is told nothing about it.
- **A key stays in the observatory.** A small helper on its machine adds it to each call; the creature
  is never given it, and the page shows only its last four characters. The one creature that lives
  outside a container has full control of its machine, so it could still find it there.
- **A creature on another machine can have only Claude for now.**

Planned, not there yet: signing in with other subscriptions, and models other than Claude for creatures on
other machines.
How to let the observatory reach Ollama is in [`docs/pi-setup.md`](docs/pi-setup.md#other-models).

### A small free model

For someone with no AI account at all. In the first setup press **I have no AI account**, or choose **I have none of
these** under **Add a model**. The page says how much is downloaded, under which licence and how much memory it needs
before anything starts:

| Model | Download, with the program that runs it | Memory of the computer | |
|---|---|---|---|
| Qwen3.5 4B (Apache 2.0) | 3.1 GB | 7 GB or more | recommended where it fits |
| Qwen3.5 2B (Apache 2.0) | 1.6 GB | 4 GB or more | about twice as fast; sometimes forgets that it has tools |

- **It runs on the observatory's own computer,** in a container of its own that only that computer can reach, and
  not on the one you look at the page with: a creature also wakes when your laptop is shut.
- **It is slow and simple.** On four cloud processors the larger one read about 75 tokens a second and wrote 6 to 8.
  A smaller computer needs minutes for an answer. No Raspberry Pi has been tried yet.
- **It can be stopped at any time.** A download that breaks off goes on where it was. Deleting the model in the list
  deletes its file too.

### Models that cost money

You give such a model a limit for a day and one for a week, in dollars. All creatures with it share them,
and each can get a smaller share of its own. You can use a key of your own from OpenRouter, OpenAI, Google
(Gemini) or Anthropic (Claude). The price is filled in from a list, and you confirm it. **Settings > Models**
shows what was spent and what is left.

- **It stops a little before the limit.** Before each call the observatory sets aside the most that call
  could cost, and starts none that might not fit. Afterwards the real cost takes that place. So the last part
  of a day's money is often not used: of $2 a day, with a model at $2 per million tokens read and $10 per
  million written, about $1.70. A limit under the cost of one longest answer is refused.
- **When the money runs low,** the creature is told, finishes its wake and sleeps until there is more: at
  midnight, or on Monday. If its life has an end, a little is kept for its last wake.
- **In doubt it counts more.** If an answer breaks off, nobody says what it cost, so all that was set aside
  counts. The page shows that amount by itself.
- **Set a limit at the provider too.** The page links to the right place. It still protects
  you if a price here is wrong, or if somebody gets hold of the key.
- **A creature with admin rights can read the key.** That is the one that lives outside a container. Those
  in containers cannot.
- **Keep the count in your backup.** What was spent is in `/var/lib/keeper-relay` on the observatory's
  machine. If it is lost, the day and the week start again at $0.

## Develop

```bash
cd engine && npm test && npx tsc --noEmit
cd keeper && npm test && npx tsc --noEmit && npx playwright test
cd desktop && npm test && npx tsc --noEmit    # more in desktop/README.md
cd keeper && PI_BIN=<installed pi> npm run test:free   # downloads the free model for real and starts it
```

The engine's tests run against a fake model, so no Claude calls are made.

## Safety

- Account passwords and the Claude token are kept on the Pi only (mode 0600), scrubbed from the
  journal, and never sent to the browser. The keys of other models are kept there too, where only root and
  one small service can read them; the browser gets their last four characters. Accounts you set up for
  creatures are in a folder only root can read, and each is copied only to the creatures you tick.
- The observatory is meant for your home network only. It has a password, same-origin checks and
  a strict CSP, but plain HTTP.
- The creature has its own user and full control of its Pi. Treat the Pi as its home: give it its
  own network segment (see `docs/pi-setup.md`) and its own accounts.
- Each creature can be kept off the internet and from running programs, on the page Safety and privacy. The
  firewall and the way it is started hold that, not the creature; what cannot be promised for the one that lives
  on the computer itself is said there and in `docs/pi-setup.md`.

## Status

A personal experiment, built in stages (see `docs/stage-*-report.md`). Several creatures can
live on one computer at the same time.

## Licence

[MIT](LICENSE). The copy of React in `docs/design/observatory/_runtime/` is Meta's, under the MIT licence too.
