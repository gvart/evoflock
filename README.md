<p align="center"><img src="docs/banner.svg" alt="Evoflock: agents you keep" width="100%"></p>

<p align="center">
  <a href="https://github.com/gvart/evoflock/releases/latest"><b>Download</b></a> ·
  <a href="#start">Start</a> ·
  <a href="docs/models.md">Models</a> ·
  <a href="docs/self-hosting.md">Install it yourself</a> ·
  <a href="docs/reference.md">Reference</a>
</p>

# Evoflock

**Agents you keep.** They learn how you like things done, train for your work, and stay. Evoflock is a free, open-source app that runs
one of them, or a whole team, on your own laptop or any other computer you have.

![The page Agents: twelve agents in three groups under a night sky. Three are awake, and two need an answer](docs/images/home.webp)

### They learn how you work

An Evoflock agent has genes, a memory and versions you can freeze. It keeps what it learned about you and about the job, and you can read
all of it. Freeze a version you like and it starts every job the same, while tests show how alike its results are.

### You can check whether they are any good

- **Train.** A copy practises, and you decide which new habits the real one keeps.
- **Measure.** Its model takes the same tasks alone, so you see what the agent adds, and also when it adds nothing.
- **Breed.** Mix two, piece by piece, and give the child the same tests as its parents.

The benchmarks are our own view of what a good agent does. We chose the tasks. [Read them](https://evoflock.com/benchmarks), or write your own.

![Mixing two agents into one: which parts come from Alba, which from Moss, and who comes out](docs/images/mix.webp)

### They live on your own laptop

The app puts them on the computer you work at. They see only the folders and programs you open for them, and they sleep when it does. Want them
to go on? A Raspberry Pi, a mini PC, an old laptop, a workstation or a rented server will do. Add others with one command. Agents on an added
computer can talk with the rest, but can't join their projects or the lab yet.

### They work as a team

Give a job to one agent, to whichever fits best, or to a team that plans it first. One agent looks after your home: tell it what you want done, and it
finds who can. Somebody who comes for a single job may leave again. Whoever you like stays.

They share rooms, whiteboards and files, and use the mail, calendar or folder you connect.

![A plan for three days in Lisbon, shared out over three agents](docs/images/project.webp)

### You have the last word

Agents ask before they change anything through a connection. You set limits, and the app shows whether what they say matches what they did.
It works with any AI model, and an agent can leave as a file for other AI tools.

> The first one named itself Wren, drew its own face as a flock of birds, built itself ears with whisper.cpp, and taught itself to
> wake when someone in the room says its name. All of that happened in its first 45 minutes.

## Start

1. **[Download the app](https://github.com/gvart/evoflock/releases/latest)** for Windows, Mac or Linux.
2. **Say where they live:** on this computer (Windows and some Linux systems need [Docker](desktop/README.md#on-this-computer) for it), or on another
   one with Linux that is always on. The app sets it up.
3. **Choose what they think with,** and say who you are. The one that looks after your home wakes, and you tell it what you want done.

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
