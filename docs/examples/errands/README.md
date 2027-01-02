# Errands: an extension for a service you sign in to, to copy

A to-do list in one file. It brings no program: it works with a tool server that a person signs in to, at the address
under `connect.at`. `errands.example` is a stand-in, so put your own service there and under `reaches`. From what the
service answers the app draws:

- a **card** for every link like `https://errands.example/e/7` in a chat, with three buttons (`cards`);
- a **tile** on Home that counts the errands by their state (`widget`);
- the person's **own errands** on the connection's page right after the sign-in, with a sentence to try (`first`).

## The three kinds of button

```json
{ "name": "Done", "tool": "finish_errand", "input": { "id": "{id}" }, "if": "open" },
{ "name": "Give to an agent", "job": "Do the errand “{title}”: {link}" },
{ "name": "Open in Errands", "open": "{link}" }
```

- `tool` changes something at the service. The app asks first under the card ("Done at Errands, in your name?"), and
  the home fills `input` itself from what the service says at that moment. It is done once, in the person's own name.
- `job` writes a sentence into the chat box. The person reads it and sends it; nothing starts by the press alone.
- `open` opens an https address.
- `if` names a field the card's read picks: the button is there only while that field says yes or holds something.
  Here the service answers `"open": true` for an errand that is not done, so "Done" goes away once it is.

What is in braces comes from the link (`{id}`), is the link itself (`{link}`), or is a field the card's read picks.

## Try it without the service

`answers.json` says what each tool would answer: `{ "<tool>": <its answer>, "changes": ["<tools that change>"] }`.
In `keeper/`: `npm run check-extension -- <your folder> --run` then asks those answers what a home would ask the
service. It shows what every read gets, fills the card of one link, and says for each button whether it shows and
what it would do. No tool is used and nothing outside your computer is asked. Write the answers as your real tools
give them: the check cannot know whether the real ones say that they only read.

## Try it for real

1. Your tool server must say which tools only read (`"annotations": { "readOnlyHint": true }` in `tools/list`): a home
   asks only those by itself. A tool that changes something is used only by a button, after the yes.
2. Push the folder to a public repository. In the app: Settings, Extensions, Find more, "From a repository", type
   `owner/name`, read the sheet, "Add it". Then connect the tool server at the same address by signing in.
3. Paste a link into a chat for the card. When the service is silent, the card and the tile say why and what to do
   (docs/extensions.md, "When a service is silent").
