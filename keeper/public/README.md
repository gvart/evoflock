# The pages of the observatory

Plain
HTML, CSS and JavaScript modules: no build step, no library, nothing from the internet.

Evoflock is for orchestrating agents and for breeding better ones. Pages put these two first; that the creatures live lives of their own is how it works.

## See it

`PORT=8099 SIZE=3 npm run demo` in `keeper/` starts a house of three (up to twelve) with the real addresses behind it; the password is
`pw`. Files are read at every load, so a change needs only a reload.

## Build a page

1. Its address and title are in `routes.js` already, and `pages/<name>.js` is a stub. Replace the stub. Touch only `pages/<name>.js`,
   `pages/<name>.css` and files of your own such as `pages/<name>-parts.js`: others build their pages at the same time.
2. Take the look from the design (HANDOFF.md of the design, and its page). Its colours have names in `tokens.css`; never write a colour that
   has a name there. `pages/home.js` is a whole example.

```js
import { get, of } from '../lib/api.js'
import { band } from '../lib/parts.js'
import { html } from '../lib/view.js'
export default {
  css: true,          // pages/<name>.css is loaded before it is drawn
  every: 15_000,      // asks again so often while it is open; leave out for never
  // One that is opened again begins with the answers of before and is brought up to date at once ("Fast" below).
  // remember: true,    // the same for a page without `every`; its load must bear to run twice
  // fresh: true,       // never begins with what was: a form that is being filled in, something that is drawn on. Or (cx) => ...
  // wait(cx),          // its own grey shapes while nothing is known yet; without it, the ones lib/skeleton.js has for its name
  finds: true,         // finds its own place in its scroll when it is drawn (Talk); leave out, and it opens at its top, or where you left it
  async load(cx) { return get('/jobs', cx.signal) }, // throws: the page says so itself, with "Try again"
  view(cx) { return html`${band({ title: 'Jobs', line: 'What you asked for.' })}<div class="mainx">...</div>` },
  // title(cx), tools(cx): its title where one page has several, and its buttons in the head of its place
  // also: enter(cx) once it is in the window, drawn(cx) after each drawing, leave(cx), turn(cx) when only cx.sub changed
}
```

`cx`: `creature` (of `house.creatures`), `id`, `sub` (what follows in the address, a list), `data`, `error`, `state`, `set({...})`
(keeps it in `state` and draws again), `reload()`, `go('wake', { sub: 118 })`, `href(...)`, `talkTo({ creature, about })`, `signal`, `el`, `house`.

## What is there

| File | For |
|---|---|
| `lib/view.js` | `html`, `draw`. Values are escaped. Only what changed is touched, so what is typed stays |
| `lib/api.js` | `get post put patch del`, `of(id)` for one creature, `Failed` with `status` and `body` |
| `lib/skeleton.js` | grey shapes in the place of what is on its way: `rowsWait(4)`, `cardsWait(3)` for a part of a page, `skeleton(name)` for a whole one; `LIKE` says which shape a page gets |
| `lib/ahead.js` | what is loaded before a page is opened. `ASKS` in `lib/ahead-list.js` has the addresses that each page asks for |
| `lib/house.js` | who lives here, `refresh()` after you changed something, `stateOf(c)`, `nameOf(c)` |
| `lib/parts.js` | `band`, `sky`, `dayLine`, `bar`, `views`, `empty`, `notice` |
| `lib/ui.js` | `pick` (list to choose from), `slider`, `toggle`, `icon`, `ask` (before a big step), `dialog`, `say` (with Undo), `did`; `data-tip` |
| `lib/creature.js` | `creature(c, width)` |
| `lib/chat.js`, `edge.js` | the one chat; `talkTo` |
| `lib/compose.js` | the box to write in: the form row, `tools` (what can be added), `tray` (what waits to be sent) |
| `lib/suggest.js` | what is offered while you write: commands after "/", and after "@" who is in the room |
| `lib/words.js` | which texts have the words somebody looks for, and what comes close: the rule of the search, which the home uses too |
| `lib/who-answers.js`, `lib/whom.js` | who answers in a room with several agents: the rule, which the home uses too, and the line over the box that says it beforehand |
| `lib/strand.js` | the two strands under the words, only while you speak; `twist` draws two wound strands |
| `lib/strands.js` | the same two strands as pictures of time: `fading` winds down towards an end |
| `lib/temporary.js` | those that are here only for some work: `isTemp`, `stays` (when one leaves, keep it or let it go), `rule` |
| `lib/purpose.js` | what an agent or a draft is for: its sign and title, and the list to change it |
| `lib/rich.js` | `rich(text)` for words with form, `inline` for one line of them, `question(text)` for what an agent asks: only the question itself stands out. Everything is escaped. Whatever somebody wrote is drawn with `rich`: `.rch` gives it its letters (`--say`), so a page sets no font or size of its own |
| `lib/media.js` | `media(files)`: pictures, films, sounds and files of a message; `look` opens one large. A film has the app's own player (`.vpl`), never the browser's `controls` |
| `lib/artifact.js` | `openText`: a long text or code beside the conversation, or over the page. A web page that was sent (`live`) is shown as it looks, closed in |
| `lib/voice.js` | records a voice, through the app where there is one |
| `lib/voice-pick.js` | `voicePick`: voices to listen to and choose one of, on the card that asks for a free voice |
| `lib/sounds.js` | `whole(src)` fetches a sound whole before it plays, and keeps it |
| `lib/playing.js` | only one sound or film plays at a time, by itself; a `new Audio()` needs `aloud(el)`, and `hush()` pauses what plays |
| `lib/copy.js` | `copyText`, also on a page without https |
| `lib/waiting.js` | what waits, in the chats: `placeFor(it)` gives its room, `entriesIn(room)` and `allWaiting()` what is there, `mark` the number on a chat, `boxOf` the slim line or the open one over the field, `lineOf` the line where it was asked |
| `lib/places.js`, `lib/place-head.js` | `shared()` are the projects, `talks()` the rooms for none (`openRooms` of `lib/chat.js` leaves out talks between agents, `roomOf` finds them); a place is a project, a room or an agent, by the id of its room, and `'all'` is Everything: `placeOf`, `viewsOf` (its Talk, Work and Whiteboards), `placeAt` (which place an address is of). `app.js` draws the head over the page, so a page in a place has only a hidden `h1`; its buttons come from `tools(cx)` |
| `lib/pour.js` | the way into the Lab and out of it, from the flask |
| `lib/need-card.js` | `needCard(cx, it)`: what an agent waits for, with its buttons. It stands in the box of a conversation, large and small, and on the page of a house without Talk. What an agent asks with choices is a message too: `isCard` (`lib/house.js`) keeps it out of the list while its card stands, `choices` (`lib/chat-parts.js`) draws it afterwards |
| `lib/work-card.js` | `workCard(id, name)`: a project in the conversation it began in, as a card; `stepNow` |
| `pages/talk-cards.js` | cards of Talk: `jobCard` (a job of the one you talk with), `askCard` (a question, answered on the card), `workCards` (films, pictures and files under the words they came with; in a talk with one agent only) |
| `lib/agent-card.js` | `agentCard(file, plain)`: a .genome file that was sent: it leads to the draft in the app, and only where that is not known can it be woken from there; `media` draws it |
| `goesOn` in `lib/chat-parts.js` | every talk is a list like Slack's: a face, the name in the agent's colour (`.gnm`) and the time over what one says in a row, large and small |
| `lib/chat-state.js` | the line above the message box: what becomes of your last words |
| `lib/jar.js` | `await spend(button, { about, go })` before anything that costs money. Never a price on a button |
| `lib/menu.js` | `menuFor('belief', (el) => ({ title, items }))` with `data-cx="belief"`: the right-click menu |
| `lib/look.js` | dark (at first) or light, `size()`: how many live here |
| `lib/features.js` | the seven features a person can switch off: `has('lab')`, `hiddenBy(page)` |
| `native.css`, `lib/native.js` | only in the desktop app (`.desk` on `<html>`): words can't be selected, except what one may want to copy: `.sf`, `.mn`, `.rch`, `code`, `dd`, errors. Mark anything else that a person would copy with `.cpy` |
| `base.css`, `shell.css` | buttons `.btn .pri .red .tx .ch`, fields `.fd`, rows `.rw`, columns `.co`, lists that scroll inside `.scr`, boxes `.bx` |

Buttons are ivory pills (ink ones on white cards and in the light look); blue only says that something is on. One `.btn.pri` leads on: a link `a.btn.pri` gets the arrow in its disc by itself (`.end` leaves it out), a button that goes to a next step gets it with `.go`. `.btn` alone is the quiet pill, `.btn.qt` (Cancel) has no pill until the pointer is on it, `.btn.bk` (Back) has a small arrow to the left, `.btn.red` cannot be taken back. Words alone are `.tx`: a link has a small arrow after it, a button is underlined. Pages do not give buttons a radius or a colour of their own.

## Fast

The house may be far away and busy. So a page never waits for what is known already:

- The code of all pages is loaded once the first one stands. What the places in the menu show is asked for ahead, one address at a time with pauses, and what a link leads to when the pointer rests on it. A page takes part by its addresses in `ASKS` (`lib/ahead-list.js`). Leave out what costs the house much.
- A page that is opened begins with the answers of before (at most an hour old, only in this window) and its `load` runs again at once. This works only for questions that carry `cx.signal`: `get(path, cx.signal)`. Any `post`, `put`, `patch` or `del` forgets all of them, so nobody sees what they changed as it was.
- What `load` asks for only once and keeps in `cx.state` is asked again when `cx.again` is set. `cx.data` is empty then, as at the first time.
- Ask for things side by side (`Promise.all`), not one after the other: each round costs the whole way to the house.
- Grey shapes stand only where something is really missing, in the shape of what comes. The outermost has the class `wt`.

## The scale and the shared parts

`tokens.css` names more than colours: text sizes `--fs-1` to `--fs-7` (14, 15, 17, 20, 24, 32, 44), distances `--sp-1` to `--sp-8` (4 to 64), corners `--r-1` (8), `--r-2` (14), `--r-3` (22), `--r-pill` and `--r-pebble` (where a creature sits), `--lift` for what lies over the page, and `--t-settle`, `--t-hop`, `--t-breathe` for motion. A page takes its sizes from these and adds none of its own.

The letters travel with the app (`fonts.css`, `fonts/`, all under the Open Font License): `--f-title` for titles (every `h1` has it), `--f-text` for reading, `--f-voice` for what an agent wrote or said, and nothing else (`.sf`, `.k-vo`). A sentence of the app under a title is `.lead`, in the reading font. Never name a font yourself.

Shared parts begin with `k-` and are in `base.css`, with their functions in `lib/parts.js`: `head({ title, line, right, tabs })` is the head of a page, with its title in the menu's own word; `utabs` are the pages of one place, the open one underlined; `seg` are the views of one page; `chip(word, kind, pic)` is a state (`ok`, `need`, `on`); `note(kind, text)` is a message from the app (`ask`, `setup`, `failed`); `.k-card`, `.k-lb`, `.k-num`, `.k-seat`. One colour means one thing: ivory is pressed, blue is on, amber is an agent that needs you, green is fine, red can't be undone.

The title of a page is the word the menu has for it (Projects, Agents, App settings), and what changes, such as a count, is the line under it. The open view of a page is a pill in a small group (`.sg` with `.ch`, or `seg`), never blue: blue says that something is on, live or new, amber that an agent needs you, green that all is fine, red that it can't be undone. Trouble with a computer is a quiet card (`.ntc.warn`, `note('setup')`), not amber.

The sky follows the clock of whoever looks (`data-sky` on `<html>`: dawn, day, dusk, night, set in `app.js`), in the dark look; use the `--sky-` and `--hill-` colours and it comes by itself. A page about one agent has `--me`, the agent's colour, on `#page`, and a little of it at its top. A transition takes `var(--t-settle)` or `var(--t-hop)`. A gap, padding or margin is one of the eight steps (`--sp-1` to `--sp-8`; 1 to 3 px stay for fine adjustments), and whatever floats over the page has the one shadow, `--lift-shadow` (`--lift` adds the hairline).

What makes an app look as if nobody had thought about it, and is not used here:

- no small label over a title that repeats the open tab, no words in spaced capitals;
- no sparkle for “made with AI”: an icon shows the thing (`chip` a model, `lines` a summary, `people` whoever fits);
- no glow round a button, a card or a chosen thing: a choice is a line and a tint. Only an agent that is awake has a halo;
- no coloured stripe down the side of a card, no corner marks, dot grids or scan lines as decoration;
- no badge that says nothing (“Other”), no row of zeros on an empty page;
- a list of questions or places is lines, not a grid of cards with an icon on top;
- facts beside each other are joined by a comma or stand apart, not by “ · ”.

How a thing stands is drawn with the parts of `lib/drawn.js`, which `lib/parts.js` gives on: `whose` (the first line of a card), `live`, `segs` with `segWords`, `steps`, `chain`, `bars`, `curve2`, `ring`, `leaf`, `daybar`, `num`, `says`, `tick`, `av`. A card that shows the thing itself is `.k-up` with `.k-in` inside, media first; a small button is `.btn.xs`. They take plain values, so they can be tried without a browser (`test/drawn.test.ts`). Only what runs moves (`.k-run`, `--t-pulse`).

What the cards of Agents and an agent's Now share is in `pages/agent-parts.js`: `hours({ parts, now })` draws a day as 24 parts with a line at now, `planNow` says it in words, and `gradeOf` gives the one result of the Lab that is fair to show. Up to eight agents are cards (`pages/agents-cards.js`), more are the crowd and a list.

A card that an extension describes is drawn by `card(card, item, o)` of `lib/blocks.js` from the blocks of `docs/extensions.md`: media at the top, whose it is, then the blocks in the extension's order, numbers and small facts beside each other, up to three buttons and the link to the service. Pictures come only through the home (`o.src`), only https addresses are opened, and a block without a value is left out. `test/blocks.test.ts` draws every card of every extension in `keeper/extensions`; the blocks `places`, `rows`, `scenes`, `sound`, `spend` and `table` are not drawn yet.

Something you need in `lib/` or a colour in `tokens.css`: add it at the end of the file in a small change, and don't alter what others use.

## Rules

- One look on every width. `<html class="m">` is the phone's look, below 960 px, which is also a wide window at 150% zoom. `isPhone()` in code;
  `.mo` shows only there, `.dk` only on a wide window. The window may be 320 px wide; nothing scrolls sideways.
- `data-z="23"` shows something only with so many agents: 1 just one, 2 up to eight, 3 more.
- Pages with the same `frame` in `routes.js` share what stands around them. Mark it `data-still` (a list, a title, tabs; `views(..., true)`): from one to the other it keeps its elements and its place, and only what is inside changes. `around(cx, body)` of a page draws that frame while the page is on its way.
- A page of a feature that is switched off (Settings, Features) is not opened: `PAGES` in `lib/features.js` says which page is whose. Links to it may stay; hide what only offers it with `has()`.
- Text 14 px or more, contrast 4.5 to 1 in dark and in light, 44 px to press on a phone, everything by keyboard. A state is never told by colour alone.
- Short plain words. Not: token, relay, daemon, harness. No price beside a button.
- Every page has its first `h1`, and shows four states: loading (done for you), nothing yet (`empty`), went wrong, and there.
- Never draw something made up: if the server has no such thing, leave it out and say so in the pull request.
- No inline handlers or styles in markup made by hand (`innerHTML`): the server forbids them. `style="..."` in `html` is fine.
- What is pressed reacts at once. `settle` and `answer` in `pages/home-needs.js` take a thing off the list that needs you (`leave` in `lib/house.js`) and bring it back with a message when the server refuses. What can't be undone stays, with “Working on it”, until the server has done it; a message that says it is done comes only then.
- Tests: `test/new-<name>.spec.ts` against `demo()` (`test/fixtures/demo.ts`), as `test/new-look.spec.ts` does. Seed what your page needs in your own test.

## Easy to read with a full home

A home that is used holds dozens of agents, drafts, files and requests. Two rules keep its pages readable:

- **Sizes come from `tokens.css`, never from a page.** Text is `--fs-0` to `--fs-7`, weight is `--fw-1` to `--fw-4`, and the height of a button or field is `--ctl`, `--ctl-m` or `--ctl-l`. In a window on a desk these are smaller (text 14 to 15 px and regular, controls 34 px); a phone (`:root.m`) has the larger ones. Don't write `font-size: 15px`, `font-weight: 600` or `height: 44px` in a page's styles.
- **A list is a list of single lines.** `easy.css` says, for a window on a desk, how the lists of each page stand: one face, the name in full, one fact, one thing to press, 36 to 44 px a row. A new list gets its lines there, under `:root:not(.m)`.
