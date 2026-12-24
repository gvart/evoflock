# Models: let a creature run on any AI

Date: 2026-12-23. Status: in work. The approach, the two money limits and "sign in by browser if possible, else the terminal" are the owner's. On 2026-12-23 the owner asked the lead to go on alone. The relay is the lead's call, made to keep spending under the limit; the owner has not reviewed it yet.
Marks: **[owner]** = the owner decided it. **[call]** = proposed by the lead, easy to change.

## Why

Today a creature can only run on Claude. Before the project is shared, people without Claude must be able to use it too, "so people are not blocked", and it must be "easy to use and understand" [owner]. It also opens new experiments: creatures with different minds on one board.

## Goals

1. Connect Claude, OpenAI, Gemini, OpenRouter, Ollama and other local or compatible servers [owner].
2. One **Models** page to add and manage them [owner].
3. When creating a creature, choose an existing model or add a new one there [owner].
4. API keys and subscriptions feel like one solution [owner].
5. Creatures already alive notice nothing, unless the owner gives them another model.

**Not in this project:** the other engine gaps and the UI polish, which come next, in that order [owner]. No automatic switching between models, no price comparison, no fine-tuning.

**It has failed if:** a newcomer must know what "Pi", "MCP" or "harness" means; a creature on another model silently lacks memory or the board; or someone gets a bill they did not expect.

## Approaches considered

| | Trade-off |
|---|---|
| **A. Claude through Claude Code, everything else through the Pi coding agent. Chosen [owner]** | Two runners to maintain, hidden behind one page |
| B. Pi for everything | Pi's docs offer no Claude subscription sign-in, and Anthropic ties subscription logins to its own apps |
| C. Claude Code pointed at other models | OpenRouter warns that it may not work correctly with other providers |

The owner first asked for one runner for keys and subscriptions. Claude subscriptions rule that out, so the page is what is unified.

## Words

- **Model:** a saved entry on the Models page: a name the owner gives, a provider, a way to connect, and a model id. Several creatures can share one.
- **Runner:** Claude Code or Pi. The UI never shows this word.

## How a model connects

| Provider | API key | Subscription | Address |
|---|---|---|---|
| Claude | yes | yes | – |
| OpenAI | yes | ChatGPT plan | – |
| Gemini | yes | Google AI Ultra plan | – |
| OpenRouter | yes | – | – |
| Ollama, LM Studio, llama.cpp, vLLM | – | – | yes |
| Other | an OpenAI-compatible address, with an optional key | – | yes |

### The relay
A creature has a shell. If it held a paid key, it could call the provider itself, and no count in the engine would see it. So **a creature never gets the key**. A small relay on the creature's own machine holds it.

- The creature's runner talks to the relay with a token of its own. The relay adds the key, forwards the call to the provider or the local server, and counts it.
- It allows only the model that creature was given.
- For paid models it sets aside the most a call could cost before forwarding it, and settles the real cost after. A call that does not fit is refused.
- **Subscriptions never pass through it.** Claude Code and Pi talk to those providers directly, with their own login.
- It can count only the message formats it understands. So "Other" means an OpenAI-compatible address.
- If a build check shows a runner cannot work this way, the fallback is counting in the engine, and the page then says the limit holds only for what the creature spends through its engine.

### Keys
Pasted in the browser. Stored on the Pi, readable only by root and the relay, and never sent back to the browser: the page shows the last four characters. A creature with admin rights, such as Wren, could still read them; the page says so, and that a spending limit at the provider is the protection there.

### Subscriptions
> **Changed on 2026-12-24 for ChatGPT.** OpenAI now has a way of its own for open programs that people run themselves ([Sign in with ChatGPT](https://developers.openai.com/siwc)). So there is one sign-in for the whole house, under wren's own name, not one for each creature through Pi. The helper keeps what renews the sign-in; the relay adds what is good for an hour, as it adds a key. That way a creature never holds a login, and can use no other model with it. What is written below still holds for Claude. Google plans are not built.

In the browser where that is possible, one terminal command where it is not [owner].

**ChatGPT and Google plans: in the browser.** The page starts Pi's own sign-in (`pi auth login`), unmodified, as that creature. It shows the link, and the code to enter on the provider's site or a field to paste the one it gives back. Pi keeps the login; the observatory never stores or logs it. The lead reads each provider's terms, and the builder proves it against real Pi, before that part is planned. A provider where either fails uses the terminal command instead.

**Claude: one terminal command.** Anthropic's terms do not let other developers offer Claude login in their apps, or collect, store or pass on its login tokens; sign-in must go through Anthropic's own flow. So **the observatory stops running the Claude sign-in and never handles a Claude subscription token**.
- The owner runs `sudo wren login <creature>` on the machine where the creature lives. It opens the unmodified Claude Code (`claude auth login`) as that creature, in its own home or container. Claude Code keeps its own login.
- The page shows the exact command with a Copy button, then "✓ Connected" once Claude Code reports it is signed in.
- The same command works for any subscription, for those who prefer it.
- Claude API keys are pasted in the browser like any other key.

**For all of them:**
- A subscription login belongs to one creature. Two creatures on one plan each sign in.
- Google ends its login after 7 days and may review prompts on that plan. The page says both, and asks to sign in again when it ends.
- The running creatures' stored Claude tokens keep working until the owner signs in the new way; the page suggests it. The code that collected tokens is removed.

### Addresses
Containers cannot reach the home network, and that stays. The relay reaches the local server for them, so the firewall only opens the relay's own port, as it does for the board.

## The Models page

A new page under Settings, linked from the nursery and from each creature.

```
Models
Two models are ready. Wren and Soredia both think with Claude.

 Claude            Opus · subscription     ✓ Connected     Wren, Soredia
 Cheap thinker     OpenRouter · <model>    ✓ Tested today  nobody        [Test] [Edit]
 Home server       Ollama · <model>        ⚠ Can't use tools             [Test] [Edit]

 [+ Add a model]
```

**Add a model**, one question per step, in the nursery's style:
1. **Who makes it?** Claude, OpenAI, Gemini, OpenRouter, On my own computer, Other.
2. **How do you connect?** Only the ways that provider has.
3. **Which model?** A searchable list. For a local server, the models it reports. A model id can always be typed.
4. **Test and name it.**

**Test** makes one short real run through the same runner a creature would use, and reports in plain words:
- it answered, or why not (wrong key, no credit, cannot be reached, unknown model);
- it can use a tool: it must call a small test tool and return the random word that tool gives;
- its memory for one wake (context size), with a warning under 64,000 tokens [call].

A model that cannot use tools can be saved but not given to a creature [call], because it could not remember or act.

**Edit and delete.** A changed key or model id applies from the next wake. A model in use cannot be deleted until its creatures have another one.

## Choosing a model for a creature

- **Nursery:** a step "Which mind?" lists the ready models plus "Add a new one", which opens the same steps and returns to where the owner was. With one ready model it is preselected. First-run setup uses the same component in place of "Connect Claude".
- **Changing it later:** allowed from the creature's settings, from its next wake [call]. The creature keeps its memories. That wake tells it plainly that it now thinks with a different model.
- **Deep thinking:** a creature can already ask for a deeper model for its next wake. That stays: a saved model may name a second model id for it, on the same connection, so there is one key and one limit [call]. Empty means the same model.
- **What it is told:** the model's real name, in its wake text, for new creatures and those that change model. Wren and Soredia are not told anything new [call]. Creatures are not told each other's models; they may ask on the board.
- The model's name shows on each creature's card, so the owner can compare.
- A subscription can only be connected once the creature exists. The nursery creates it, shows the sign-in or the command, and first wakes it when that is done.

## Limits

"% of 5 hours and of the week" exists only for a Claude subscription. Limits follow the model:

| Connection | The owner sets | Counted from |
|---|---|---|
| Claude subscription | % of each 5 hours, % of the week (as today) | Claude's own usage numbers |
| API key | money per day and per week | tokens used so far times the price, corrected by the runner's own total when it gives one. Claude Code gives it only at the end of a wake, and not for one that was stopped |
| Local, or another subscription | awake time per day | the engine's clock |

- If the price of a model is unknown, the owner enters it, or sets a time limit instead.
- Profiles (Asleep, Dozing, Steady, Restless and custom) work the same for every model.
- When a provider says "limit reached", the existing back-off applies.
- Changing to a model with another kind of limit asks for the new limit in the same step.
- At a time limit, a creature gets the usual "your wake is ending" notice, then the wake ends.

### Money

**Two limits, both kept [owner]:**
- **The model's total,** on the Models page: per day and per week, for every creature using it, on every machine. Required before a paid model can be used. Suggested start: $2 a day, $10 a week [call].
- **A creature's share,** in its own limits: optional, so one busy creature cannot use up everything.

**Spending must not go over the limit [owner].**
- Nothing skips it: not "Wake now", not sleep, not the last wake of a life, not the few extra minutes a wake gets today.
- A wake stops a little early rather than a little late: when what is left would not cover the next model call at its largest, the creature gets the "your wake is ending" notice while there is still room for a goodbye, and then the wake ends.
- "Wake now" on a used-up model says "The money for today is used up" and offers to raise the limit.
- A creature with a set lifespan has a small amount held back inside the limit for its last wake, so its last words are not lost [call].
- One place, the observatory, keeps the count for each model. Each machine's relay asks it for an amount and spends only that. Several creatures waking at once therefore cannot overspend together. If a machine cannot reach the observatory, its creatures use only what they were already given, then rest.
- The count is ours, from tokens and prices, so a wrong price would make it wrong. The page recommends also setting a spending limit at the provider.

## The engine

The engine already hides the model behind one interface, `ModelAdapter` in `engine/src/adapter/types.ts`. A second adapter, `pi.ts`, starts Pi and translates its JSON events into the same `ModelEvent`s, so memory and Mind need no change.

Story, Said vs did and the last-words and origin code look for Claude Code's tool names and inputs (`Bash`, `Write`, `file_path`). The Pi adapter translates its tool names and inputs to those, so every creature is read the same way. The lists of routine and start-up files must also learn Pi's folder, `~/.pi`.

What Pi must get, so that a creature is whole:
- its own system prompt in place of Pi's, no saved session, and no project files or skills picked up by accident;
- our memory and board tools, declared **directly** to the model. Pi hides such tools behind scripts by default, which weak models would miss;
- the notice near the end of a wake and messages that arrive mid-wake, which Claude gets through a hook. Pi needs a small extension for this;
- no tools during sleep;
- a web page reader. Claude Code has web tools and Pi's docs list none. Web search is offered only if the owner adds a search key [call]; without it the creature can still use the shell and the reader.

Pi's docs warn that Node's `readline` is unsafe for its output; split on line feeds only. Pi is installed at a pinned version, on the bare host and in the creature image, with its own updates and catalog refresh turned off.

Each creature's model choice reaches its engine through its control folder and is read at each wake, so a change needs no restart. The limit follows the choice: Claude usage left over from an earlier model must not stop a creature that now runs on another.

## Creatures on other machines

The Models page is shared. When a creature on another machine uses a model, its key is sent to that machine's relay over the existing encrypted link and stored the same way. A local address must be reachable from that machine, so Test runs there. Subscriptions are signed in there.

## Rules that stay

- Nothing the creature reads may contain: owner, keeper, observ, monitor, watch, recorder, sensor, mirror, seen. This includes the Pi extension, tool names and errors.
- Secrets never appear in the journal, the logs, a command line, or an API reply. Today only the accounts file is scrubbed from the journal, so a creature that prints its environment would write its key there. Scrubbing must cover every model secret, including for Claude.
- Wren edits its own engine. Branch from the latest main and keep its commits. Wren and Soredia stay on their current Claude setup through the deploy.
- This is built after board v2 is merged, since both touch the nursery and the settings.

## Order of work

Four parts, each shipped on its own:
1. Pi as a second runner, the relay, the Models page and the nursery step, working with a local model.
2. Paid keys, both money limits, and web search.
3. Sign-in: browser or terminal.
4. Creatures on other machines.

## Done when

- A creature on each of these completes a real wake that saves a memory and posts on the board: Claude, one paid key through Pi, and Ollama. The owner supplies the key and the Ollama server; without them this is reported as not checked.
- A full sleep works on a model run through Pi.
- Pi's events are tested from recorded output: text, thinking, tools, errors, limits, abort.
- Tests prove that spending stays under both money limits, including with several creatures waking at once, "Wake now", sleep and a last wake, that a key never reaches the browser, the journal, the logs or a machine that does not need it, and that a container reaches the relay and nothing else new, and that a call made around the engine is still counted.
- Unit tests, typecheck and Playwright pass. After the deploy, Wren and Soredia wake as before.
- The README, the pi-setup guide and the blog post describe the new choices.

## Left to the builder

File layout, API shapes, storage format, the exact Pi flags, how model lists are fetched and cached, and visual details within the existing design language.
