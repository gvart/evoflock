# Evoflock on the desktop

The whole of Evoflock as an app, for Windows, Mac and Linux. At its first start it asks where your agents should live:

- **On this computer.** The app sets everything up. On a Mac, on Debian, Ubuntu and systems made from them it needs nothing else; elsewhere it needs Docker, see [below](#on-this-computer).
- **On another computer**, such as a Raspberry Pi or a server, that is always on. You type its address, your name and your
  password there, and the app puts Evoflock on it, see [below](#on-another-computer).
- **I already have agents somewhere.** You type the address that you open in the browser, and watch and steer them from here. Nothing is
  installed on this computer, and it needs no Docker.

Then it shows that observatory in a window of its own. The agents don't stop when the window is closed.

- **The window** shows the page that is packed with the app, and the house only gives it the data. So a new app has new pages at once, also when
  the house on another computer is still an older version. The app says that when it opens such a house, and offers to update it. A browser gets the
  page from the house, as before. Links to other sites open in your browser. It has one size, as a
  program does: no zoom by keys, menu or pinch. A whiteboard still zooms.
- **The picture in the system's bar** shows whether somebody is awake. An orange dot means that somebody wrote or needs you.
  A press of either mouse button opens one menu: what waits, who is awake, "Pause all" and the rest. The arrow keys, Return,
  Escape and the first letter of a line work in it. On a Mac it is made of the system's glass (`vibrancy`). On Linux it is a plain menu.
- **The edge of the screen.** With the window closed they look over the bottom edge. Press one to write to it. These are
  the same messages as in Talk.
- **A key for every program:** Alt and Space (Option and Space on a Mac) opens the chat. You can choose another one.
- **Links from [evoflock.com](https://evoflock.com):** "Open in Evoflock" on an agent's page (`evoflock://agents/@maker/agent`, or with `/v/3`), and two
  from its mixing table (`evoflock://mix/@maker/agent/@maker/agent`), open the app and show them. "New version" on a page of your own agent
  (`evoflock://version/@maker/agent`) opens the page where it is trained further. Nothing is brought in or started before you press the button.
- **Publishing on evoflock.com.** Agents are published, changed and taken off the site from here. The key for that stays in this app, locked with the keychain of the system,
  and never goes to the house where the agents live. evoflock.com asks you once for each computer.
- **This computer** (the desktop app's own settings, Ctrl , or ⌘ ,): start with the computer, what happens when you close the window, what to be told about, light or dark,
  and new versions, which it gets by itself. The observatory's own settings page can show and change them too.

## On this computer

| System | What has to be there first |
|---|---|
| Windows 10 or 11 | [Docker Desktop](https://www.docker.com/products/docker-desktop/), with Linux containers, which is how it comes. It sets up WSL 2 itself |
| macOS 13 or later, with 8 GB of memory | nothing. The app brings a small Linux of its own |
| An older or smaller Mac | [Docker Desktop](https://www.docker.com/products/docker-desktop/), [OrbStack](https://orbstack.dev) or [Colima](https://github.com/abiosoft/colima), also without `docker-buildx` |
| Debian, Ubuntu and systems made from them, 64-bit | nothing. The computer asks for your password, and Evoflock is installed on it |
| Another Linux | Docker as a service of the system (not rootless, not Podman), and you in the group `docker` |

**On a Mac** the agents live in a small Linux that the app fetches at the first start ([Lima](https://lima-vm.io) with Debian) and keeps in
`~/.evoflock`. It sees none of your folders, and only the page of the house leads out of it. It may use a quarter of the memory, from 3 to
8 GB. "Use Docker instead" at the first start puts the house into Docker. To remove the Linux with everybody in it, quit the app, then:
`LIMA_HOME=~/.evoflock/linux ~/.evoflock/lima-*/bin/limactl delete --force house && rm -rf ~/.evoflock`.

When the house runs on another computer, a second small Linux called `place` can hold agents of that house on this Mac. On Windows
and older Macs that is a second container, `evoflock-place`, with a volume of the same name.
The house reaches it on port 8444 of this Mac, over TLS and with the certificate from pairing; it has no page of its own.

**Without Docker on Linux** it runs as services of the system, and Podman, which comes along, keeps the agents apart from each other and from your
files. Only this computer can open the page, until you change that under "This computer". A newer app asks for your password again and brings the
house up to date. A house that was made with Docker stays there. To remove it with everybody in it:
`curl -fsSL https://evoflock.com/install.sh | bash -s -- --remove`.

Docker needs at least 2 GB of memory, better 4. The agents run on Linux only, and Docker brings that to Windows. If it
is missing, off or set up in another way, the app says so, and it starts Docker Desktop itself. The first start gets about
1 GB and takes some minutes.

**With Docker** all of it is one container and one volume. Inside, the house has a container runtime of its own with the agents in it, so
they are not among your other containers and see none of your files. The container is `--privileged`, which that needs: on
Windows and Mac it stays within Docker's own virtual machine, on Linux it is as if the observatory were installed there. Only this
computer can open the page, until you add another one.

- **It sleeps when the computer does**, and starts again with it. On a Mac and with Docker, "This computer" can stop and start it.
- **A newer app brings a newer house.** It is built beside the old one, then takes its place. What the agents are and know stays.
- **To remove one made with Docker, with everybody in it:** `docker rm -f evoflock && docker volume rm evoflock-house`. The only way back is a file you saved before under
  Settings, Backup: a new house can [start from it](../docs/reference.md#a-backup-and-moving-house). That is also how they move to another computer.
  Who has had a house since the app was called Wren has it in the volume `wren-house`.
- A model on this computer (Ollama, LM Studio) is found under `localhost`, as the page suggests. On Linux it has to listen on more than 127.0.0.1.
- There are no pictures of canvases there, and "Said vs did" sees what happens in the house, not on your computer.

## On another computer

It needs Debian, Ubuntu or Raspberry Pi OS, 64-bit, SSH, and a name there that may use `sudo`. The app copies its own files over and
runs [`deploy/from-app.sh`](../deploy/from-app.sh). The password is used once and not kept. The first time it shows the
computer's key and asks whether that is the right one, and it stops if the key is another one later. A key from your SSH agent or
`~/.ssh` works too, if it has no password of its own. To bring that Evoflock up to date, put it there again: who lives there stays.

**Add a computer** ("This computer", or App settings > Environments) puts only a part of Evoflock there, which joins the open house: then agents
can live on it and you see all of them in one place. A house on this computer is opened to your network for it, on ports 8480 and
8443 or the next free ones. The other computer finds it by its address, so give this one a fixed address in your router.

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
| Windows 10 or later | `.exe` installer, one each for Intel/AMD and ARM | Windows |
| macOS | `.dmg`, one each for Apple chips and Intel. A signed release also has a `.zip`, from which the app updates itself | a Mac |
| Linux | `.deb` and `.AppImage`, for x64 and arm64 | Linux |

You need none of these computers: the **Desktop app** workflow in GitHub Actions packs all three at every change here and
starts each one. The installers are at the bottom of its run, under Artifacts, for two weeks.

Without the keys for it they are not signed: Windows says "Windows protected your PC" (press More info, then Run anyway), and a
Mac that it can't check the app (System Settings, Privacy & Security, Open Anyway).
[How a release is made and signed](../docs/releasing.md).

## Test it

```bash
npm test                          # the logic, without a window
npm run typecheck
(cd ../keeper && npm ci)          # once, for the next one
npm run test:app                  # the real app with a real observatory and made-up creatures; needs a display
APP=dist/linux-unpacked/evoflock-desktop npm run test:packed    # what was packed
HOUSE=system APP=... npm run test:packed    # the same without Docker
HOUSE=linux APP=... npm run test:packed    # the same on a Mac, in a Linux of the app's own
HOUSE=1 EVOFLOCK_WAY=docker APP=... npm run test:packed    # also makes a house on this computer: only on a machine for tests
APP=dist/Evoflock-0.1.0-linux-x86_64.AppImage NEW=dist-new npm run test:update   # it updates itself; dist-new: packed with a higher version
```

Without a display, put `xvfb-run -a` in front of the last three.

## How it is built

| File | What it does |
|---|---|
| `src/main.ts` | windows, bar, key, menus, and the only calls the app's own pages may make |
| `src/house.ts` | looks at the observatory every 20 seconds; "Pause all" and who it paused |
| `src/observatory.ts` | the observatory's addresses, read with the login of the page |
| `src/here.ts` | the house on this computer: finds Docker, builds, starts, updates and opens it |
| `src/linux.ts` | the house on a Mac without Docker, in a Linux of the app's own |
| `src/system.ts` | the house on this computer without Docker: installs it, updates it and lets others in |
| `src/other.ts` | puts Evoflock on another computer over SSH |
| `src/homes.ts` | both of them for the app, and `houses.json` with the keys to the houses it set up |
| `src/words.ts` | what is said: heading, what waits, what is new, whose heads show |
| `src/updates.ts` | whether GitHub has a newer version, and putting it in |
| `release.config.mjs` | how a release is packed and signed |
| `src/settings.ts` | the app's settings, in `app.json` in its own folder |
| `ui/` | its own pages: panel, edge, settings, address. Plain HTML, CSS and JS |

Electron runs the TypeScript as it is, so there is no build step, as in the rest of the repository.

**The page from the network gets only the choices about the app.** It runs in a sandbox, without Node and without the bridge
that the app's own pages have. It can't lead the window to another address, and every call is checked for who made it: no
frame in the page, so no canvas, and no other address of the observatory is answered.

### The window on a Mac

On a Mac no window has a title bar (`TOP` in `src/main.ts`). The three buttons stand in the page, 20 px from its corner, and the
page leaves room for them: `window.wrenApp.mac` puts the class `mac` on it, `onFullScreen(fn)` says when the buttons are gone, and
the rules stand at the end of `keeper/public/shell.css` (for the app's own pages in `ui/ui.css`). The window is dragged by its top
edge; what can be pressed there is taken out of that. Behind the side menu is the computer's glass (`vibrancy`); it follows the
app's light or dark, so a page with another look of its own shows a plain menu. Windows and Linux keep the system's frame.

### For the observatory's page

In this app the page finds `window.wrenApp`; in a browser it is not there.

```js
const app = window.wrenApp
let s = await app.read()
// { prefs, canStart, keyWorks, here, version, platform: 'darwin' | 'win32' | 'linux', update }
s = await app.set({ onClose: 'sleep' })        // one or more of prefs; throws an Error in plain words when refused
const stop = app.onChange((s) => { ... })      // also when it was changed in the app's own settings
await app.lookForUpdate()                      // asks GitHub; onChange tells of it too
await app.addComputer()                        // opens the window that adds a computer to this house
await app.getUpdate()                          // the next step: gets the newer one, or starts the app again with it
await app.choosingKey(true)                    // lets go of the key while a new one is pressed; then set({ key }) or choosingKey(false)
await app.speech('state')                      // whether what is said can be written down; see below
await app.record('start')                      // records a voice in a hidden window of the app's own; also 'level', 'stop' and 'drop'
```

`record` is there because a page opened with http from another computer gets no microphone from any browser, and most houses
are such pages. The hidden window (`src/recorder.ts`, `ui/record.html`) may use the microphone and nothing else; the page only
gets the finished recording. It ends by itself after 30 minutes, and is thrown away when the page changes. macOS asks the person
the first time.

`speech` writes down what was said (`src/speech.ts`): `speech('state')`, `speech('bring')`, or `speech(sound)` with one channel of
16,000 numbers a second as a `Float32Array`, which gives its words. The model (Parakeet TDT 0.6B v3 by NVIDIA, CC BY 4.0) and the
program that runs it (sherpa-onnx, Apache 2.0) are no part of the app. They are fetched from GitHub and npm into the folder
`speech` of the app's data, by the hashes in `src/speech-parts.ts`; a fetch that broke off goes on where it was. It runs in a
process of its own that takes about 1 GB of memory and ends three minutes after it was last used.

| In `prefs` | Can be | |
|---|---|---|
| `startWithComputer` | true, false | does nothing where `canStart` is false: the app is not installed |
| `onClose` | `live`, `sleep` | they live on, or all pause until the window opens again |
| `onNap` | `wait`, `awake` | only where `here`: the observatory runs on this computer |
| `edge` | true, false | they look over the edge of the screen |
| `tellAsks`, `tellDone`, `tellWrote`, `tellNeeds`, `tellDrew` | true, false | needs a yes or an answer, a job is done, wrote, something is wrong, a new picture |
| `key` | such as `Alt+Space`, or empty | `ui/settings.js` shows how to read one from the keyboard. `keyWorks` is false when another program has it |
| `theme` | `dark`, `light`, `system` | of the app's own windows, dark at first; the page follows it until one is chosen there, so set both |
| `lookForUpdates` | true, false | once a day, and it gets a newer one by itself |

`update` is `{ state, version, url, at, installs, percent }`. `state`: `never`, `looking`, `none` (nothing is published for
this system), `newest`, `newer`, `fetching` (`percent` of it is here), `ready` (put in when the app quits, or at once by
`getUpdate`) or `failed`. Where `installs` is false the app can't put it in by itself: a link to `url` opens in the person's
browser.

## Where it still says wren

The app was called Wren up to 0.2.0. These names stay, because apps and houses that are there depend on them:

- `wren-desktop`, the name in `package.json`: the folder with the app's settings, and the Linux package that a new version replaces.
- `io.github.gvart.wren`, the app's id: by it Windows and Mac know that a new version is the same app.
- `window.wrenApp`: a page and an app of different versions find each other by it.
- The volume `wren-house` of a house from then, and `format: "wren-genome"` in `.genome` files from then, which can still be read.

## What agents may use on this computer

Nothing, until the person opens it in "This computer". `src/doors.ts` keeps the list of open folders in `doors.json` beside the other settings and does the folder tools itself; it has no Electron in it. `src/doorway.ts` asks the house every few seconds what agents want done here, and answers. The rules:

- Only the system's folder dialog names a folder, in the main process. No page can, not the app's own and not the observatory's.
- A door belongs to the house it was opened for. Another house gets "that door is closed".
- Every path is resolved on this computer and must stay in the folder, also after links are followed. Names that begin with a dot don't exist for an agent.
- "Only read" and "Read and change" are checked here at every call, whatever the house says.
- Deleting and writing over go through the system's bin (`shell.trashItem`).
- Scripts and programs are never written, and nothing is renamed into one.
- The browser window (`src/agent-browser.ts`) has a session of its own in memory, and `src/browser-rules.ts` decides what it loads: only pages out on the internet. Every request passes there, also a page's own and each redirect. It saves no file and grants no permission.

- A program (`src/programs.ts`) is a tool server that the app starts from a command the person typed on the app's own settings page, without a shell, in a folder of its own. The house never learns the command, and only "which tools" and "use this tool" are passed to it. It runs with the person's rights: the yes before each use is what stands between a creature and what the tools can do.

`docs/reference.md`, "Folders on your own computer", has the rest. `test/programs.test.ts` starts a small tool server (`test/fixtures/tool-server.ts`). `test/doors.test.ts` tries to get out of a folder in every way we know; `test/browser-rules.test.ts` and `test/browser.it.ts` (a real Electron, with `npm run test:app`) do the same for the window; `keeper/test/doors.test.ts` runs the app's part against a real relay.

## Limits

- **Wayland (Linux):** a program can't place its own windows there, so the heads may show somewhere else, and the key works
  only where the desktop offers it. The app settings say when the key does not work.
- **GNOME** shows no pictures of programs in its bar without an extension. Start the app once more to get its window back.
- **Updating itself:** once a day it asks GitHub for the list of releases and sends nothing about you or them. It gets a newer
  one, checks it, and puts it in when you quit or press Restart now. That can be turned off. A `.deb` is only put in when you
  press the button, because the system then asks for your password. An unsigned Mac app and one that was unpacked
  instead of installed show a link.
  A release counts when it has a file named as `npm run pack` names it, such as `Evoflock-0.2.0-mac-arm64.dmg`.
