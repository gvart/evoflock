# Plugins

A plugin is one file of facts about a service, `evoflock-plugin.json`. It says how to connect, what to read there, and where
that shows in the app. The home asks the service, and the app draws what came with its own blocks, so every plugin looks like
Evoflock. The connections that come with the app are plugins too, in `keeper/plugins/<id>/`.

This page is the contract. The format and its checker are in `keeper/src/plugin.ts`; `keeper/plugins/linear/` is an example.
What is built of it so far: the format and the checker. Nothing reads, draws or installs a plugin yet.

## The parts

| Part | What it says |
| --- | --- |
| `plugin` | `1`, the number of this format |
| `id`, `name`, `version`, `maker`, `about` | who it is |
| `connect` | `{ "sign": "mcp", "at": … }` for a tool server one signs in to, `{ "sign": "key", "base": …, "how": "bearer" }` for a key, `{ "sign": "none" }` with a program |
| `reaches` | every host that is called for it. Nothing else is called |
| `guide` | what agents are told about the service, up to 6,000 letters |
| `program` | a tool server of its own, which runs in a closed box (below) |
| `reads` | named questions that only read: a `tool` or a path to `get`, its `input`, where the `items` are, which fields to `pick`, how often (`every`), and `keep: false` when no answer may be remembered |
| `cards` | which links become a card in the chat, the read that fills it, the blocks, up to three buttons |
| `mentions` | what @ in the chat box offers: a read that takes `{q}`, and the card it becomes |
| `panel` | the strip a project gets: `list`, `board`, `numbers` or `curve` |
| `widget` | the tile on Home and in the Mac's menu: `number`, `count`, `list` or `curve` |
| `starts` | what starts a job: a read that got a `new` item, or one that `changed` |
| `news` | the line an agent gets when it wakes, with `{new}` and `{count}` |
| `first` | what the page shows right after the sign-in, and up to three things to try |
| `leave` | the page at the service where a person removes Evoflock |

Blocks: `title`, `text`, `chip`, `person`, `number`, `picture`, `film`, `progress`, `curve`, `table`, `change`. A block that is
missing is added to the app for everybody, never drawn by one plugin for itself.

What stands in braces is filled from the link of a card or from what a read picked. There are no conditions and no loops.

A button opens a link, starts a job with a sentence, or uses a tool. A tool that changes something waits for a yes, as it does
for an agent.

## What only reads

A read is asked by the home itself, for the person, without a yes. So it may only use a tool that its server marks as reading,
or a path that is asked with GET, and never a tool that costs money. A read with `every` wants nothing in braces; the others are
asked when a card or a search needs them.

## A program

A plugin may bring a tool server of its own: `"program": { "run": ["node", "server.js"], "files": { "server.js": "<sha256>" } }`.

- It runs in a box of its own, never where an agent lives: it sees no sign-in of a model and no file of the home.
- Out of the box it reaches the hosts in `reaches` and nothing else.
- `run` begins with `node` or `python3`. Finished (compiled) programs are not taken.
- Every file is named with its sha256, and every package with its exact version, so that a yes covers exactly what was seen.
  The home fetches the packages; the program cannot.
- With `"sign": "key"` it is given the key of its connection, which can go nowhere but to those hosts.

## From a repository

A person pastes the address of a repository. The home takes the file at a tag or an exact commit, never from a moving branch,
and shows who made it, which hosts it reaches, which tools it uses by itself, which tools change things, its guide, and whether
it brings a program. A newer version asks again only when one of these changed (`reachesMore`).

## After it is removed

What was made here stays. What was remembered of the service is erased. Cards turn grey, starts pause, and a step that needs it
asks in the chat.
