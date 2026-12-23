# Accounts in one place

**Why.** Today an account is typed in again for each creature. An account made for creatures (mail, Reddit, YouTube,
Instagram) should be set up once and then given to one creature or several, and taken back, with one click.

## What it does

- **Settings → Accounts** (one page for the whole observatory) lists the accounts: service, username, note, who has it.
  Add, change (an empty secret field keeps the old secret), remove. The secret is never shown again and never leaves the
  helper except into the file of a creature that was given the account.
- **Who may use it:** a box per living creature of this machine. Ticked: the account is written into that creature's
  `accounts.json` with `by: "maker"`, as an account typed in today is. Unticked: taken out of it. A changed username or
  secret is written to all who have it. Its next wake lists it, as today; there is no new text for the creature.
- **Kinds to pick from:** Mail, Reddit, YouTube, Instagram, Mastodon, GitHub, Other. A kind fills in the service's name and
  shows one or two lines of help: what to type as the secret (for Mail an app password, and the IMAP and SMTP servers in the
  note), and that the account should be one made for creatures. No service is contacted, nothing is checked there.
- **Accounts creatures made themselves** are listed below, read-only, with the creature's name and without the secret.
  "Its accounts" of one creature stays, and says for a central one where it is changed.

## Rules

- Stored by the helper in `/etc/creature-accounts/accounts.json` (folder 0700, file 0600, root), written whole and
  renamed. In container mode the folder is a mount like `/etc/creature-models`. The web process, the relay and the creatures
  cannot read it. No secret in a response, an error, a log, `events.db` or an address.
- `(service, username)` is unique in the list. If a creature already has an account of that name that it made itself, giving
  is refused with a sentence, and nothing is overwritten.
- **Whom an account was given to is written in the root-only list**, as the creature and its life, so a new life in the
  same place never inherits it: set before its file is written, cleared when it is taken back. At a birth all that was
  given to that place is cleared, in whatever life; if that cannot be saved, the birth fails. Only they get a changed
  secret or name, and only they can hold up a change. A creature's own file never decides this: it can write there what it
  likes.
- What a creature really has is read from its file and shown beside it. An entry of that name which is not from this list
  is said as such, never shown as a tick. If a file cannot be read as a list, the page says so and nothing is written over it.
- **No creature can prevent that an account is taken back or removed.** If its file cannot be read or written, the account
  is no longer given or in the list all the same, and the page names the creature and says to change the password at the
  service. Removing takes it from everyone it was given to first.
- Taking an account back does not make a creature forget a password: the page says so and advises changing it at the service.
- A creature with the password can post in public with it, without asking. The page says this in one sentence above the
  boxes. No box is ticked by itself, not for a new account and not for a new creature.
- Creatures on other computers are listed as "not from here yet", as with models.

## Approaches

1. **Central list, copied into the creature's file (chosen).** Engines need no change; old ones work too.
2. A service that logs in for the creature and holds each post until a person agrees. Only this could enforce "ask first":
   whoever has the password can post. It needs a connection for each service of its own, some of which have none for
   this. Later, if wanted.
3. "Ask first" as a sentence to the creature. It would look like a safety and be none. Not built.

## Not in it

Checking a login, forwarding codes, signing up at a service, a new look of the page (comes with the redesign).
