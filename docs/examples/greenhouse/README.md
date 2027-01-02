# Greenhouse: an extension with a choice, to copy

Plants that stand in houses. Like `../errands/` it brings no program and works with a tool server that a person signs in
to; `greenhouse.example` is a stand-in. What it adds to Errands is the question a service with several accounts, teams
or places needs: **which one?** A person answers it once, and everything else reads only that one.

- `choose` asks "Which one?" on the connection's page, with the houses the service itself names;
- a **tile** on Home counts the plants of that house by their state (`widget`);
- a **board** on a project's page has a column per bed (`panel`);
- a **card** for a link like `https://greenhouse.example/p/4`, with "Water it" only while the plant is thirsty (`cards`).

## The choice

```json
"choose": { "house": { "name": "House", "per": "connection", "read": "houses", "value": "id", "show": "title" } },
"reads": {
  "houses": { "tool": "list_houses", "items": "houses", "pick": { "id": "id", "title": "name" } },
  "plants": { "tool": "list_plants", "input": { "house": "{house}" }, "items": "plants", "pick": { … }, "every": "15m" }
}
```

- The name of the choice (`house`) is what other reads write in braces: `{house}`.
- `read` is the read that lists what can be chosen. `value` and `show` are two fields it picks: `value` is what goes
  into `{house}`, `show` is what the person reads.
- Only what the service names can be chosen. Where it names one, nobody is asked.
- Until the person chose, no read that wants `{house}` is asked: no tile, an empty strip that asks for the choice.
- `"per": "project"` asks on each project's page instead, and keeps one answer per project.

## A count and a board

`"show": "count"` and `"show": "board"` both need `"by"`: the field whose values are counted ("1 thirsty, 2 fine") or
become the columns. The read must pick that field.

## Try it without the service

`answers.json` says what each tool would answer, as in Errands. In `keeper/`:

    npm run check-extension -- ../docs/examples/greenhouse --run

The try takes the first house the service names in place of the person's choice, and says what the tile and the board
would show from the answers, which card a link becomes, and what each button would do.

## In a home

Push the folder to a public repository and add it under Extensions, Find more. Before or after that, the person
connects the tool server itself under Extensions, Services ("Tool server (MCP)", by signing in) at exactly the address in
`connect.at`: the extension works with that connection and has none of its own.
