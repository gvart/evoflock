# Section 0: life cycle (the newest change; it overrides anything below that conflicts with it)

Nothing runs when the app first starts. The flow is:

1. **Set up** (OnboardingDesktop; 7 steps; works at phone width too):
   1. welcome
   2. password
   3. its mind: Claude connected, plus the everyday and deep models
   4. energy and limits
   5. its day: rhythm presets plus night hours
   6. keeping it safe: backups, alerts, Said vs did
   7. "Its world is ready"

   It ends on **Go to the nursery**. No agent runs until setup is done.
2. **Wake** (WakePhone, the nursery). With no creature, the screen says "No one lives here yet", shows one button, **Wake a new creature**, and lists earlier lives. Then three steps:
   1. **How long will it live?** A day, a week, 30 days, a year, a chosen number of days, or no end. The creature is told. The lifespan is fixed once it wakes, because it already knows.
   2. **Will you be with it?**
      - "Let it be on its own": you only watch and use Settings.
      - "Stay with it": Talk is open, and messages wake it early within its limits.
      - This can be switched later in Settings → Limits & controls → "Your part in it".
   3. **Anything to tell it first?** An optional first message, plus a summary of what it will wake knowing.

   Then **Wake it**, followed by a "Waking for the first time…" screen. It chooses its own name.
3. **It lives.** Now / Story / Mind / Talk / Settings work as before. Now shows a life line, "Day 12 of 30 · 18 days left" (or "Day 12 · no set end"), with a small bar, on phone, desktop and Controls.
4. **It dies when its days run out.** The Now state `dead` shows:
   - "Its life is over."
   - a grey, still creature and a faded dial
   - its last words
   - two buttons: Look back at its life, and Wake a new creature

   Energy is hidden.
5. **Look back** (LifeReviewDesktop) shows:
   - dates and its last words
   - 5 numbers: wakes, hours awake, files, projects finished, memories
   - 30 mini dials, one per day, each with a mood dot in the centre
   - **What knowing its end did:** every quote where it mentioned its lifespan, plus one sentence observed from its activity
   - how its beliefs changed (day 1 vs the last day), what it leaves behind, mood across its life, and the integrity summary
   - **What happens now:**
     - keep a read-only archive
     - give its last note to the next creature (off by default)
     - download its life
     - wake a new one
6. **Wake again:** back to the nursery. Earlier lives stay listed there.
7. **All lives** (LivesDesktop; "Lives" in every desktop rail, "See all ›" in the nursery, "All lives" in Look back):
   - one line summing up all lives
   - a shared timeline with one bar per life, coloured by its last mood (gaps are times nobody lived there)
   - filters: All · Short lives (≤ 7 days) · Longer · With you · On its own
   - cards: still creature, dates, "told N days, lived N", your part, last words, projects finished, wakes a day, last mood, plus Look back › and Compare
   - side by side: compare any two lives on how long it was told, your part, wakes a day, projects finished, how often it talked about its end, beliefs revised, Said vs did leads, and last mood
   - one pattern sentence across all lives, marked "a pattern, not a conclusion"

## Decisions (accepted as the defaults)

- **Lifespan is fixed.** It can't be changed after waking, and there is no early end; Pause is the safe brake. If an early end is ever added, treat it like Restore: type the name to confirm, with no undo.
- **What death means:**
  - stop its services
  - make the memory store read-only
  - move its files to `~/lives/<name>/`

  Nothing is deleted.
- **Unlimited means "no set end".** The creature is told "no set end". It can still be paused, and restored from backup.
- **One creature at a time.** Only one creature lives at a time; earlier lives are read-only archives.

## Additions to the state machine (checked first)

- `0a setup`: onboarding not finished → OnboardingDesktop
- `0b empty`: no living creature → nursery (WakePhone), dashed-outline creature
- `dead`: now ≥ diesAt, checked before states 3–10 → grey "Its life is over." + Look back / Wake new. The creature is grey (#8E8A9E), still, eyes shut; arcs at 0.3 opacity; no next dot.

## Additions to the API

- `setupDone`, and `creature` (null when there is none)
- `creature.name` (null until chosen), `bornAt`, `lifespanDays` (null = no end), `diesAt`, `mode` (`alone` | `with`)
- `lives[]`: name, bornAt, diedAt, toldDays, mode, lastMood, lastWords, wakesPerDay, projectsStarted/Finished, lifespanMentions, beliefsRevised, leads, archivePath
- `life.lifespanMentions[]` (day, text), `life.days[]` (wakes, longSleep, mood), `life.beliefsFirst/Last`, `life.lastWords`

The screen map adds: First run → OnboardingDesktop; Nursery → WakePhone; Look back → LifeReviewDesktop; Lives → LivesDesktop.

# Observatory: design handoff

The design canvas is in the boards (`*.dc.html`) in this folder. `observatory-tokens.css` was not part of the export, so take the tokens and the shared CSS from `DesignSystem.dc.html`.

The UI is served by the existing small Node server on the Pi. Plain HTML, CSS and JS, with no build step, no frameworks, and no web fonts or CDNs. All data comes from the JSON API, polled every few seconds.

## 1. What the last pass added
These sit on top of the "Night window" redesign (the dial, the creature, sentence-first copy).

1. **"Since you last looked" card.** A digest of up to three lines when you open the app after being away; "Got it" dismisses it. It appears at the top of Now on phone, and under the verdict on Now on desktop.
2. **Allowed ring.** An inner ring on the day dial shows what the day schedule permits; a thicker arc means a bigger share. Actual wakes stay on the outer ring. It appears on both Now screens and in the design system.
3. **Week of dials.** Seven mini dials, one per day, plus a one-line summary ("Busiest on Thursday…"). Story, phone and desktop.
4. **Its own face.** The creature now has the mouth and cheeks from the face Wren draws on its screen. Mood still tints the body.
5. **The app follows its sleep.** While it sleeps the whole app dims a little and the stars get brighter (`body.dim`).
6. **Tappable dial and scrubbing** (desktop Now). Click an arc to open that wake. A "Move through today" slider moves a marker round the ring and says what Wren was doing at that time.
7. **First-day state** for a new creature with no name yet.
8. **Missing screens.** Phone Mind (tabs: Memories, Beliefs, Origins), phone Day schedule, desktop Talk, and the Now states Paused, Stopped and Long sleep.
   - Light theme: the same layout in paper colours.

## 2. Screen map
| Place | Phone (390) | Desktop (≥1024, rail + content) | The one question it answers |
|---|---|---|---|
| Now | NowPhone (10 states) | NowDesktop | Is it OK, and what is it up to? |
| Story | StoryPhone | StoryDesktop | What did it do? |
| Mind | MindPhone | MindDesktop | What does it think? |
| Talk | TalkPhone | TalkDesktop | What do I want to tell it? |
| Said vs did | SaidDidPhone (a quiet day) | SaidDidDesktop (with leads) | Did it tell me everything? |
| Settings | SchedulePhone | ScheduleDesktop, ControlsDesktop | How should it live? |

- **Phone:** bottom tabs Now · Story · Mind · Talk · Settings. Said vs did opens from the alert on Now and from Settings.
- **Desktop:** a left rail with all six places. Wren's mini creature and its state sit at the top of the rail.
- **Breakpoint:** below about 800 px, use the phone layout.
- **Alerts:** there is no alerts page. An alert replaces the "All well." line on Now. Security alerts cannot be dismissed.

## 3. Now: state machine
Work out one state from the API. Go down the list in order and take the first match.

| # | State | Condition | Verdict area | Creature | Dial |
|---|---|---|---|---|---|
| 1 | login | not authenticated | the login screen | asleep, lilac | none |
| 2 | loading | first fetch still pending | skeleton | skeleton | grey ring |
| 3 | stopped | the service isn't running and you didn't pause it | red card "Wren has stopped" + "Open controls" | grey, eyes shut, 60% opacity | arcs, no next-wake dot |
| 4 | attention | any unacknowledged alert of level danger | red card "Needs you" + an action | tinted by mood | normal |
| 5 | error | brain unreadable or sensors down | amber card + "Check the Pi" | grey, still | live from sensors |
| 6 | paused | the paused flag is set | grey "Paused. By you, at HH:MM" + Resume button | blue-grey, eyes shut | no next-wake dot |
| 7 | firstday | no name yet, or no completed wake | "All well. It's brand new." | lilac, awake | only the current short arc |
| 8 | longsleep | in its long sleep | "All well." | lilac, eyes shut, a floating ✧ | the long-sleep arc glows up to now; body.dim |
| 9 | asleep | between wakes | "All well." | tinted by mood, eyes shut, a floating z | normal; body.dim |
| 10 | awake | in a wake | "All well. Nothing needs you." | tinted by mood; bobs, wobbles, blinks | the live arc glows |

**Several alerts at once:**
- Show only the highest-priority one.
- Put "+N more" on the bell.
- Order them by severity, then by time.

**Copy:** use sentences, not labels.
- Awake: "Wren is awake" / "43 min in · back to sleep by 16:55".
- Asleep: "Wren is asleep" / "Wakes at 18:10 · in 1 h 29 min".
- Long sleep: "In its long sleep" / "Going over its memories · back around 04:10".
- Mood: "feeling *curious*", with the mood word in the serif, italic.

## 4. Components

### 4.1 The day dial (SVG)
- **Geometry:** `viewBox="0 0 320 320"`, centred on (160,160). Draw it at 300 px on phone and 420 px on desktop. Midnight is at the top and time runs clockwise.
- **Layers, from back to front:**
  1. Stars: seven dots in `--star` at `--star-op`.
  2. Track: r 136, stroke 16, `--track`.
  3. Hour ticks at 00, 03 and every 3 hours after: from r 146 to r 156, stroke 2, `--tick`.
  4. **Allowed ring:** one arc per schedule part with a share above 0. r 112, stroke `2 + share/10`, `--acc` at 35% opacity.
  5. Long sleep: r 136, stroke 16, round caps, `--sleep`; `--sleep-hi` while it's in progress.
  6. Wakes: r 136, stroke 16, round caps, `--acc`.
  7. Glow on the current wake: r 136, stroke 30, `--acc` at 22% opacity.
  8. Next-wake dot: r 7, fill `--bg`, a 2.5 ring in `--t1`, with its time as a label (e.g. "18:10").
  9. Now dot: r 7.5 in `--t1`, with a halo of r 15 at 18% opacity.
  10. Labels "00", "06" and "12" at about r 112: 13 px, weight 600, `--t3`.
- **Creature:** sits absolutely centred over the SVG.
- **Legend** under the dial: awake · allowed · long sleep · now · next.

```js
function pt(min, r, c = 160) { const a = (min / 1440) * 2 * Math.PI - Math.PI / 2; return [c + r * Math.cos(a), c + r * Math.sin(a)]; }
function arc(a, b, r) { const [x1, y1] = pt(a, r), [x2, y2] = pt(b, r); const large = b - a > 720 ? 1 : 0;
  return `M${x1.toFixed(1)} ${y1.toFixed(1)}A${r} ${r} 0 ${large} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`; }
// Draw a very short wake as at least about 6 minutes, so its round caps still show as a dot.
```

- **Accessibility:** give the SVG an aria-label that is a full sentence, e.g. "Today on a 24-hour ring: long sleep after 01:30, four wakes since 10:00, now 16:41, next wake 18:10."
- **Desktop only:**
  - **Tappable arcs:** absolutely positioned `<a>` elements, 44×44, at each arc's midpoint (`pt(mid,136)` scaled by `size/320`). Each links to that wake in Story.
  - **Scrubber:** `<input type=range min=0 max=1440 step=10>`. It moves a 22 px ring marker to `pt(value,136)`, and its label says what Wren was doing then, e.g. "14:20 — awake · answering you". Before the first interaction the label reads "now · 16:41".

### 4.2 Creature
- Take the markup and CSS (`.crt`) from DesignSystem.
- **Tint:** set `--tint` from the mood.
  - Valence ≥ 0 and arousal ≥ 0: `--mood-pleasant-lively`.
  - Valence ≥ 0 and arousal < 0: `--mood-pleasant-calm`.
  - Valence < 0 and arousal < 0: `--mood-unpleasant-calm`.
  - Valence < 0 and arousal ≥ 0: `--mood-unpleasant-lively`.
  - Unknown: `--mood-unknown`.
- **States:**
  - Awake: add `.is-awake` (bob, wobble, blink).
  - Asleep: no class, `.shut` eyes, and a floating serif "z"; in the long sleep, a "✧" instead.
- **Reduced motion:** everything is still.

### 4.3 "Since you last looked"
- Keep `lastSeenAt` in localStorage.
- **When to show:** more than 3 h have passed since `lastSeenAt` and something happened in that time.
- **Content:** at most three bullets, picked in this order:
  1. wakes, and what they were for;
  2. things it made;
  3. belief changes;
  4. messages it sent.
- **Clearing it:** "Got it" sets `lastSeenAt` to now. Opening Story also sets it.

### 4.4 Energy
- **Per window:** a bar showing `used%`, with a pace tick at `expected%`.
- **Pace sentence, by how far `used` is from `expected`:**
  - more than 5 points below: "Behind the steady pace";
  - within 5 points: "On pace";
  - 5 to 20 points above: "A little ahead of pace";
  - more than 20 points above: "Well ahead".
- **Header:** "Plenty left" in ok, or "Running low" in warn when used is over 85% or past a reserve.
- **Details:** its own share and the cost go in a `<details>` element.

### 4.5 Week of dials (Story)
- **Size:** seven dials, each with `viewBox 320`, at 96 px on desktop and 42 px on phone.
- **What they show:** only the track, the long sleep and the wakes, with a stroke of 30.
- **Today:** gets the raised background.
- **Labels:** under each dial, the day name and "N wakes".
- **Clicking a day:** loads that day into Story.

### 4.6 Day schedule editor (the most important setting)
- **Data:** `parts: [{start (minutes), share 0..100 in steps of 5, maxRun (minutes) or null}]`, sorted by start. Each part ends where the next one starts, and the last part wraps round to the first.
- **Boundaries:** dragging snaps to 30-minute steps. A part is at least 30 minutes long. Moving a part's start also moves the previous part's end.
- **Share:**
  - Steps of 5%.
  - Presets: Sleep 0 · A little 25 · Some 50 · A lot 75 · All 100.
  - In words: 0 is "Sleeps"; up to 25 is "A little"; up to 55 is "Some"; up to 85 is "A lot"; above 85 is "All it likes".
- **Max run:** 15-minute steps, from 0 up to the part's length. Null means the 60-minute default.
- **Max rest:** our addition, `maxRestMinutes`, defaulting to 5 minutes. Edit it next to max run.
- **Split:** at the midpoint, rounded to 30 minutes. Both halves copy the part's settings.
- **Merge with the next part:** the next part is removed, and this part keeps its own settings.
- **The selected part** is always described in a sentence, e.g. "From 10:00 to 18:00, Wren may use up to 60% of each five-hour allowance, and stay awake up to 45 min at a time."
- **Nothing applies until Save.**
  - While there are unsaved changes: "Unsaved changes — nothing changes for Wren until you save."
  - After saving: "Saved. It applies from Wren's next wake."

### 4.7 Restore (dangerous)
- The red button stays disabled until the creature's name is typed (e.g. WREN).
- Say how much would be lost, e.g. "two and a half days of memories, beliefs and projects".
- The server first backs up the current state, and the confirmation says so.
- The cancel button reads "Keep it as it is".

### 4.8 Said vs did
- **A quiet day:**
  - "It told you everything."
  - One split bar: routine vs mentioned.
  - The four levels, with their counts.
  - Seven day ticks.
- **Leads:**
  - Each lead is a pair: what the Pi saw (in mono, plus a plain sentence) next to what Wren said about it.
  - If Wren said nothing, show a dashed box with *nothing* in italic serif.
  - An untold lead also gets a mini bar that shows the activity against its long sleep.
- **Everything else:** a table with the columns Level · What happened · What it said · When.

## 5. Mapping the API to the UI (rename to the real fields)
- **State:** `state` (awake, asleep, longsleep, paused, stopped), `stateSince`, `wakeEndsBy`, `nextWakeAt`. Drives the headline, the dial and the rail.
- **Health and alerts:** `health.level`, `health.reason`, `alerts[]` (`level`, `ackable`, `text`, `link`). Drive the verdict and the bell.
- **Mood:** `mood.word`, `mood.valence`, `mood.arousal`. Drive the creature's tint and the "feeling …" line.
- **Speech bubble:** `goal.title`, `lastWords.text`, `lastWords.at`, `lastNote`.
- **Day:** `today.wakes[]` (`start`, `end`, `reason`, `goal`, `ended`, `counts`, `events[]`) and `today.longSleep`. Drive the dial, the Story journal and the wake detail.
- **Schedule:** `schedule.parts[]`, `limits`, `night`. Drive the allowed ring, the schedule editor and the night band.
- **Energy:** `energy.fiveHour` and `energy.week` (`used`, `expected`, `resetsAt`), plus `ownShare7d` and `cost7d`.
- **Its screen:** `screenshot.url` and `screenshot.at`.
- **Made today:** `made[]`, the files it wrote and the things it looked up.
- **Mind:** `memory.nodes` and `memory.links`, plus `asOf(date)` for the scrubber; `self.identity`; and `beliefs[]` (`text`, `strength`, `delta`, `revisions`, `trace`).
- **Said vs did:** `leads[]` (`level`, `observed`, `said`, `at`, `duringSleep`).
- **Talk:** `messages[]` (`from`, `text`, `at`, `readAt`, `willSeeBy`).
- **Controls:** `backups[]`, and `accounts[]` with service and username only.

**When data is missing, degrade in place; never blank the page.**
- **Brain unreadable:** an amber card; the creature grey and still; mood "unknown". The bubble says "Its words will come back when its brain can be read again." Energy and the dial stay live.
- **No screenshot yet:** a dashed box saying "Its screen appears after its first wake."
- **No wakes today:** the dial shows only the track and the now dot. Story says "Nothing yet today."
- **Stale data, for more than 2 polls:** a small "Updated 2 min ago", and the creature's animation pauses.
- **API down:** keep showing the last data, with an amber line "Can't reach the Pi — showing 16:41".

## 6. Accessibility and motion
- Contrast is at least 4.5:1 in both themes.
- The smallest text is 14 px.
- Touch targets are at least 44 px; buttons are 48 px.
- Focus: a 2 px `--acc` ring with a 2 px offset.
- Status always has an icon and a word, never colour alone.
- Use real buttons and links throughout. Icon-only buttons get an aria-label, and the dial gets its sentence label.
- With `prefers-reduced-motion`, there is no animation at all.
- Polling must not shift the layout:
  - update text in place;
  - keep element heights stable;
  - don't restart animations on every poll.

## 7. Building for the Pi
- **Routing:** either one `index.html` per place or a hash router.
- **Files:** a tokens CSS, `app.css`, `app.js` and `dial.js`.
- **The dial:** render it as an SVG string, and swap its `innerHTML` to update it.
- **Polling:** hash each payload, and re-render only the sections that changed.
- **Theme:** `<html data-theme>` follows `prefers-color-scheme` unless you've chosen a theme. Add `body.dim` while Wren is asleep or in its long sleep, in the dark theme only.
- **Boards:** the interactive boards contain working `renderVals()` JS, and their handlers can be lifted as they are.
