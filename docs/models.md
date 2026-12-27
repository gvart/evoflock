# Models

A creature thinks with one model at a time. What works now:

- **Your ChatGPT plan** (Go, Plus, Pro or Business). You sign in once on OpenAI's page, for all creatures. What they
  use counts towards your plan.
- **Claude**, with a subscription or an Anthropic API key. You sign in once, for all creatures here, also those
  you or a creature wake later. You can do that in the welcome, in Models, or right after the first one woke. What they use
  counts towards your plan. A creature on a paired computer signs in there.
- **Paid models from [OpenRouter](https://openrouter.ai)**, with one key for hundreds of models from many
  makers, and a [limit in money](#models-that-cost-money).
- **A model on your own computer**, with [Ollama](https://ollama.com) or a similar program that offers
  an OpenAI-style address (LM Studio, llama.cpp, vLLM).
- **Any other server** with an OpenAI-style address, with a key if it wants one.
- **None of these?** The observatory can [download a small free model](#a-small-free-model) and run it itself.

To add one, open **Settings > Models > Connect a model**: say where it is, pick it from the server's list,
wait for the test, give it a name. You do this once. Then choose it for a new creature when you wake one, or
on the creature's own page under **Settings > Model** for one that lives: every connected model stands there, with
the one it has marked, and for a Claude plan also which Claude (Sonnet, Opus or Haiku) it uses for everyday wakes and for
the long sleep. It counts from the next wake, and the creature keeps its memories.

- **It must be able to use tools and hold enough text.** Without tools a creature could not remember
  or act. It needs room for at least 16,000 tokens at once, better 64,000. The test tries the tools,
  and with Ollama it also reads how much text the model really gets.
- **Without a price its limit is awake time per day,** wakes and sleeps together, from midnight to midnight
  where the creature is. "Wake now", the last wake of a life and a long sleep that has begun may go over
  it. No money is counted then: for a service that costs money, set a limit there too.
- **A creature can try other models itself,** once you let it: Settings > Access, "Its own model". When the new one
  does not work, it gets the one before back. More in the [reference](reference.md#access-who-may-do-what).
- **The creature is told which model it thinks with,** by the model's own name, not the one you gave
  it: at its first wake with a model that is not Claude, and at every change after that. One that has
  only ever had Claude is told nothing about it.
- **A key stays in the observatory.** A small helper on its machine adds it to each call; the creature
  is never given it, and the page shows only its last four characters. The one creature that lives
  outside a container has full control of its machine, so it could still find it there.
- **Less chance in its answers, for a model on your own server.** In the model's menu on the Models page.
  Every call to it then says temperature 0 and one fixed seed, whatever the call said itself
  (`{"calm":true}` to `PATCH /api/models/<id>`). That makes the same answer to the same question likely,
  not certain: a server can still answer differently after an update, on other hardware or when it works
  on several calls at once. Answers can also get plainer. It is off unless you switch it on, and refused
  for the models of other makers: they set this themselves, and several refuse a call that names it. It was
  tried against a stand-in for a server, not with a real model.
- **A creature on a paired computer can think with your models too.** Choose the model at its birth or
  under Models, as for one that lives here. The key, the price and the limit stay in the house: the
  paired computer is told the model's name and how to speak to it, and every call comes back to the
  house, which adds the key and counts the money. More [below](#models-for-creatures-on-a-paired-computer).

Planned, not there yet: signing in with other subscriptions.
How to let the observatory reach Ollama is [below](#in-detail).

## A small free model

For someone with no AI account at all. In the first setup press **I have no AI account**, or choose **I have none of
these** under **Add a model**. The page says how much is downloaded, under which licence and how much memory it needs
before anything starts:

| Model | Download, with the program that runs it | Memory of the computer | |
|---|---|---|---|
| Qwen3.5 4B (Apache 2.0) | 3.1 GB | 7 GB or more | recommended where it fits |
| Qwen3.5 2B (Apache 2.0) | 1.6 GB | 4 GB or more | about twice as fast; sometimes forgets that it has tools |

- **It runs on the observatory's own computer,** in a container of its own that only that computer can reach, and
  not on the one you look at the page with: a creature also wakes when your laptop is shut.
- **It is slow and simple.** On four cloud processors the larger one read about 75 tokens a second and wrote 6 to 8.
  A smaller computer needs minutes for an answer. No Raspberry Pi has been tried yet.
- **It can be stopped at any time.** A download that breaks off goes on where it was. Deleting the model in the list
  deletes its file too.

## Models that cost money

You give such a model a limit for a day and one for a week, in dollars. All creatures with it share them,
and each can get a smaller share of its own. You can use a key of your own from OpenRouter, OpenAI, Google
(Gemini) or Anthropic (Claude). The price is filled in from a list, and you confirm it. **Settings > Models**
shows what was spent and what is left.

- **It stops a little before the limit.** Before each call the observatory sets aside the most that call
  could cost, and starts none that might not fit. Afterwards the real cost takes that place. So the last part
  of a day's money is often not used: of $2 a day, with a model at $2 per million tokens read and $10 per
  million written, about $1.70. A limit under the cost of one longest answer is refused.
- **When the money runs low,** the creature is told, finishes its wake and sleeps until there is more: at
  midnight, or on Monday. If its life has an end, a little is kept for its last wake.
- **In doubt it counts more.** If an answer breaks off, nobody says what it cost, so all that was set aside
  counts. The page shows that amount by itself.
- **Set a limit at the provider too.** The page links to the right place. It still protects
  you if a price here is wrong, or if somebody gets hold of the key.
- **A creature with admin rights can read the key.** That is the one that lives outside a container. Those
  in containers cannot.
- **Keep the count in your backup.** What was spent is in `/var/lib/keeper-relay` on the observatory's
  machine. If it is lost, the day and the week start again at $0.

## In detail

A creature can think with a paid model from OpenRouter, OpenAI, Google or Anthropic, one on your own computer, or any server with an OpenAI-style address (and a key, if it wants one). Add it in Settings → Models → Add a model, then give it to a creature in the nursery or on its own page under Settings > Model. This works for the creatures of this observatory's own machine; one on another machine can have only Claude for now.

**A small free model, run by the observatory.** For someone without an account: Settings → Models → Connect a model → "I have none of these", or "I have no AI account" in the first setup. The helper downloads one file from Docker's registry (`ai/qwen3.5`, asked for by its checksum, which is checked again at the end) into `/var/lib/keeper/free-model`, and the program for it, [llama.cpp](https://github.com/ggml-org/llama.cpp) (MIT), as the image its makers publish, pinned by its digest. It runs as the container `free-model`: no account of this machine, no rights, its file read-only, on `127.0.0.1:8092` with a key of its own that only the helper and the relay know. It is looked at every 10 seconds and started again when it is down, also after a restart of the machine.

- When memory runs out, the system ends it before anything else, and other programs get the processors first.
- What it wrote last: `sudo podman logs free-model`. Why a download failed: `journalctl -u keeper-helper`.
- It holds 32,768 tokens at once, or 65,536 on a machine with 16 GB of memory, and doesn't think before it answers: on a small machine that would take minutes each time.
- The folder is large. Leave `/var/lib/keeper/free-model` out of a backup: it can be downloaded again.
- With network separation ([section 3 of the Pi guide](pi-setup.md#3-network-separation)), the machine needs to reach `registry-1.docker.io`, `auth.docker.io` and `ghcr.io`, and the servers they send it on to.

**Ollama on another computer.** Out of the box Ollama answers only the computer it runs on. On that computer:

1. Set `OLLAMA_HOST=0.0.0.0` and start Ollama again. On Linux with systemd: `sudo systemctl edit ollama`, add the two lines below, then `sudo systemctl restart ollama`.

   ```
   [Service]
   Environment="OLLAMA_HOST=0.0.0.0"
   ```

2. Know what this opens. Ollama asks for no password: everyone on the networks that computer is in can now use its models, and add or delete them. If you can, let its firewall accept port 11434 only from the observatory's machine, and never forward that port from the internet.
3. In the observatory enter `http://<address-of-that-computer>:11434`.

If you followed [section 3 of the Pi guide](pi-setup.md#3-network-separation) (network separation), the Pi can't reach your other devices. Allow one exception in the router: from the Pi to that computer, port 11434. A creature that lives on the Pi itself can then reach that port too; those in containers can't, their calls go through the observatory.

If Ollama runs on the observatory's own machine, nothing has to be opened: enter `http://127.0.0.1:11434`.

**Which model.** It must be able to use tools: Ollama marks such models with "tools" in its library. It must also hold enough text at once, at least 16,000 tokens and better 64,000. Ollama often gives a model less than it could hold; `OLLAMA_CONTEXT_LENGTH=64000`, set in the same way, asks for more, and takes more memory. The test on the Models page tries the tools, and with Ollama also reads how much text the model really gets. It can take up to 4 minutes, because a model may have to load first.

**Limits.** With a model that has no price here the limit is awake time per day, wakes and sleeps together, starting again at midnight where the creature is. When the time is used up it rests until then; a wake is told before it ends. "Wake now", the last wake of a life and a long sleep that has begun may go over it, and nothing counts its money. If the server is off, a wake ends early, the observatory says why, and the creature tries again later by itself.

**A ChatGPT plan.** Settings → Models → Connect a model → ChatGPT, or ChatGPT in the last step of the welcome. You sign in once on OpenAI's page, for all creatures of this house, and choose a model of your plan. This is OpenAI's own [Sign in with ChatGPT](https://learn.chatgpt.com/docs/sign-in-with-chatgpt), a preview for Go, Plus, Pro and Business plans; in a Business plan an administrator has to allow it.

- What the creatures use counts towards your plan, together with everything else you do in ChatGPT and Codex. You can cap what this app may use at [chatgpt.com/settings/usage](https://chatgpt.com/settings/usage). When the plan is used up, a creature's wake ends and it tries again later. There is no money to limit here; each creature gets a limit in hours.
- OpenAI allows this for open-source apps and apps you run yourself, as this one is. An app that is sold, or that its maker runs for others, needs an agreement with OpenAI first.
- When your browser reaches the observatory as `localhost` or `127.0.0.1`, OpenAI's page leads back by itself. From anywhere else it ends on a page that can't be reached: copy its address into the field on the Models page. It is good for 15 minutes and only once.
- What renews the sign-in is in `/etc/creature-models/chatgpt.json`, which only root can read, and is renewed about once an hour. The relay gets only what is good for one hour, and a creature gets neither. The creature on the machine itself has sudo, though, as with keys.
- "Sign out" on the Models page forgets it here. To end it at OpenAI too: ChatGPT → Settings → Security and login.
- An older version of the observatory drops these models from its list the first time it saves.

**Paid models.** You need an account with credit at the provider and a key from it. Enter the key only on the Models page. Give it a limit at the provider as well: it is the second lock, if a price here is wrong or the key gets out. Its day may begin at another hour than the one here.

| Provider | Where to set its limit | Where the price here comes from |
|---|---|---|
| OpenRouter | [the key's settings](https://openrouter.ai/settings/keys) | its own list, read with your key |
| OpenAI | [limits](https://platform.openai.com/settings/organization/limits) | the list that came with the installed Pi |
| Google (Gemini) | [spend](https://aistudio.google.com/spend) | the list that came with the installed Pi |
| Anthropic (Claude) | [spend limits](https://platform.claude.com/spending/spend-limits) | the list that came with the installed Pi |

- The page fills in the price from a list; compare it with the provider's own page and confirm it. If the list rises later, the higher price counts until you confirm it. The test of the model makes one short paid call.
- The limits are for a day and a week, in dollars, for all creatures with this model together. A day begins at midnight in the time zone of the observatory's machine, a week on Monday.
- It stops a little before the limit. Each call first sets aside the most it can cost: all its text at the highest price, and the longest answer it may give. One that might not fit is not started. With $2 a day and a model at $2 per million tokens read and $10 per million written, about $1.70 can be used. The dearer the model, the more is left over, and a limit under one longest answer is refused with the amount it needs.
- The last wake of a life gets money that is kept for it, at most a quarter of the day's limit.
- An answer that broke off counts with all that was set aside for it. The page names that part of today's sum. After two in a row that creature waits 10 minutes.
- A creature must have finished one wake with this version of its engine before it can get a paid model. Update the creatures' engines after the observatory, before you give them a model of OpenAI, Google or Anthropic.
- Text and the creature's own tools go to a paid model, but no search or code that runs at the provider, and nothing faster or stored for longer for more money. OpenAI's and Google's models get no pictures; Claude does.
- With a key on Google's free plan less is charged than is counted here.
- Creatures that share a model share its limits, and each can notice from what is left that someone else spends. If one shall not know that there are others, give it an entry of its own: add the same model once more.
- If this machine's clock is more than 5 minutes off, no paid call is made until it is right again.

**Claude with an API key.** There are two ways, and only one has a limit here.

- Under Models, as "Claude with an API key": the creature thinks with Claude Code as before, but its calls go through the observatory, which holds the key and counts the money. It works with a memory of at least 100,000 tokens, and stops a little earlier than other models, as its calls cannot be made shorter. A new version of Claude Code may send something that is not known here. Such a call is refused: the creature then stops, but does not overspend.
- Pasted into "Its mind" of one creature, as before: the creature holds the key itself, and nothing here can hold its spending. Set a limit at Anthropic.

To change from the second to the first, make a new key at Anthropic, add it under Models and give that model to the creature. Once a wake has ended with it, press "Disconnect" under "Its mind" and delete the old key at Anthropic.

**The count.** What was spent is kept in one file, `/var/lib/keeper-relay/spend.db`, in containers too (the folder is on the host). The backups of a creature's brain do not have it, so include it in the backup of the machine:

```
sudo sqlite3 /var/lib/keeper-relay/spend.db ".backup '/path/to/your/backup/spend.db'"
```

If the file is lost, the day and the week start again at $0, and an older copy knows nothing of what was spent since. If it cannot be read, no paid call is made; other models go on.

**Going back to a version without paid models.** That version removes the paid models from its list the first time it saves, and it no longer counts a server you gave a price. So, before you go back:

1. Give every creature with a paid model, or with a server that has a price, another model, and wait until its running wake is over.
2. Keep a copy: `sudo cp -a /etc/creature-models /root/creature-models.kept` (it has the keys in it).

After you have gone forward again, put the list and its keys back. Models you added meanwhile are lost by this. Then give the creatures their models again:

```
sudo systemctl stop keeper-helper keeper-relay
sudo cp -a /root/creature-models.kept/{models,keys}.json /etc/creature-models/
sudo systemctl start keeper-relay keeper-helper
```

**Keys.** A key is kept in `/etc/creature-models`, which only root and one small service, `keeper-relay`, can read. That service passes the creature's calls on and adds the key. The creature is never given it, only a token of its own that works nowhere else. The creature on the Pi itself has sudo, though, and could read the folder, and then spend with the key around every limit here: for a key that costs money, set a limit with the service that issued it. Creatures in containers can't.

The creature is told which model it thinks with, by the model's own name, at its first wake with such a model and at every change after that. The name you type on the Models page is only for you.

## Models for creatures on a paired computer

A creature that lives on a paired computer can be given any model saved in the house. Nothing has to be
set up on that computer, and no new port is opened: the calls use the port the boards already use
between the two (8443), over the certificates that were pinned when the computers were paired.

The way of one call:

1. The creature calls the relay of its own computer, with its own token, as every creature does.
2. That relay sees that the model is one of the house and hands the call to a small door beside it,
   which listens on that computer only. It puts the token of the house in the place of the creature's.
   The creature never sees that token.
3. The door sends it to the house, as that computer, by the key that never left it.
4. The door of the house accepts only a certificate the house signed for a computer that is still
   paired, and passes the call to the relay of the house with the name of that computer.
5. The relay of the house checks the token, the limit and the money as for a creature of its own, adds
   the key and calls the model.

What this means:

- **The key never leaves the house.** The paired computer keeps the model's name, its model id, how much
  text it holds and the way it is spoken to. No key, no price, no address.
- **Money and hours are counted in the house,** together with the creatures that live there. A limit
  that is used up stops a creature on a paired computer as it stops any other.
- **A token is bound to its computer.** The house answers a creature of a paired computer only through
  its door, and only when the call came from the computer that creature lives on. A token carried to
  another paired computer, or used inside the house's network, opens nothing.
- **Unpairing ends it at once,** and so does taking the model away or the end of the creature's life.
- **When the house can't be reached, the creature can't think.** It is told that its model cannot be
  reached right now, and tries again like after any other break.
- **Both computers need this version.** An older paired computer is refused with a sentence that says
  it has to be updated.
- The plan that is signed in on a paired computer itself still works as before, without the house.
- **Connections work the same way.** On the Connections page a creature of a paired computer is in the
  list of who may use one. Its computer makes it a token and tells the house only a mark the token is
  known by; its calls go to the house, which adds the secret, asks you first where that is set, and
  counts the uses. The secret never reaches the paired computer.

Known limits: a connection cannot be ticked on the birth page for a paired computer, only afterwards on the
Connections page; the creature is not listed under "used by" of the model; when you change a model's name
or size, a paired computer hears of it the next time the model is given to someone there; nothing of
this was tried between two real computers yet, only between two installations on one.
