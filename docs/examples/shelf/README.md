# Shelf: an extension with a program, to copy

A reading list in three files. It connects to no service: it brings a small tool server of its own, `server.js`, which
Evoflock runs in a closed box (no network, only these files to read). From what the program answers the app draws:

- a **card** for every link like `https://shelf.example/book/tides` in a chat (`cards`);
- a **tile** on Home, "Reading now" (`widget`);
- a **panel** on a project's page, a board of the books by their state and a list (`panel`). How many there are in a
  part can stand among the numbers of the project's Overview;
- a **look**, one colour (`look`), which stays off until the person tries it under Extensions, Your app.

## Try it

1. Copy this folder and change `id`, `name` and `maker`. Put your own data into `books.json`, or let `server.js` make it.
2. In `keeper/`: `npm run check-extension -- <your folder> --run`. It checks the file, prints the right sha256 whenever
   `server.js` or `books.json` changed, then starts your program and asks it what a home would ask: its tools, every
   read, and the card of one link. It says what came back, and what a home would miss (a field that never comes, a
   tool that does not say that it only reads).
3. Push the folder to a public repository. In the app: Settings, Extensions, Find more, "From a repository", type
   `owner/name`. Read the sheet, "Add it". The tile comes to Home, paste a link into a chat for the card, open a
   project for the panel.
4. A newer version: push, then add `owner/name` again. Nothing changes in a home before that.

What a program must do is in the first lines of `server.js`. A tool that changes something is never asked by a read:
only a button of a card uses it, after the person's yes.
