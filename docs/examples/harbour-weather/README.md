# Harbour weather: an extension for a service with a key, to copy

Wind at the harbours a person follows. The service has no sign-in, only a key that one copies from one's account there;
`weather.example` is a stand-in. Such an extension **reads and nothing else**: it brings no program and no tool.

- a **tile** on Home lists the harbours with their wind (`widget`);
- a **card** for a link like `https://weather.example/h/kiel`, with a button that gives an agent a job and one that opens
  the page (`cards`).

## The key

```json
"connect": { "sign": "key", "base": "https://api.weather.example/v1", "how": "header", "header": "X-Api-Key",
             "hint": "Under Account, API keys, at weather.example." },
"reaches": ["api.weather.example"]
```

- `base` is where every read goes; its host stands in `reaches`. `how` is `"header"` with the header's name, or
  `"bearer"` for `Authorization: Bearer <key>`.
- `hint` is one line that tells the person where to find a key. It stands in the form where the key is typed.
- In a home, the extension's row under "From a repository" says that it needs a key, with "Type the key". Until then
  nothing is read and nothing shows.

## Reads

```json
"now": { "get": "/harbours/now", "items": "harbours", "pick": { "title": "name", "value": "wind", "link": "link" }, "every": "15m" },
"one": { "get": "/harbours/{id}", "pick": { "title": "name", "value": "wind", "state": "warning" } }
```

- `get` is a path below `base`. The home asks it with `GET` and the key, and never another address: an answer that
  sends on elsewhere is an error.
- `{id}` comes from the card's link: `"link": "https://weather.example/h/{id}"`.
- A button may have a `job` or `open`. One with a `tool` is refused by the check, since nothing can be changed with a key.

## Try it without the service

`answers.json` says what the service would answer at each path, written as the read writes it (`"/harbours/{id}"`) or
as it is asked (`"/harbours/kiel"`):

```
npm run check-extension -- docs/examples/harbour-weather --run
```

It fills the tile and the card from those answers and says what each button would do.
