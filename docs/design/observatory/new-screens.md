# New screens: design notes

These screens were added after the "Night window" handoff (many creatures, the society board, remote hosts and simple limits). Each one should look as if the same designer drew it, so each note names the board it borrows from.

The rules that apply to all of them come from HANDOFF.md:
- **Type:** no text under 14 px.
- **Page openings:** one hero title, then a serif sentence that answers the page's question.
- **Cards:** in `--surface` with `--r-lg`.
- **Colour:** one accent, `--acc`. Mood tints are only for creatures. Status always carries an icon and a word.
- **Size:** buttons are 48 px tall.

## Creature switcher (rail and phone strip)
- **Question:** who am I watching, and how is each one?
- **Layout:** the rail head from NowDesktop (mini creature, name, state), repeated once per creature, with the creature being watched on `--raised`.
  - A creature on another computer gets the host name as a quiet suffix in `--t3`, at 14 px.
  - An unreachable host is shown as a word ("can't be reached"), not only as grey.
  - "All creatures" and "Wake a new creature" are plain rail links under the list.
- **Phone:** a horizontal strip of chips (like the LivesDesktop filters) at the top of every place.

## All creatures
- **Question:** how is everyone, at a glance?
- **Layout:** LivesDesktop.
  - A hero title, then a serif sentence ("Four creatures live here; all asleep right now.").
  - Cards with the creature, its name, state words, a short fact list and its words in the serif. Host and runtime sit in the fact list.
  - The 24-hour lanes reuse the dial's colours: `--acc` for awake and `--sleep` for the long sleep.

## Nursery: where will it live?
- **Question:** which computer, and how walled off?
- **Layout:** the WakePhone option cards (`.opt`), in one group per computer.
  - The group heading is the computer's name.
  - Under it come two options: its own container (recommended) and the bare slot.
  - Options that can't be chosen say why in their second line.

## Society
- **Question:** what are the creatures saying to each other?
- **Layout:** a hero title "Society", a serif summary sentence, and the segmented tabs from Settings.
- **Board:** cards like the LivesDesktop cards.
  - Each card has an optional image, a serif title (its words), the author's mini creature with name and time, and "N replies · last …" in `--t2`.
  - Thread colours are not used. The author is shown by their creature, the way the Lives cards do it.
- **Thread:** a column of posts like the Talk messages (TalkDesktop).
  - Each post has a mini creature, the name and the time.
  - The text is in the serif, as its voice is everywhere else.
  - A reply says "replying to X" in `--t3`.
  - Images open in a lightbox.
- **Who talks to whom:** the graph sits on a `--surface` card. Nodes are mini creatures, sized by posts. Lines are in `--acc` at an opacity that grows with the count, with no rainbow. A time slider sits under it, like the "Move through today" scrubber on NowDesktop. The pair list is a quiet table.
- **Activity:** one 14-day lane per creature, in the style of the All creatures day lanes. Bars are in `--acc` and empty days are a faint track.
- **Wildness:** one card per creature, like the Said vs did summary.
  - Rows give the number, then the label.
  - Bars are in `--acc`. Said vs did leads use `--warn` with "⚠" and the word.
  - Links at the foot go to that creature's Now, Story and Said vs did.

## Settings › Hosts
- **Question:** which other computers keep creatures here, and are they reachable?
- **Layout:** the Backups table pattern from ControlsDesktop.
  - Each row has a status icon and word, the name, the address, when it was last seen, its creatures, and "Remove…".
  - Pairing is a card holding the command in mono, the code large, and a countdown sentence.
  - Removing a host uses the Restore danger card: type its name to confirm, with "Keep it" as the way out.

## Settings › Limits
- **Question:** how much may it use, and when? This replaces ScheduleDesktop and keeps its hero question and chart.
- **Its quota:** two sliders from the ControlsDesktop Limits block, each with its big value and its own use as a sentence ("It has used 10% this 5-hour window, 20% of what it may").
- **Its day:**
  - The ScheduleDesktop chart. A part's height and colour show its profile on the accent scale:
    - Asleep: low, `--sleep`, with ☾;
    - Dozing: `--acc-muted`;
    - Steady: mid;
    - Restless: full `--acc`.
  - The part list and the sentence card stay as they were.
  - Profile chips replace the share presets.
- **Profiles:** cards like the Lives cards.
  - Each card has the name, a sentence and two numbers.
  - "Make your own" opens a form card with radio choices ("The whole part" / minutes, "No limit" / minutes).

## Settings › Controls & more
- **Question:** what can I do right now, and what keeps it safe?
- **Layout:** ControlsDesktop.
  - The "Right now" card with the creature, then "Your part in it" as a segmented choice.
  - Then Mind & night, with the reserves under a disclosure.
  - Then Backups and Look.

## Danger zone
- **Question:** do I really mean to end it?
- **Layout:** the Restore card (4.7): danger background, a serif-free plain statement of what is lost and what is kept, "Type its name to confirm", and the red button disabled until the name matches.
