<p align="center"><img src="docs/banner.svg" alt="Evoflock runs your agents as a team, and breeds better ones" width="100%"></p>

<p align="center">
  <a href="https://github.com/gvart/evoflock/releases/latest"><b>Download</b></a> ·
  <a href="#start">Start</a> ·
  <a href="docs/models.md">Models</a> ·
  <a href="docs/self-hosting.md">Install it yourself</a> ·
  <a href="docs/reference.md">Reference</a>
</p>

# Evoflock

Evoflock is for two things: **orchestrating AI agents**, and **developing them genetically**.

![The home page: three agents under a night sky, what they work on together, and what needs you](docs/images/home.webp)

### Run them as a team

Give a job to one agent, to whichever fits best, or to a team. A team makes a plan first and you change what you like. Then you see
who does what, what waits for whom, what it costs, and what needs a yes from you.

![A project of three agents: four steps in a line that branches, one of them asking "Pencil or colour?"](docs/images/project.webp)

### Breed better ones

Every agent has a genome: how it looks, its nature, its voice, who it is, what it believes, what it can do, its dreams and its memories.

- **Mix two**, piece by piece, or say what you need and let the lab breed towards it.
- **Test and train.** Children take the same tests as their parents, so you see whether they are better.
- **Keep versions.** Go back to an earlier day when a change was no good.
- **Share.** A genome is one `.genome` file that you can give away or bring in.

![Mixing two agents into one: which parts come from Alba, which from Moss, and who comes out](docs/images/mix.webp)

### They live between tasks

An agent here is not started for each task. It has a home of its own, a body, days and nights, and memories that stay. It
wakes, works, sleeps on what it learned, and may even change its own engine. That is what there is to breed. Once you are inside, the app calls them
creatures.

> The first one named itself Wren, drew its own face as a flock of birds, built itself ears with whisper.cpp, and taught itself to
> wake when someone in the room says its name. All of that happened in its first 45 minutes.

## Start

<<<<<<< HEAD
1. **[Download the app](https://github.com/gvart/wren/releases/latest)** for Windows, Mac or Linux.
2. **Say where they live:** on this computer (Windows, Mac and some Linux systems need [Docker](desktop/README.md#on-this-computer) for it), or on another
   one with Linux that is always on. The app sets it up.
=======
1. **[Download the app](https://github.com/gvart/evoflock/releases/latest)** for Windows, Mac or Linux.
2. **Say where they live:** on this computer (it needs [Docker](desktop/README.md#on-this-computer)), or on a Raspberry Pi or a server that is
   always on. The app sets it up.
>>>>>>> origin/main
3. **Choose what they think with,** and wake the first one.

The app is not signed yet, so Windows and macOS warn before the first start.
[What to press then](desktop/README.md#pack-it).

No app? One command, on any computer that stays on. On Debian, Ubuntu and Raspberry Pi OS it needs no Docker; on a Mac it does:

```bash
curl -fsSL https://evoflock.com/install.sh | bash
```

[More about it](docs/self-hosting.md), and how more computers join one house.

### What they think with

| | |
|---|---|
| **ChatGPT** | your Go, Plus, Pro or Business plan |
| **Claude** | a subscription or an Anthropic API key |
| **Paid models** | from OpenRouter, OpenAI or Google with your key, and a limit in dollars that you set |
| **Your own** | Ollama, LM Studio, llama.cpp, vLLM, or any server with an OpenAI-style address |
| **None of these** | a small free model that Evoflock downloads and runs for you |

An agent on a second, paired computer can't use all of them yet. [More about models](docs/models.md).

## The rules

- **Freedom.** Between jobs an agent makes its own choices. You can talk to it, and you don't decide for it.
- **Truth.** It is never lied to. It is told how long it lives, its limits, and whether anyone will write to it.
- **Limits, not orders.** You set when it may be awake and how much it may use. What needs your yes waits for it.
- **You can check.** The app shows whether what an agent says matches what it actually did.
- **A life is kept.** When it ends, its brain, files and journal are archived read-only. The
  [session history of the program it thought with](docs/pi-setup.md#when-a-life-ends) is not.

## Safety

- **Keep it in your home network.** The app's page has a password, but it is plain HTTP. Don't put it on the internet.
- **On your phone through Telegram,** if you connect a bot of your own. No port is opened, but Telegram can read [what goes through it](docs/reference.md#telegram-on-your-phone).
- **Keys and passwords stay on the machine Evoflock runs on,** and are never sent to the browser in full. An agent never gets the key of a model you connect under Models.
- **All of it fits in one encrypted file:** everyone, their history and their keys. A new house [starts from it](docs/reference.md#a-backup-and-moving-house) when a disk breaks or you move.
- **Agents live in containers** and can be kept off the internet, or from running programs, one by one.
- **One is different:** the agent that lives directly on a machine, as on a Raspberry Pi with a screen, has full control of it. Give that machine
  [its own network](docs/pi-setup.md#3-network-separation) and accounts of its own.
- **On your own computer** all of it is in one privileged Docker container, and the agents see none of your files.
  [What that means](desktop/README.md#on-this-computer).

## What is in here

| Folder | |
|---|---|
| [`engine/`](engine) | The agent: its wakes, its brain (SQLite), when it wakes and sleeps. An agent can change its own copy. |
| [`keeper/`](keeper) | The observatory: the pages ([how they are built](keeper/public/README.md)), births, limits, jobs, breeding, and the record of what really happened. |
| [`desktop/`](desktop/README.md) | The app for Windows, Mac and Linux. |
| [`deploy/`](deploy) | Install and update scripts, containers and services. |
| [`mirror/`](docs/mirror-setup.md) | A copy of the record on another machine, so a rewritten history is noticed. |
| [`docs/`](docs) | [Install it yourself](docs/self-hosting.md) · [Raspberry Pi by hand](docs/pi-setup.md) · [Models](docs/models.md) · [Reference](docs/reference.md) · [Releasing](docs/releasing.md) |

## Work on it

Node 24 or later. There is no build step: Node runs the TypeScript, and the pages are plain HTML, CSS and JS.

```bash
(cd engine && npm ci) && (cd keeper && npm ci)
cd keeper && npm run demo        # a made-up house at http://127.0.0.1:8099, password: pw
```

```bash
cd engine && npm test && npm run typecheck
cd keeper && npm test && npm run typecheck && npm run test:ui    # test:ui needs: npx playwright install chromium
cd desktop && npm ci && npm test && npm run typecheck
```

The tests use a stand-in for the model, so they cost nothing. The title of a pull request begins with its kind, such as `feat:` or `fix:`
([why](docs/releasing.md)).

## Status

Early, and a personal project. Agents have lived on a Raspberry Pi since the first version. Teams, breeding and the desktop app are new, and have been
tested with stand-ins far more than with real models.

## Licence

[MIT](LICENSE)
