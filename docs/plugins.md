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

Blocks: `title`, `text`, `chip`, `person`, `number`, `picture`, `film`, `progress`, `curve`, `table`, `change`, `time`, `phone`,
`places`, `page`, `checks`. A block that is
missing is added to the app for everybody, never drawn by one plugin for itself.

What stands in braces is filled from the link of a card or from what a read picked. There are no conditions and no loops.

A button opens a link, starts a job with a sentence, or uses a tool. A tool that changes something waits for a yes, as it does
for an agent.

## More parts, asked for by the first connections

| Part | What it says |
| --- | --- |
| `connect.sign: "app"` with `kind` | the app's own tools and sign-in of a kind in `connection-kinds.ts` (YouTube, Buffer, GitHub). Only in a plugin that comes with the app. Its reads may be a `tool` or a path to `get` |
| `connect.reads` | another address of the same tool server, where reads are asked (Cloudflare) |
| `choose` | what a person chooses once, `per` `connection` (an organization) or `project` (a repository, a board). A read gets it by its name in braces and can still be asked by itself |
| `pins` | what a person pins to a project, found with a read that takes `{q}`. Reads get each as `{pinned}` |
| `busy` | a read with fields where an item starts and ends: while one runs, what agents ask their person waits |
| `save` | a button under an agent's answer. Its tool gets `{title}` and `{text}` |
| a read as a list | up to three ways to ask the same. The first whose tool the server has is used |
| `read.own: "calls"` | asks nobody: what the home wrote down of this connection's calls (tool, at, price, file, input, answer) |
| `read.look` | asked again when somebody looks, at most that often. `every` and `look` may stand together |
| `read.not` | items where a picked field has one of these values are left out |
| `read.items: "."` | the answer itself is the list |
| `{today}`, `{tomorrow}`, `{now}` | filled by the home, in the person's time zone |
| `pick` | a path may walk through a list by a number (`videos.0.title`) and name a second place, `start.dateTime\|start.date` |
| `card.call`, `takes`, `gives` | a card that belongs to an agent's call of a tool, not to a link. A read that wants only what the call takes is asked before the yes (a price), the others after it |
| `card.read` as a list | up to four reads fill one card. What a later one picks wins |
| `card.every` | how often it is asked again while the card is on the screen |
| `card.decode` | a part of the link that hides others (Google's `eid`) |
| `card.joins` | cards of any plugin that say the same here, such as `{ "commit": "{sha}" }`, are drawn as one chain |
| `panel.parts` | up to three lists in one strip |
| `names` on a panel or a widget | what a picked field is called. Fields show in the order of `pick`, the first one large |
| `starts[].when: "before"` with `at` and `minutes` | so long before a time in the list already held |
| `starts[].own` | a start that the app has already (`starts.ts`). Only in a plugin that comes with the app |
| more blocks | `time` (with `end`), `phone`, `places`, `page`, `checks`; a `curve` takes `mark` |

How the home will treat these (not built yet):

- An answer of a tool server is taken from its structured content first, then from its text as JSON.
- A card whose read answers with items takes the first one. A block whose value came back empty is left out.
- A `{name}` that ends a link takes the rest of the path. A host of a link may begin with `*.`: it is matched, never called.
- A mention fills its card from the item that was picked.
- A value from a link or from what somebody typed that is put into a longer text (a query such as `key = "{key}"`) may hold
  letters, digits, spaces and `. _ : @ / -`. Anything else is refused. It is never put into something a tool runs as code.
- A picture or film is fetched by the home together with the read, from hosts in `reaches` only, and that copy is shown.
- `keep: false`: held in memory until the next asking, never written down.
- A button with a tool always waits for a yes, whatever the server says of that tool. Only what `reads` name is asked without one.
- Agents may leave one line at a link (a lesson). The app keeps it, also after the connection is gone, and shows it on the
  card and in lists. This is a part of the app, not of a plugin.
- Undo (the value from before a change) and what a connection spent against a limit are kept by the home. Not in the format yet.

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
