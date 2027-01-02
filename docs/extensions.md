# Extensions

An extension is one file of facts about a service, `evoflock-extension.json`. It says how to connect, what to read there, and where
that shows in the app. The home asks the service, and the app draws what came with its own blocks, so every extension looks like
Evoflock. The connections that come with the app are extensions too, in `keeper/extensions/<id>/`.

This page is the contract. The format and its checker are in `keeper/src/extension.ts`; `keeper/extensions/linear/` is an example.
What is built of it so far is told at the end of this page, under "From a repository" and the notes before it.

## Your first extension

The shortest way in is to copy one that works. `docs/examples/morning-round/` is a whole extension in two files: it
arranges Home, adds a screen made of the app's own parts, and brings a page of its own.

1. **Copy the folder** and change `id` (small letters, it names your extension for good), `name`, `maker` and `about`
   (one line of up to 80 letters).
2. **Check it.** In `keeper/`, after `npm ci`: `npm run check-extension -- <your folder>`. It says in sentences what a
   home would refuse, and otherwise what your extension reaches, reads and changes: the same things a person sees before
   the yes. Run it after every change.
3. **A screen of the app's parts.** A read names what the screen shows. The home's own things need only their name:
   `"reads": { "waits": { "own": "waits" } }`, with `agents`, `work`, `waits` or `projects`. A part then says
   `{ "name": "Waits for you", "read": "waits", "show": "list" }`; `show` is `list` or `board`. The app draws it, so you
   write no layout.
4. **A page of your own.** Write `round.html` beside the file, name it under `frame.files` with its sha256, and give a
   screen `"frame": "round.html"` in place of `parts`. The check prints the right sha256 whenever the page changed. The
   page has no network. It gets the app's colours in its address (`?look=dark&bg=%23…&text=…&quiet=…&line=…&acc=…`), and
   what `rights` name as a message once the person said yes on the screen:
   `{ "evoflock": "home", "agents": [{ "name", "state" }], "work": [{ "text", "by", "state", "at" }] }`. It comes again
   whenever something changes. `round.html` shows how to listen.
   `npm run check-extension -- <your folder> --run` opens the page as the app would: closed in, with the colours in
   its address, then told a few made-up agents and pieces of work for the rights it names. It says what the page shows
   before and after, what it asked the network for (that never comes in a home) and what it threw. It needs the browser
   of the page tests (`npx playwright install chromium`, or `CHROMIUM=<path>`).
5. **Try it in a home.** Settings, Extensions, Your app, "Add from a file": choose `evoflock-extension.json` and your
   pages together. It is tried for 30 seconds, "Keep it" keeps it, "Remove" takes all of it away again.
6. **A card for links** needs a service: `connect` with `"sign": "mcp"` and the address of its tool server, a read that
   uses one of its reading tools and says which fields it uses (`"pick": { "title": "name" }` gives each item's `name` as
   `{title}`), and a card with the `link` it stands for and the blocks it shows under `show`.
   `docs/examples/errands/` is one to copy: a card with the three kinds of button (`tool`, `job`, `open`, and `if`
   for a button that is not always there), a tile and the first things after the sign-in. Its `answers.json` says what
   the service's tools would answer, so `npm run check-extension -- <your folder> --run` fills the card and says what
   each button would do, without the service.
   `docs/examples/greenhouse/` adds what a service with several teams or places needs: a choice the person makes once
   (`choose`), a tile that counts and a project's board, both only of what was chosen.
   In a home such an extension works with the tool server that the person connected under Services by signing in, at
   exactly the address in `connect.at`. `starts` of such an extension are off until its person switches each one on: see "What it can start". `news` is checked and handed to no agent; the tile on Home says by itself how many of its things are new.
   `docs/examples/harbour-weather/` is one for a service that has no sign-in, only a key: it reads by path, and its
   `answers.json` names paths in place of tools ("A service with a key" below).
7. **A service of your own, without a server.** `docs/examples/shelf/` brings a program: a small tool server in one
   file that the home runs in a closed box. It gives a card, a tile on Home and a panel for a project. Its `server.js`
   says in its first lines what a program must answer. `npm run check-extension -- <your folder> --run` starts your
   program and asks it what a home would ask: it shows what every read gets, fills one card, and names what a home
   would miss.
8. **Share it.** Push the folder to a public repository at GitHub. Another person types `owner/name` (or
   `owner/name#folder`) under Extensions, Find more, sees one sheet of what it reaches, and adds it. A tag
   (`owner/name@v0.1.0`) names one version for good.

What each way takes: from a repository a home takes the service's side (cards, tile, strip, program) and what changes
the app as data: `look`, `arrange` and screens made of the app's parts. The sheet names each change, and it is kept
switched off until the person tries or keeps it under "Your app". A page you wrote yourself (`frame`) is taken only from
a file added by hand; from a repository the sheet says that it stays off. A newer version changes nothing in a home
until the person adds it again and says yes to its sheet.

## The parts

| Part | What it says |
| --- | --- |
| `extension` | `1`, the number of this format |
| `id`, `name`, `version`, `maker`, `about` | who it is |
| `connect` | `{ "sign": "mcp", "at": … }` for a tool server one signs in to, `{ "sign": "key", "base": …, "how": "bearer" }` for a key (see "A service with a key"), `{ "sign": "none" }` with a program |
| `reaches` | every host that is called for it. Nothing else is called |
| `guide` | what agents are told about the service, up to 6,000 letters |
| `program` | a tool server of its own, which runs in a closed box (below) |
| `reads` | named questions that only read: a `tool` or a path to `get`, its `input`, where the `items` are, which fields to `pick`, how often (`every`), and `keep: false` when no answer may be remembered |
| `cards` | which links become a card in the chat, the read that fills it, the blocks, up to three buttons |
| `mentions` | what @ in the chat box offers: a read that takes `{q}` (two letters or more) and picks a `title` and an https `link` for each item. Taking one writes its link into the message, where it becomes the card. Where somebody in the room has that name, people come first |
| `panel` | the strip a project gets: `list`, `board`, `numbers` or `curve` |
| `widget` | the tile on Home and in the Mac's menu: `number`, `count`, `list` or `curve` |
| `starts` | what starts a job: a read that got a `new` item, or one that `changed`. In an extension from a repository each one is off until its person switches it on: see "What it can start" |
| `news` | checked, and handed to nobody: what an extension reads with your sign-in is for your own screen, never for an agent. What is new since you last looked at Home stands on the tile as "2 new" |
| `first` | what the page shows right after the sign-in, and up to three things to try |
| `leave` | the page at the service where a person removes Evoflock |

Blocks: `title`, `text`, `chip`, `person`, `number`, `picture`, `film`, `progress`, `curve`, `table`, `change`, `time`, `phone`,
`places`, `page`, `checks`. A block that is
missing is added to the app for everybody, never drawn by one extension for itself.

A block is one kind with its text, `{ "chip": "{state}" }`; beside it may stand `name`, `mark`, `end`, `to`, `icon`,
`before`, `than` and `if`. A `progress` wants a share from 0 to 1 (or a percentage above 1), a `number` a number.

What stands in braces is filled from the link of a card or from what a read picked. There are no conditions and no loops.

A button opens a link, starts a job with a sentence, or uses a tool. A tool that changes something waits for a yes, as it does
for an agent.

| A button | What it says |
| --- | --- |
| `name` | its words, up to 30 letters |
| `open` | an https address to open, such as `{link}` |
| `job` | a sentence that is written into the chat box for an agent |
| `tool`, `input` | a tool of the service that changes something, and what it is given; the home fills what is in braces |
| `if` | a field the card's read picks: the button is there only while it says yes or holds something |

A button has exactly one of `open`, `job` and `tool`. A card has up to three, and one more when one of them opens `{link}`.

## More parts, asked for by the first connections

| Part | What it says |
| --- | --- |
| `connect.sign: "app"` with `kind` | the app's own tools and sign-in of a kind in `connection-kinds.ts` (YouTube, Buffer, GitHub). Only in an extension that comes with the app. Its reads may be a `tool` or a path to `get`. At GitHub such a path is a search or lies in a project the person chose, and it is only read for their own screen, never for an agent |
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
| `card.joins` | cards of any extension that say the same here, such as `{ "commit": "{sha}" }`, are drawn as one chain |
| `panel.parts` | up to three lists in one strip |
| `names` on a panel or a widget | what a picked field is called. Fields show in the order of `pick`, the first one large |
| `starts[].when: "before"` with `at` and `minutes` | so long before a time in the list already held |
| `starts[].own` | a start that the app has already (`starts.ts`). Only in an extension that comes with the app |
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
  card and in lists. This is a part of the app, not of an extension.
- More in the format since: `busy.not`, a block's `if` (a chip that shows only when a field says yes), the block `sound`,
  `gallery` for a panel and for `first`, and `empty`, the line of a panel or widget when nothing came.
- The richer blocks: `media`, `cover` (with `icon`), `gallery`, `compare`, `people`, `date`, `countdown`, `timeline`, `bars`,
  `diff`, `steps`, `code`, `rows`, `spend`, `todo`; `change` takes `to`. A panel and a widget can show `gallery`, `timeline`,
  `bars` and `spend`. `extension.ts` says what list each takes. `words` on a read says what a value is called and its colour
  (`ok`, `warn`, `bad`, `calm`). A read of a card of a link may want `{link}`. A button's input may use what was chosen.
- Also `scenes`, `stages`, `labels`, `priority`, `live`; a `number` takes `before`, a `curve` takes `than` and a `mark` that is
  a stretch; a panel can show `calendar` and `burn`.
- An answer that is an object around exactly one list is taken as that list where `items` is ".". A read that fails for a
  start, a strip or a tile is tried again at its next time and shows in the connection's health after three failures; it
  never starts a job and never looks like zero.
- A time may be ISO or a number of milliseconds or seconds. A `progress` of something that runs shows its time so far
  against how long such runs took in this home, never a made-up percentage.
- Two cards belong to one chain when a name of `joins` is the same in both, or the one's value stands as a whole word in
  the other's.
- Not there yet: a picture of a website taken by the home (`site`), values set in a card before a call (`choices`).
- The first pieces of the engine are in `keeper/src/extension-read.ts`: filling braces, picking, which link is which card, what is
  new, whether a check passed. Nothing calls them yet.
- `busy` and a start `before` skip items whose time is empty (events of whole days).
- The answers for all pins of a read are one list. The block `page` drops tags that wrap a text.
- A card: a read that fails counts as empty, and a card none of whose reads answered is shown as a plain link. A later read
  that came back without a field does not take away what an earlier one or the call gave. A card stops asking again once
  its picture or film is there or its checks have all ended. A read that wants something the call did not give is left out.
- In a project's strip the home says which agent a pull request or an issue belongs to, where it knows.
- Undo (the value from before a change) and what a connection spent against a limit are kept by the home. Not in the format yet.

## Round four: lists, conditions, and the part that reads

- A read's `lists` names a list inside each item and gives its fields our names: `"people": { "from": "attendees", "pick": { "name": "displayName|email", "state": "responseStatus" } }`. Up to 3 per read, 50 entries each.
- A card's `lists` puts the items of another read into one field: `"lists": { "files": "pr_files" }`, then `{ "diff": "{files}" }`. Good for an answer that is a bare list.
- A later read of a card may want what an earlier one picked (an issue's team, then that team's states).
- A button takes `if` like a block. `open` may be one picked field such as `{call}`; it opens only an https address and is left out when empty. Three buttons, plus one more when one opens `{link}`.
- A start with `"when": "changed"` takes `of`, the fields that count. Use it when an address in the item is new every hour.
- `bars` takes `end`: the length of a bar is then the time between its value and `end`.

`keeper/src/extension-reads.ts` is the part that asks the services. It never asks more often than a read says and never more than once a minute, two askers share one call, a connection is asked at most 2,000 times a day, a failed call gives back the last good answer marked as old and waits longer each time, three failures in a row are reported, and removing a connection erases everything it borrowed. It is not wired into the home yet.

What the home will do by itself, so extensions need not say it: `todo` also takes a Markdown text and finds its `- [ ]` lines; `priority` 4 is the most urgent; a label may be a plain text; `live` finds an agent's work by the link; `burn` says "50 or more" when an answer is full; `progress` without a number shows the time so far; calls of one card with the same `job` are one item and its price counts once; a row in a strip, tile or @ whose link belongs to a card is drawn as that card made small; a text of digits becomes a number where the tool wants one.

## Pictures and buttons, as they work now

- A picture or short film of a card never comes from the service to the page. The page asks the home
  (`GET /api/extension-picture?extension=<id>&at=<address>`), and the home fetches it only when the address is https and
  its host is among the extension's `reaches`, sends nothing of a sign-in, follows it at most three times and only to
  such hosts, and passes on PNG, JPEG, WebP, GIF, AVIF, MP4 or WebM of up to 8 MB. No SVG. A name that leads into the
  home's own network gets nothing.
- A button with `job` writes its words into the box of the chat it stands in. The person reads, changes and sends
  them; nothing starts by the press alone.
- A button with `tool` changes something at the service, so it asks first, under the card: "Merge at GitHub, in your
  name?". After the yes the page sends only the link, the number of the button and the input as its card shows it
  (`POST /api/extension-press`). The home takes the tool and its input from the extension's file, fills the input from
  what the service said last, and does nothing when that differs from what the person saw, when the button's `if` no
  longer holds, or when the service is silent. It is done where the sign-in lives, in the person's own name, whatever
  agents may do with that connection. What came of it, or why it was refused, stands under the card.
- For the app's own kinds only tools made for a person's press exist this way (GitHub: merge, try again, take back).
  They are no tools of an agent, and a press reaches none of an agent's tools.
- A button shows only where pressing it does something.

## The tile on Home, as it works now

The `widget` of an extension is a tile on Home for each connection of it (`GET /api/extension-tiles`,
`keeper/public/lib/extension-tiles.js`). A tile says its answer in one sentence, one line under it, and one small
drawing: `list` ("2 wait for you" with the first two titles), `count` (how many, and how many by the field in `by`),
`number` and `curve` (the first of `names` large, the others under it, a curve from `days`), `bars` (the sum, the
bars oldest first; nothing but zeros says `empty` in words), `timeline` ("Free until 14:00", "Now: …") and `gallery`
(up to four pictures, through the home). `spend` and `burn` get no tile yet. A widget whose read needs something
chosen first, such as an organization, gets none until that can be chosen. A service that is silent shows what it said
last, marked "As it was". Each tile opens Extensions.

## When a service is silent

What a service said before is never wiped by a failure: a tile, a panel and a card keep it, marked "As it was". The home
also says why nothing new came, and a screen says what to do:

- its sign-in has ended: "Sign in to GitHub again", marked "Needs you", and the tile opens the connection's page;
- it refuses the key or the question: "GitHub says no", and the tile opens the connection's page;
- it asks to wait, or was asked too often: it is asked again later, by itself;
- it is slow: a screen waits four seconds, then shows what stood there; the answer is there at the next look, and one
  slow service holds up no other tile;
- it cannot be reached: it is asked again, each time after a longer wait, up to an hour.

After the person signed in again or changed the connection, it is asked at once.

An answer that is not what a read asks for is not shown. An entry that is no thing with fields, or has none of the
fields the read picks, is no item. A card also waits four seconds at most, and needs a word or a number from the
service: without one the link stays a plain link, never an empty card. A field that holds a list or a thing where a
block wants words is left out, and a link that does not begin with `https://` opens nothing. An answer over 5 MB is
refused whole.

However many links a chat holds, a service is asked by four askings at once at most, and the others wait their turn.
Of the 2,000 askings a connection has in a day, links somebody wrote use 1,200 at most: tiles and panels keep the
rest. A link beyond that stays a plain link until the next day.

A sign-in that ended, or a service that says no, is also said where the person mends it: in the list of extensions, at
the top of the connection's page ("The sign-in has ended", with "Sign in again"), and in the settings beside Extensions
("Sign in to GitHub again"). It goes away with the first answer that comes again. The home
knows it from any use of the connection, also an agent's, and keeps it over a restart, so a connection without an
extension says it too. In the desktop app it also waits in the menu of the menu bar icon ("GitHub needs you", with
"Look at it", which opens the connection's page) and lights the icon's dot until somebody signed in again. The computer tells it once ("GitHub needs you"; several that
ended together are one notice), unless notices for what needs you are switched off under "This computer".

A button of a card that changes something is held to three rules, whatever the service does:

- it is done once: a second press while the first is on its way, also from another window, is refused;
- it is never shown as done when it was not: a tool that answers with `isError` is a failure, in its own words;
- when it was sent and no answer came (the line broke, or it took too long), the card says "Not known whether it was
  done", never "Not done", and is asked anew so that the person sees what stands there now.

## What only reads

A read is asked by the home itself, for the person, without a yes. So it may only use a tool that its server marks as reading,
or a path that is asked with GET, and never a tool that costs money. A read with `every` wants nothing in braces; the others are
asked when a card or a search needs them.

## Changing the app itself

An extension can also change the app's own screens. Every change is named in the file, so a person sees it before the
yes, can switch each one off, and removing the extension puts the app back as it was. Such an extension may connect to
nothing: `"connect": { "sign": "home" }`, with `"reaches": []` and no guide. It then reads only the home's own things.

- `look`: values for the app's own colours and corners, `{ "dark": { "acc": "#7AA2F7" }, "light": { … } }`. Only names
  the app has, a colour as `#RRGGBB` or a corner as `12px`. Text that reads worse than 4.5 to 1 on its ground is refused,
  and so are green, amber, red and blue that come too close to each other. `keeper/src/look-rules.ts` holds the rule.
- `arrange`: `menu` with `order`, `hide` and `names`, `home` with `order` and `hide` for its tiles, `first` for the
  page the app opens on, and `words`, up to 40 words of the app with what stands in their place.
- `screens`: up to 5 pages of its own, `{ "id", "name", "place", "parts" }`. `place` is `menu`, `project` or `agent`.
  `parts` are the same as in a panel, up to 6, drawn by the app from blocks. With `replaces` a screen of the menu stands
  in for one page of the app, one screen per page, and the person always has "Show the original" on it.
- `frame`: pages the extension wrote itself, `{ "files": { "page.html": "<sha256>" }, "rights": [ … ] }`. They are
  shown only in the closed frame, never inside the app's page, also when an agent of the home made them. A screen names
  one with `"frame": "page.html"` in place of `parts`. The frame has no network. It asks the home, and only for what
  `rights` name: `agents`, `work`, `cards` (a project's cards) and `job` (ask to start a job, which the app itself
  then asks the person about).
- A read may ask for the home's own things with `"own"`: `calls` as before, and `agents`, `work`, `waits`, `projects`.
  The install sheet names each. An extension whose program reaches hosts gets none of them, and no right but `job`,
  because it could carry them out of the home.
- Never replaced, hidden, renamed or covered, whatever a file says: the first start and starting from a backup, what
  agents ask of you, Access, Extensions, Safety, Costs, Backup and your Evoflock account.
- Who made an extension (an agent of this home and when, or a repository at a commit) is written by the home beside
  it. A file cannot say it: `made` in a file is refused like any unknown name.

## A program

An extension may bring a tool server of its own: `"program": { "run": ["node", "server.js"], "files": { "server.js": "<sha256>" } }`.

- It runs in a box of its own, never where an agent lives: it sees no sign-in of a model and no file of the home.
- Out of the box it reaches the hosts in `reaches` and nothing else.
- `run` begins with `node` or `python3`. Finished (compiled) programs are not taken.
- Every file is named with its sha256, and every package with its exact version, so that a yes covers exactly what was seen.
  The home fetches the packages; the program cannot.
- With `"sign": "key"` an extension that comes with the app is given the key of its connection, which can go nowhere but to those hosts. The program of one from a repository never gets a key.
- It is answered to, it does not talk by itself: for each question it may say 2 MB, one message 1 MB at most, and it has
  30 seconds for an answer. One that says more, answers late or stops listening is ended and its container removed; it
  starts again at its next use.
- It has one processor, half a GB of memory, 64 processes and a `/tmp` of 64 MB, and can write nowhere else.

## From a repository

A person pastes the address of a repository. The home takes the file at a tag or an exact commit, never from a moving branch,
and shows who made it, which hosts it reaches, which tools it uses by itself, which tools change things, its guide, and whether
it brings a program. A newer version asks again only when one of these changed (`reachesMore`).

## A service with a key

Some services have no sign-in, only a key that you copy from your account there. An extension from a repository can
work with such a service, for reading only:

```json
"connect": { "sign": "key", "base": "https://api.weather.example/v1", "how": "header", "header": "X-Api-Key",
             "hint": "Under Account, API keys, at weather.example." },
"reaches": ["api.weather.example"],
"reads": { "now": { "get": "/harbours/now", "items": "harbours", "pick": { "title": "name", "value": "wind" }, "every": "15m" } }
```

- After it is added, its row under "From a repository" says that it needs a key, with the button "Type the key". Until
  then it shows nothing and the service is not asked. `hint` tells the person where to find a key.
- The home keeps the key with the extension and sends it with nothing but a `GET` to a path below `base`, as a bearer
  token or in the header you name. An answer that sends on to another address is an error: the key is not carried along.
- Nothing can be changed with it. A button with a `tool` is refused by the check, a button with a `job` or `open` works
  as everywhere. No program and no agent gets the key, and the page never shows more than its last four letters.
- A newer version keeps the key only while `base`, `how` and `header` are the same. One that names another address
  asks the person for the key again.
- The key goes when the person takes it away or removes the extension.

## What it can start

An extension from a repository can name `starts`, and none of them does anything by itself. Jobs make agents work and use
their person's plan, so each start is a line with a switch on the extension's row (Extensions, Find more), and all are off.

```json
"reads": { "gales": { "get": "/warnings", "items": "warnings", "pick": { "id": "id", "title": "title", "link": "link", "level": "level" }, "every": "5m" } },
"starts": [
  { "id": "gale", "name": "Gale warnings", "read": "gales", "when": "new" },
  { "id": "worse", "name": "Warnings that grew", "read": "gales", "when": "changed", "of": ["level"] }
]
```

- The line is written by the app around your `name`: "When something new appears in “Gale warnings”". Pick a name that reads
  well there.
- Switching one on asks once: what should be done (the person's own words, which become the job), who does it, and how many
  jobs in 24 hours at most. What is over that waits and is not lost.
- Only what comes after the yes starts a job. `new`: an item whose `id` was not there. `changed`: an item that was there and
  whose fields in `of` differ; without `of` every picked field counts, so name them. `before`: so many `minutes` before the
  time in the field `at`.
- The agent is told the person's words, and of the item only its `title` (120 letters) and its `link`: https, and to a host
  among your `reaches`, else the link is left out. They are marked as coming from outside, never as the person's words, and
  nothing else of the item is handed on. Such a job gives its agent no right it did not have: what asks first still asks.
- The read is asked as often as its `every` says, never more often than once a minute.
- An update that changes a start, its read, or where the extension connects switches that start off, and its row says
  so. One that the update leaves alone stays on. Removing the extension ends its starts.

## After it is removed

What was made here stays. What was remembered of the service is erased. Cards turn grey, starts pause, and a step that needs it
asks in the chat.

As it works now: before a connection is removed, the question says what leaves the app with it (its links in chats are
plain links again, its tile leaves Home) and links to the page of `leave`, where Evoflock is taken off at the service
itself. With the removal everything the home held of the service's answers is erased at once. Not built yet: the grey
card that stays where a card stood, and paused starts.

`choose` per connection works: the connection's page asks "Which one?" with what the service itself names (the read of the
choice), and only one of those can be chosen. Where the service names only one, nobody is asked. Reads of cards and of the
widget get the choice by its name in braces; while one is open, the widget shows no tile. A later choice may want an
earlier one, and is asked again when that one changes. Not built yet: `per` `project`.

`panel` works: a project's page shows one card for its connections, a tab per connected extension that has a panel, and
under it the parts with their counts and lines. Drawn so far: `list`, `board`, and what a tile draws (`count`, `number`,
`curve`, `bars`, `timeline`, `gallery`); a part of another kind is left out. A choice `per` `project` is asked on that
card and kept per project of the home; GitHub's `repo` is the repository the project's own page names, unless another one
is chosen. When what is chosen for the whole connection changes, the choices per project are asked again.

`first` works: a connection's page shows the person's own things at the service (the read of `first`, as lines or, with
`show` `gallery`, as up to four pictures) and the sentences of `try`. A press on a sentence puts it into the chat box of an
agent that may use the connection; nothing is sent by the press. Not built: the switches per added thing that the drawing
shows.

## From a repository

An extension lives in a public repository at GitHub as `evoflock-extension.json`, at the top or in a folder. On the page
Extensions, under "From a repository", a person types `owner/name` (also `owner/name@tag` or `owner/name@branch#folder`,
or pastes the address of the repository or folder). The home then:

1. asks GitHub which commit that is, and fetches the file at exactly that commit (only `api.github.com` and
   `raw.githubusercontent.com` are asked, without any sign-in, at most 256 KB);
2. checks it as a stranger's file. A file with something wrong is shown with what is wrong, and can't be added;
3. shows one sheet: who made it, the version and the commit, the hosts it reaches, the tool server it works with, the
   tools it reads by itself, the tools it uses with a yes, and what it adds to the app;
4. after "Add it", fetches the same commit again, checks it again where it is kept (the sealed list of connections), and
   keeps the file. Nothing is fetched again by itself: a later push changes nothing in the home.

What holds for one from a repository:

- It works with a tool server that the person connected by signing in at the address the file names (`connect.sign`
  `mcp`). The app's own sign-ins are refused, and it never stands in for an extension of the app.
- Its cards, tile, strip and first things are drawn by the app. A button that changes something asks first and names the
  tool it uses.
- Its program runs in the closed box (below). Its look, its arrangement and its screens made of the app's parts are
  kept switched off, and the person tries or keeps them under "Your app"; removing the extension takes them away. Its
  own pages (`frame`) stay off, and the sheet says so.
- Removing it erases what was remembered for it. Up to 30 can be kept.

- Once a day, and only when somebody opens the extensions, the home asks GitHub whether an installed extension has a
  newer version: the same two questions as "Look at it", to the repositories of what is installed and to nobody else,
  with nothing about the home or the person in them. It fetches no program and changes nothing. The list then says
  "Version 1.3.0 is there", in amber when it reaches more than the one that is here, with "Look at it". A repository
  that can't be reached is passed over without a word. "Stop looking" under the list switches this off.
- A newer version is taken only when the person says yes on its sheet. The sheet is then an update's: it says
  which version is here, and under "New with this version" what the new one reaches or may do that the old one did not
  (another host, more that it reads or changes, a program, more of this home, another change of the app).
- An id and a name belong to one extension. One from another repository with an id that is here already is refused,
  with where the first is from; so is one that calls itself like an extension that is here or that comes with the app.
- After an update of Evoflock an extension's file may no longer be readable, and a file written for a later format
  says "written for a newer Evoflock". Such an extension stays in the list with a dashed border and why, shows
  nothing, and can be updated or removed there.
- When its repository is gone or private, what was taken in stays as it is: the file is kept in the home.

Not built yet: a list of extensions to find, and signing in to a service that only the file names.
To try yours before it is public: there is no way yet but a public repository.

The closed box is on in every home. `EXTENSION_PROGRAMS=off` in the helper's settings (`/etc/keeper.env`, or the
environment of the home's container) switches it off; the sheet then says that the program stays off. A home that the app starts on Windows has it off, because
the box was never tried there, and its sheet says so.
`keeper/src/extension-box.ts` runs a program in a container made for it with no network at all, no capability, nobody's
account, a root it cannot write, a small `/tmp` as the one place to write, in which no file can be started (the program's own `node` or `python3` can still
read a script it wrote there), one processor, half a GB and 64 processes. Only its own files are mounted, to read, and they are compared
with their sha256 each time it starts. It is spoken to as a tool server, one message a line; what it asks of the home by
itself gets no answer; one that floods or falls silent is ended.

- When an extension with a program is added, its files are fetched at the commit, checked against the sha256 the file
  names, and kept below the connections (`programs/<id>/<commit>`), written by the helper alone.
- An extension that is only a program (`connect.sign` `none`) shows its cards, tile and strip like any other. A read uses
  only a tool that the program itself marks as reading; a button uses a tool after the person's yes.
- Tried with a probing program in real homes: installed on Linux (podman), installed with Docker, and the Mac app's
  built-in Linux (Apple silicon). Each time the program was nobody, could write only `/tmp` and start no file there, found
  no name and no host, not the home's own ports, none of the home's folders or the runtime's socket, and had no
  capability. `test/extension-box-real.test.ts` repeats it with `BOX_RUNTIME` and `BOX_IMAGE`. Not tried: the Windows
  app, which runs the same home in Docker.

Not built: the hosts in `reaches` (a program reaches nothing at all for now) and packages (a program that names some is
not run, and the sheet says so).
