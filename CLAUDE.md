# Evoflock

The app's pages are in `keeper/public` and their rules in `keeper/public/README.md`. Read that file before you touch a page. This file holds the look every new or changed screen must have.

## Something new that agents can use

Agents are told once what an update brought them. When you build something they can use (a tool, a way to start work, a service), add a sentence or two to `NEWS` in `engine/src/whats-new.ts`, in the same pull request. `engine/test/whats-new.test.ts` fails on a new tool nobody is told of, and before a release on any new feature; `docs/releasing.md` says more.

## The look: show the thing itself

Vladlen chose this look on 2026-12-31, from the cards and tiles drawn for connections (GitHub, YouTube, Calendar, fal, Sentry, Notion, Linear), and asked for the whole app to follow it. Where an older rule and this one differ, this one wins.

The idea in one line: a screen shows the thing itself, alive, with what you can do about it right there. Not a label and a link to the thing.

### How a card is built

Every card has the same five layers, top to bottom. Leave a layer out when the thing has nothing for it; never change their order.

1. **Whose it is.** One quiet line: a small mark (22 px, corner a third of its size: the agent's creature, a connection's logo), the name in bold, then context in grey that may be cut short ("gvart/tide-clock", "last 28 days"). At the right end only what is true now: a pulsing dot with two words ("Checks run", "Making"), or a chip ("New"), or the time.
2. **What it is.** One title, `--fs-4`, weight `--fw-3`. If the thing has a picture (a film, a page's cover, a made image), the picture goes above everything, edge to edge, with small dark tags on it ("Public", "6:10").
3. **How it stands, drawn.** This is the heart of the look. Pick the smallest drawing that answers "how is it going" without reading:
   - steps in a row with a line between them (done is a green check, now is a ring that pulses, later is an empty ring);
   - segments, one per piece (checks, builds, parts of a plan), green, red, running, not yet;
   - a ring for time or share left, with the number inside;
   - one big number (`.k-num`) with a label over it and, under it, how it compares ("18% more than your last") in green or amber;
   - a curve against a dashed line of "the usual", small bars per day or hour, a bar of a day with what is in it and a line at now;
   - small pictures in a row for tries or frames, the chosen one outlined;
   - a few lines of code or a table when the thing is code or numbers, in the monospace font, the line that matters tinted.
4. **What an agent says about it.** At most one, in a `--raised` box with corner `--r-2`: the creature, the name, and one sentence in the voice font (`--f-voice`). It says what the agent concluded or will do, never what the drawing already shows.
5. **What you can do.** One row at the bottom: one ivory pill for the likely act, one or two quiet pills, and at the far right a blue link with an arrow to where the thing lives. A price stands in the button's words only when pressing spends money ("Vary it, $0.48").

A tile on Home is the same card, smaller: whose it is, one big sentence that is the answer ("Free until 14:00", "2 wait for you", "Quiet for 24 hours"), one line under it, one small drawing. No buttons; the whole tile opens the thing.

### Rules that keep it together

- **Numbers come with a comparison.** Never a number alone: say against what ("of $20", "more than the 28 days before", "such runs took about 1:10 here").
- **Live means it moves.** What changes while you look has the pulsing blue dot or a pulsing segment, and nothing else pulses. Motion stops under `prefers-reduced-motion`.
- **One colour, one meaning**, as before: ivory is pressed, blue is on or live, amber needs you, green is fine, red is broken or can't be undone. A connection's or an agent's own colour appears only in its small mark and in its own blocks of a drawing.
- **Depth is three steps:** the ground `--bg`; a card `--surface` with a 1 px `--line` and corner `--r-3`; inside a card, a box `--raised` with corner `--r-2` and no border. Only what floats over the page (a picker, a menu) has `--lift`. No gradients, no glow, no coloured stripe.
- **Dense, with air between cards.** Inside a card: padding 16 to 18 px, 14 px between layers, small print `--fs-0` to `--fs-1` in `--t3`. Between cards: 16 to 20 px. Cards in a column have their own height; they are not stretched to match a neighbour.
- **Cards are for things, lines are for lists.** A pull request, a film, a day, a job, an agent, a project is a card. Twenty of them are a list of single lines (see "Easy to read with a full home"), and the open or newest one may be a card above it.
- **Gone things stay, quietly.** What was removed or lost its source keeps its place with a dashed border, no fill, grey mark, the last known state in words, and one button to bring it back.
- **Empty is honest.** No row of zeros and no made-up curve: one sentence that says what will stand here, and one button.
- **Words** are short and say the fact: "4 of 6 passed", "Mira said yes, Jon has not answered". Facts side by side are joined by a comma.

### Where it lives in code

- Sizes, colours, corners and motion come from `keeper/public/tokens.css`. A page adds none of its own.
- Shared parts are `k-` classes in `keeper/public/base.css` with their functions in `keeper/public/lib/parts.js`. A drawing from layer 3 that a second page needs becomes a shared part there, added at the end in a small change; a page does not keep its own copy.
- The blocks an extension can name are listed in `docs/extensions.md`. A screen of the app that shows the same kind of thing uses the same block, so a pull request looks the same in a chat, on Home and in a project.
- New screens are drawn in Claude Design first and built after Vladlen has seen them.

### Still holds from before

Dark by default, with a light look that passes 4.5 to 1. Buttons are ivory pills. Creatures, skies that follow the clock, and the halo of an awake agent stay. Serif only for an agent's own words. Text 14 px or more on a desk; a phone keeps larger text and 44 px to press. Everything works by keyboard, and a state is never told by colour alone.
