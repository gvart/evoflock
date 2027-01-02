# Morning round: an extension to copy

A whole extension in two files. It connects to nothing and changes the app itself:

- `arrange` puts what waits and the projects first on Home;
- the screen **Morning** is made of the app's own parts: a list of what waits and a board of the work;
- the screen **Who is awake** is a page the extension wrote itself, `round.html`. It runs in a closed frame without
  network and asks to see the agents (`"rights": ["agents"]`); the person says yes on the screen.

## Try it

1. Copy this folder and change `id`, `name` and `maker`.
2. In `keeper/`, run `npm run check-extension -- <your folder>`. It says what is wrong in sentences, or what the
   extension reaches and changes. After every change to `round.html` it prints the new sha256 to paste into `frame.files`.
3. In the app: Settings, Extensions, Your app, "Add from a file". Choose `evoflock-extension.json` and `round.html`
   together. It is tried for 30 seconds; "Keep it" keeps it on every device, and "Remove" takes all of it away.

To share it, push the folder to a public repository: another person types `owner/name` under Extensions, Find more.
From a repository a home takes the arrangement and the screen Morning; the page `round.html` comes only with a file
added by hand.

`docs/extensions.md` is the whole format; its part "Your first extension" walks through this one.
