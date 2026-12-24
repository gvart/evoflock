# Wren on the desktop

The observatory in a window of its own, for Windows, Mac and Linux. It looks at an observatory that already runs
somewhere (see [Install](../README.md#install)): the creatures do not live in this app.

- **The window** shows the observatory's own page. Links to other sites open in your browser.
- **The picture in the system's bar** shows whether somebody is awake. An orange dot means that somebody wrote or needs you.
  A press opens who is awake, what waits, and "Pause all". On Linux it is a plain menu.
- **The edge of the screen.** With the window closed they look over the bottom edge. Press one to write to it. These are
  the same messages as in Talk.
- **A key for every program:** Alt and Space (Option and Space on a Mac) opens the chat. You can choose another one.
- **App settings:** start with the computer, what happens when you close the window, what to be told about, light or dark.

## Run it from here

Node 24 or later:

```bash
npm ci
npm start
```

## Pack it

```bash
npm run pack        # installers for the system you are on, in dist/
```

| System | You get | Must be packed on |
|---|---|---|
| Windows 10 or later | `.exe` installer, for Intel/AMD and ARM in one | Windows |
| macOS | `.dmg` and `.zip`, one each for Apple chips and Intel | a Mac |
| Linux | `.deb` and `.AppImage`, for x64 and arm64 | Linux |

You need none of these computers: the **Desktop app** workflow in GitHub Actions packs all three at every change here and
starts each one. The installers are at the bottom of its run, under Artifacts, for two weeks.

**They are not signed yet.** Windows then says "Windows protected your PC": press More info, then Run anyway. A Mac says that
it can't check the app: open System Settings, Privacy & Security, and press Open Anyway. To sign, you need an Apple
Developer account and a Windows code signing certificate; electron-builder takes both from the environment.

## Test it

```bash
npm test                          # the logic, without a window
npm run typecheck
(cd ../keeper && npm ci)          # once, for the next one
npm run test:app                  # the real app with a real observatory and made-up creatures; needs a display
APP=dist/linux-unpacked/wren-desktop npm run test:packed    # what was packed
```

Without a display, put `xvfb-run -a` in front of the last two.

## How it is built

| File | What it does |
|---|---|
| `src/main.ts` | windows, bar, key, menus, and the only calls the app's own pages may make |
| `src/house.ts` | looks at the observatory every 20 seconds; "Pause all" and who it paused |
| `src/observatory.ts` | the observatory's addresses, read with the login of the page |
| `src/words.ts` | what is said: heading, what waits, what is new, whose heads show |
| `src/settings.ts` | the app's settings, in `app.json` in its own folder |
| `ui/` | its own pages: panel, edge, settings, address. Plain HTML, CSS and JS |

Electron runs the TypeScript as it is, so there is no build step, as in the rest of the repository.

**The page from the network gets nothing of the app.** It runs in a sandbox, without Node and without the bridge that the
app's own pages have. It can't lead the window to another address, and every call is checked for who made it.

## Limits

- **Wayland (Linux):** a program can't place its own windows there, so the heads may show somewhere else, and the key works
  only where the desktop offers it. The app settings say when the key does not work.
- **GNOME** shows no pictures of programs in its bar without an extension. Start the app once more to get its window back.
- **It does not update itself.** That needs signed releases.
