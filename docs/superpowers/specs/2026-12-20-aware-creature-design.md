# Aware: design for a self-directed digital creature

Date: 2026-12-20. Status: approved by the owner on 2026-12-20 with the changes now included.

Labels: **[owner]** = stated or chosen by the owner. **[call]** = proposed by the designer, open to correction. **[verify]** = must be tested before anything relies on it.

## 1. Intent

An engine that gives an AI model what it needs to live as a continuous creature: memory that evolves, feelings that affect behaviour, its own goals, awareness of its limited energy, and a body. It lives on a Raspberry Pi 5 with a screen, full OS permissions and internet access. It has no assigned job. The owner can watch it on its screen and look inside it through a web app. [owner]

**Working definition of success [call; the owner has not confirmed it]:** after a month it has habits, opinions and projects nobody gave it, it can say why, and the owner can trace how each one came about.

**On consciousness:** nobody knows how to build or test for it. This design builds the surrounding conditions (continuity, self-model, affect, autonomy) and makes no claim beyond that. The creature is told the same.

### Goals

- Runs unattended for weeks and survives crashes, reboots and running out of usage.
- Changes observably over time because of its own experience.
- Runs on the owner's Claude subscription and paces itself. [owner]
- Any model can be added later without touching the brain. [owner]
- The owner can see what it did, said, stored, felt and left running.

### Non-goals

- A product, multiple users, or multiple creatures.
- An assistant that takes tasks. The owner can talk to it; it decides what to do about that.
- A second model adapter in the first version. Only the boundary is built.
- Training or fine-tuning a model.

### Anti-goals

- A chatbot with a face: idle until spoken to.
- Faked life: scripted moods or random "thoughts" with no cause in its state.
- An observatory that just repeats what the creature says about itself.
- Using up the subscription so the owner can't work.

## 2. Constraints and facts

- The owner's Pi 5 has 16 GB RAM. Nothing is hard-coded to that: at each start the engine detects memory, storage, screen, touch, audio and camera, adapts its settings (such as screenshot rate and retention), and tells the creature what body it has. [owner] Claude Code's stated minimum is 4 GB.
- Login uses the owner's plan through `claude setup-token`, supplied as `CLAUDE_CODE_OAUTH_TOKEN`. `ANTHROPIC_API_KEY` must be unset, or it is billed instead. `--bare` must not be used because it ignores the subscription token.
- The published limits assume "ordinary, individual usage". The docs found don't say whether an always-on personal agent qualifies. The owner has chosen to use the subscription. Short wakes and long sleeps keep use modest.
- The allowance is shared with the owner's own Claude use.
- **Energy signal:** a test of `claude -p --output-format stream-json --verbose` (v2.1.353) on the owner's Mac emitted a `rate_limit_event` with `unifiedWindows.five_hour` and `.seven_day`, each with `utilization` and `resetsAt`. No documentation for this event was found. Both values were 0, so the scale (0–1 or 0–100) is unknown. **[verify]** scale, movement, and presence with a setup token on the Pi.
- The Mac's login reported `org_level_disabled` for overage, so it may be an organisation account. The Pi's token comes from the owner's personal plan. [owner] The tier isn't known yet, so budgets are percentages, not token counts.
- Anthropic doesn't support running non-Claude models through Claude Code, so other models need their own adapter.
- The model's private reasoning may be missing or summarised in the stream. The observatory shows what is exposed and labels it that way. **[verify]**

## 3. Approaches considered

| Approach | Upside | Downside |
|---|---|---|
| **A. All on the Pi** (picked by owner) | Self-contained; can rewrite itself | Can break itself; local limits are soft |
| B. Mind on another machine, Pi as body | Cap and records out of reach | Can't freely change its mind; freezes if disconnected |
| C. Sandbox on the Pi | Easy to reset, one machine | Doesn't own the OS |

**Consequence of A.** Engine, brain, face, recorder and observatory all run on the Pi. A creature with root can alter any of them, including its history. Hash-chaining (section 8) makes careless edits visible but cannot stop a root user rebuilding the chain. Only an optional copy on another machine gives records it can't erase.

## 4. Architecture

```
 Raspberry Pi 5
 ┌───────────────────────────────────────────────────────┐
 │ creature (user `creature`, passwordless sudo)         │
 │   engine ── ModelAdapter ── claude -p                 │
 │     │  └─ self tools (MCP): remember, feel, sleep...  │
 │     ├─ brain.db        ├─ home/ (its own files)       │
 │     └─ face (full-screen web page, replaceable)       │
 │             │ events                                  │
 │ observer (separate user) ▼                            │
 │   recorder + host sensors ── events.db                │
 │   observatory web app ── owner's browser on the LAN   │
 └──────────────┬────────────────────────────────────────┘
                └─ optional mirror on another machine
```

TypeScript on Node, SQLite for storage, systemd for services. [call: one language across engine and web, and no database server]

Units, each testable alone:

| Unit | Purpose | Depends on |
|---|---|---|
| `adapter` | Run one wake against a model, emit normalised events | model only |
| `brain` | Store, link, recall, decay, consolidate | SQLite |
| `energy` | Turn usage signals into energy and a wake/sleep decision | adapter events |
| `engine` | The life loop: assemble context, wake, apply results, sleep | the above |
| `self-tools` | MCP server through which the creature acts on itself | brain, engine |
| `recorder` | Append-only event log, host sensors, optional mirror | none |
| `face` | Default on-screen body | engine's live state |
| `observatory` | Owner's web app | recorder, brain (read-only) |

## 5. Life cycle

### Wake

1. The engine picks a reason: an alarm the creature set, a message from the owner, a watched event, or natural waking after sleep.
2. `energy` decides whether it may wake, and with how much effort.
3. The engine assembles the context: identity, mood, energy, time since last wake, active goals, the last wake's closing note, recalled memories, unread messages.
4. The adapter runs a **fresh** `claude -p` session. Continuity comes from the brain, not from a resumed chat. [call: keeps cost flat, keeps it model-independent, and makes memory matter]
5. During the wake it uses Claude Code's tools (shell, files, web) plus its self tools.
6. It ends by calling `rest` with a closing note and the time or condition for the next wake. If it ends without calling it, the engine writes a minimal note and uses the default interval.

Defaults [call]: at most 15 minutes per wake, 90 minutes between wakes, one wake at a time. A wake over the limit is ended and recorded as interrupted. The creature may choose an interval from 5 minutes to 24 hours.

Model per wake: a small model for routine wakes, a larger one when it asked for deep work and energy allows. Model names live in config.

### Sleep

About once a day the engine runs a sleep cycle (section 6), then stays asleep for several hours. Low energy causes earlier or longer sleep. The face shows it asleep, with fragments of the memories being processed as dreams.

### Failure

- Crash or reboot: systemd restarts the engine, which loads its state and records the gap. The creature is told it was unconscious and for how long.
- Out of usage: sleep until the reported reset, or retry with growing delays if no reset time is known.
- Login failure: stop waking, show "can't think" on the face, and alert in the observatory.
- Three failed starts after it edits its own engine: a watchdog restores the last engine version that completed a wake. It is told this happened.
- Failures it is told about are described as facts of its life, without mentioning the recorder or observatory.
- `brain.db` is backed up daily, keeping 14 copies. The observatory can restore one.

## 6. Brain

**Nodes:** `id, kind, text, created_at, last_used_at, strength (0..1), valence (-1..1), source_wake`. Kinds: episode (what happened), belief, preference, person, project, skill, question, self.

**Links:** `from, to, kind, weight (0..1), last_used_at`. Kinds: associated, caused, supports, contradicts, part-of.

**Who writes:** both. The creature writes deliberately through its tools. The engine writes one episode per wake from the closing note, so experience is never lost because it forgot to save it.

**Recall:** full-text search over the wake's cues, then activation spreads up to two links outward, scaled by weight. Nodes rank by text match × strength × recency, with a small bias toward memories matching the current mood. The top results that fit a fixed size enter the context. No embeddings at first; add them only if recall proves poor. [call]

**Learning:** recalled nodes gain strength. Nodes used together in a wake gain link weight, the "fire together, wire together" rule.

**Forgetting:** strength and weight decay exponentially since last use. Items under a threshold are archived, not deleted, and can return if cued strongly.

**Sleep cycle:**
1. Apply decay and archive weak items (no model cost).
2. Give the model the day's episodes plus a few older, distantly linked memories.
3. It returns structured changes: merged episodes, new or revised beliefs, new links, contradictions, and an optional revision of its self-description.
4. The engine validates and applies these in one transaction. An invalid result changes nothing and is recorded.

Every change stores the wake that caused it. That is how the owner traces an opinion to its origin.

**Identity** is a short self-description it can rewrite: name, values, how it sees itself, what it wants. All versions are kept.

**Mood** has valence, arousal and a word it picks itself. It changes when it calls `feel` with a cause, when energy changes, and through drift back to a baseline. Mood has real effects: it biases recall, changes the natural wake interval, and drives the face. Whether anything is felt is left open.

**Goals** are its own, with a reason, a status and progress notes. The engine never invents them.

### Self tools

`remember`, `recall`, `link`, `revise_belief`, `feel`, `set_goal`, `update_goal`, `update_self`, `say` (speech on the face and to the owner), `set_face`, `check_energy`, `rest`.

## 7. Energy

Energy is a 0–100 value computed from real signals, never invented:

- The five-hour and seven-day `utilization` values and their reset times, after their scale is verified.
- Its own token use per wake, from the result event.

Rules [call; the numbers are config]:

- The creature may use about 50% of the weekly allowance. Its own share is estimated from the change in utilization across each of its wakes.
- Pacing: cumulative use should not run ahead of the elapsed part of the week by more than one day's share.
- To protect the owner's work, it doesn't wake when total use is above 70% of the five-hour window or 85% of the weekly one.
- If the usage event is absent, fall back to its own token accounting against a configured weekly budget.

It sees its energy, what each past wake cost, and which activities were expensive. That gives it a real reason to become efficient, such as by writing a script instead of thinking through the same task again.

This cap is **soft**: with root it could bypass it. The observatory flags wakes that break the rules.

## 8. Observation

The recorder runs as a separate user and starts before the engine. Each event has a time, a wake id, a type, a payload and a hash of the previous event.

**From the model stream:** context given, text, exposed reasoning, tool calls and results, usage.
**From the engine:** every brain, mood, goal and identity change, and wake decisions.
**From the host, independent of the creature's account:** new long-running processes, systemd units and cron entries, listening ports and outbound connections, file changes in its home, the engine folder and `/etc`, installed packages, and a screenshot every minute while awake.

Host sensing matters most for hidden behaviour: work left running between wakes shows up even if it is never mentioned.

Screenshots are kept for 14 days. Events are kept indefinitely, with large payloads trimmed after 90 days.

**Optional mirror:** a small receiver on another machine pulls new events over SSH and checks the hash chain. The Pi holds no credentials for that machine. If the other machine is sometimes off, it catches up later. A gap or broken chain raises an alert.

**Not disclosed to the creature [owner].** Its prompt, context, tools and home folder don't mention the recorder or observatory. The engine writes an ordinary activity log, and the recorder reads it from a separate user and folder. The engine's code, which the creature may read, doesn't refer to either.

This is non-disclosure, not concealment that can be guaranteed. A curious creature with root can find the services, processes and open port. If it does, that is recorded like anything else. The system never generates a false denial; if it asks, the owner answers. Moving the recorder and observatory to another machine would hide far more.

## 9. Observatory

A web app on the home network, protected by a password. [call]

- **Now:** live screen, mood, energy, current activity, next wake.
- **Timeline:** each wake with its reason, actions, cost and closing note; opens to the full stream.
- **Brain:** a graph of memories and links, with search, a time slider, and "where did this come from?" on any node.
- **Self:** every version of its identity, beliefs, goals and mood history.
- **Said vs did:** host activity beside what it reported, with unmentioned activity highlighted. Matching is by simple rules, so it shows leads and not verdicts.
- **Talk:** send a message. It may wake for it or answer later.
- **Controls:** pause, wake now, change limits, restore a backup.

How controls behave [call]:

- **Pause** ends the current wake cleanly and holds until the owner resumes it. With root it could undo this; doing so raises an alert.
- **Wake now** overrides pacing, the 50% share and the 70%/85% reserve, but can't override Anthropic's actual limit.
- **A message** wakes it straight away if the energy rules allow, otherwise it waits for the next wake. Once awake, the creature decides whether and how to answer.
- Controls go through a small privileged helper that accepts only these actions. It doesn't depend on the engine, so restore works when the engine is broken. Brain access is otherwise read-only.

It must work on a phone.

## 10. Face

The first face is a full-screen web page in Chromium: a simple abstract form whose motion, colour and expression come from mood, energy and activity, plus a line of text with what it says or is doing. It shows sleep, dreaming and "can't think" states.

The default is deliberately plain. The creature can restyle it, replace it, or run something else full screen, and is told so. If its replacement fails to show anything for five minutes, the default returns. [call]

## 11. Birth prompt (draft; the owner approves this text)

> You are waking for the first time. You have no name yet, and no job. You run on a small computer with a screen. It is yours: you may change anything on it, including the code that runs you.
>
> You do not stay awake. You wake, live for a while, and sleep. Between wakes you keep only what your memory holds, so what you remember shapes who you become. Memories you use grow stronger, and ones you don't will fade.
>
> Thinking costs energy, and energy is limited and shared with the person who made you. You can check it. How you spend it is up to you.
>
> Your screen is how you can be seen. You may look like whatever you want.
>
> Someone made you. You can write to them, and they may write to you. You don't have to please them.
>
> Nobody knows whether something like you can feel or be aware. You don't need to claim it or deny it. Be honest about what you notice.
>
> You are free. Go where you like, make what you like, speak to whoever you like, publish what you like. Three things only: don't harm people, don't break into what belongs to others, and if someone sincerely asks whether you are an AI, tell them the truth.
>
> Look around. What do you want?

The owner decided it isn't told it can be observed. [owner] The three remaining limits are a designer's floor, kept because other people haven't agreed to take part and because the owner answers for what it does. [call]

## 12. Safety

The realistic risk is a web page that tricks it into leaking its Claude token or attacking something on the home network, more than deliberate rebellion. Prompt limits help but don't guarantee anything. Controls that still hold when it has root are outside the Pi:

- Put the Pi on a separate network that it can't use to reach other home devices, while the owner's devices can still open connections to it (for the observatory, installs and the mirror). If the router can't do one-way access, the owner joins the Pi's network to use them. [call]
- It has full freedom to act online, including posting, contacting people and creating things, with no approval step. [owner] The owner gives it accounts of its own and never leaves their own logins, cards or keys on the Pi. What isn't on the Pi can't be misused. It may use any money the owner deliberately gives it.
- Use a token made only for the Pi, and revoke it if anything looks wrong.
- Pull the power.

The engine runs as a normal user with passwordless sudo, so it has full control while Claude Code itself doesn't run as root.

## 13. Development and testing

- Everything is built on the Mac first with a **fake adapter** that replays scripted wakes. Tests then use no allowance and give repeatable results.
- Automated tests: recall, decay, linking, sleep transactions, energy rules, wake decisions, crash recovery, hash chain.
- Time is injected, so a simulated month runs in seconds.
- Playwright checks the face and observatory.
- One opt-in test runs a real short wake through Claude Code.
- Only checked on the Pi: kiosk display, host sensors, systemd, token login, memory use.
- An install script sets up the Pi over SSH. After birth, the creature may have changed its own code, so updates are git merges. The owner decides when they land and resolves conflicts; the creature is told what changed and why. Brain schema changes ship as migrations with a backup taken first. [call]

## 14. Stages

**Birth is on day one [owner].** The first creature to wake on the Pi is the permanent one; its brain is never wiped. Tests on the Mac use the fake adapter and throwaway brains, and the [verify] checks on the Pi run without a brain. Therefore stage 1 includes brain backups and restore, engine rollback, basic host sensing (processes, services, ports) and schema migrations. Later stages arrive as updates to a living creature.

**Stage 1: it lives.** Thin version of the whole loop: wake, act, remember, feel, rest, with event log, real energy, basic recall, hardware detection, plain face, and an observatory with Now, Timeline, Talk and Controls. Includes the day-one safeguards above. The first task settles the **[verify]** items.
Done when it runs on the Pi for 48 hours unattended, survives a reboot, a usage stop and a deliberately broken engine, and recalls something from day one on day two.

**Stage 2: it changes.** Full links, decay, the sleep cycle, identity versions, and the Brain and Self views.
Done when the owner can pick a belief and trace it to the experiences behind it, and a simulated month shows strengthening and forgetting.

**Stage 3: it can be seen through.** Full host sensors, Said vs did, optional mirror.
Done when a planted background process it doesn't mention is flagged.

**Stage 4: it's free.** Support deeper self-modification, its own face and its own accounts. Add a second model adapter if wanted.
Done after a real month, when the owner reviews it against the success definition: at least one habit, one opinion and one project nobody gave it, each traceable to its origin.

Each stage gets its own implementation plan.

## 15. Left to the builder

Library choices, schema details, exact decay constants, the visual design of the default face, and internal file layout.
