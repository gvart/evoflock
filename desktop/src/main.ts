// The desktop app: a window on the observatory, the picture in the system's bar, the edge of the screen with the one
// chat, and the key for every program. It holds no data of the creatures: all of it comes from the observatory.
import { Waits } from './way-back.ts'
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, nativeTheme, net as internet, Notification, powerMonitor, powerSaveBlocker, safeStorage, screen, session, shell, Tray, type BrowserWindowConstructorOptions, type IpcMainInvokeEvent, type MenuItemConstructorOptions, type Session } from 'electron'
import { readFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { forBrowser, onThisComputer, originFrom, placeFromLink, sameOrigin, whoIn } from './address.ts'
import { canStartWithComputer, startedByComputer, startStill, startWithComputer } from './autostart.ts'
import { AgentBrowser, browserChanges, browserWhat } from './agent-browser.ts'
import { Doors, whyNot } from './doors.ts'
import { Doorway } from './doorway.ts'
import { Homes, type Join } from './homes.ts'
import { House } from './house.ts'
import { Observatory, type Creature } from './observatory.ts'
import { aheadKey, isOlder, serveOwnPages, versionOf } from './pages.ts'
import { SelfUpdate, type OldHouse, type UpdateStep } from './self-update.ts'
import { Recorder } from './recorder.ts'
import { Programs, whyNotCommand } from './programs.ts'
import { Publish } from './publish.ts'
import { Speech } from './speech.ts'
import { checkPrefs, prefsOf, Settings, type Prefs } from './settings.ts'
import { canInstall, compare, Installer, lookForUpdate, NOT_LOOKED, type Update } from './updates.ts'
import { OnTheWay } from './on-the-way.ts'
import { allPaused, askPlace, creaturesOf, heading, heads, stillSo, together, waiting, type Notice } from './words.ts'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const UI = pathToFileURL(join(ROOT, 'ui')).href + '/'
const MAC = process.platform === 'darwin'
/** written into package.json by release.config.mjs */
const SIGNED_FOR_MAC = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { signedForMac?: boolean }).signedForMac === true
const PRELOAD = join(ROOT, 'src', 'preload.cjs')
/** The Mac's has air around it, as all icons there. */
const ICON = join(ROOT, 'assets', MAC ? 'icon.png' : 'app.png')
/** What a house is made from: packed beside the app, or the repository itself. */
const SOURCE = app.isPackaged ? join(process.resourcesPath, 'house') : join(ROOT, '..')
/** the page of the window: the app's own, whatever version the house is */
const PAGES = join(SOURCE, 'keeper', 'public')
const MAX_TEXT = 4000

let settings: Settings, house: House, homes: Homes, net: Session, doors: Doors, doorway: Doorway, agentBrowser: AgentBrowser, programs: Programs, speech: Speech, publish: Publish
let main: BrowserWindow | null = null, panel: BrowserWindow | null = null, edge: BrowserWindow | null = null, prefs: BrowserWindow | null = null, joining: BrowserWindow | null = null
let tray: Tray | null = null
let quitting = false
/** nobody is paused at this end of the app: it was done already, or the app comes back at once */
let noPause = false
let keyWorks = true
/** a new key is being pressed: the old one must not open the chat */
let choosingKey = false
let update: Update = NOT_LOOKED
let panelHiddenAt = 0
let awakeBlock: number | null = null
/** where a link of the app leads, until the observatory shows it: it may have to be found or started first */
let wanted = ''
/** the chat on the edge: whether it is open, and with whom (null: the list of all) */
let chat: { open: boolean; id: string | null } = { open: false, id: null }

// ---------------------------------------------------------------- what the app's own pages are told
/** The choices about the app, for its own pages and for the observatory's. */
function choices() {
  const s = settings.now
  return { prefs: prefsOf(s), here: onThisComputer(s.origin), computer: computerName(), keyWorks, canStart: canStartWithComputer(), version: app.getVersion(), platform: process.platform, update }
}
function state() {
  const { look } = house
  const cs = creaturesOf(look), s = settings.now
  const h = heads(cs, chat.open ? chat.id : null)
  return {
    status: look.status, heading: heading(look), paused: allPaused(cs), creatures: cs, waiting: waiting(cs, s.away, asks(), signedOut()), heads: h.shown.map((c) => c.id), more: h.more, chat,
    ...choices(), origin: s.origin, speech: speech.state,
    // what agents may use on this computer, and what they did there lately
    doors: { browser: { on: !!doors.browser(s.origin), known: !!doors.browser(s.origin)?.connection, shown: agentBrowser.open }, programs: doors.of(s.origin).filter((d) => d.kind === 'program').map((d) => ({ id: d.id, name: d.name, command: d.command ?? '', known: d.connection !== null, state: programs.state(d.id) })), open: doors.of(s.origin).filter((d) => d.kind === 'folder').map((d) => ({ id: d.id, name: d.name, path: d.path, change: d.change, known: d.connection !== null })), used: doors.used(s.origin), trouble: doorway.trouble },
    others: homes.known(s.origin),
    opened: whoIn(wanted),
    old, home: { ...homes.here.state, there: homes.here.origin !== null, open: homes.isHere(s.origin), old: outdated, shared: homes.file.now.here?.shared ?? false, working: homes.here.working, way: homes.way }, other: homes.other,
    place: { ...homes.place.state, can: homes.canPlace, way: homes.placeWay, there: homes.file.now.place?.hash !== undefined, of: homes.file.now.place?.joined ?? null, working: homes.place.working },
  }
}
const asks = () => (house.look.status === 'ok' ? house.look.asks ?? [] : [])
const signedOut = () => (house.look.status === 'ok' ? house.look.signedOut ?? [] : [])
const isOwn = (w: BrowserWindow) => w.webContents.getURL().startsWith(UI)
let lastTray = '', lastChoices = ''
let wasAway = false
function changed(): void {
  if (!app.isReady() || !house || quitting) return // while quitting, no window may come back
  const s = state()
  for (const w of [main, panel, edge, prefs, joining]) if (w && !w.isDestroyed() && isOwn(w)) w.webContents.send('state', s)
  const c = choices(), key = JSON.stringify(c)
  if (key !== lastChoices) { lastChoices = key; if (main && !isOwn(main)) main.webContents.send('evoflock-app', c) }
  // back after being away (or unlocked again): it may have come back as a newer version
  const ok = s.status === 'ok'
  if (ok && wasAway) void houseAhead(s.origin)
  wasAway = !ok && s.status !== 'none'
  drawTray(s)
  tidy()
  placeEdge()
  // the observatory is back: from the page that said it was gone to the real one
  if (main && isOwn(main) && (s.status === 'ok' || s.status === 'login') && main.webContents.getURL().endsWith('#gone')) openPage()
  // a computer that falls asleep while it is set up would stop in the middle
  const block = homes.here.working || homes.place.working || homes.other.working || (s.here && s.prefs.onNap === 'awake' && s.creatures.some((c) => c.awake))
  if (block && awakeBlock === null) awakeBlock = powerSaveBlocker.start('prevent-app-suspension')
  if (!block && awakeBlock !== null) { powerSaveBlocker.stop(awakeBlock); awakeBlock = null }
}

// ---------------------------------------------------------------- windows
const own = { preload: PRELOAD, contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false }
/** A window has one size, as a program does: no zoom by keys, menu or pinch. A size chosen in an older version was kept for
 *  the address, so it is taken back whenever a page opens. The whiteboard zooms by itself: it gets the wheel and the pinch. */
function oneSize(w: BrowserWindow): void {
  const wc = w.webContents
  wc.on('did-navigate', () => { wc.setZoomLevel(0) })
  wc.on('did-finish-load', () => { wc.setZoomLevel(0); wc.setVisualZoomLevelLimits(1, 1).catch(() => { /* the page is gone already */ }) })
}
/** On a Mac no window has a title bar: its three buttons stand in the page, which leaves room for them (.mac in its styles). */
const TOP: BrowserWindowConstructorOptions = MAC ? { titleBarStyle: 'hidden', trafficLightPosition: { x: 20, y: 20 } } : {}
const ground = () => (nativeTheme.shouldUseDarkColors ? '#0C0F14' : '#F7F6F2')
/** The app's own pages never go anywhere else. */
function ownPage(w: BrowserWindow, page: string, hash = ''): BrowserWindow {
  oneSize(w)
  w.webContents.on('will-navigate', (e) => e.preventDefault())
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  void w.loadFile(join(ROOT, 'ui', page), hash ? { hash } : {})
  return w
}
const ways = new Waits()
/** A sign-in that ends on this computer is waited for first, so that nothing has to be pasted. */
function toBrowser(url: string): void { const u = forBrowser(url); if (u) void ways.for(u, settings.now.origin).finally(() => shell.openExternal(u)) }

function makeMain(): BrowserWindow {
  const { bounds } = settings.now
  // a place on a screen that is no longer there is not used
  const onScreen = bounds && screen.getAllDisplays().some((d) => bounds.x < d.workArea.x + d.workArea.width - 80 && bounds.x + bounds.width > d.workArea.x + 80 && bounds.y >= d.workArea.y - 10 && bounds.y < d.workArea.y + d.workArea.height - 80)
  const w = new BrowserWindow({
    ...(onScreen ? bounds : { width: 1440, height: 900 }), minWidth: 390, minHeight: 560, show: false, title: 'Evoflock', autoHideMenuBar: true,
    // on a Mac the computer's own glass is behind the page, which shows it under its menu
    ...TOP, ...(MAC ? { vibrancy: 'sidebar' as const, backgroundColor: '#00000000' } : { backgroundColor: ground() }), icon: ICON,
    webPreferences: { ...own, session: net },
  })
  oneSize(w)
  ownPages = serveOwnPages(w.webContents, { dir: PAGES, origin: () => settings.now.origin })
  w.webContents.on('will-navigate', (e) => {
    if (sameOrigin(e.url, settings.now.origin)) return
    e.preventDefault()
    toBrowser(e.url)
  })
  w.webContents.on('will-redirect', (e) => { if (e.isMainFrame && !sameOrigin(e.url, settings.now.origin)) e.preventDefault() })
  // a sign-in or a price list opens in the person's own browser, where they are logged in
  w.webContents.setWindowOpenHandler(({ url }) => { toBrowser(url); return { action: 'deny' } })
  w.webContents.on('did-fail-load', (_e, code, _text, url, isMainFrame) => {
    const ABORTED = -3 // another page was asked for meanwhile
    if (!isMainFrame || code === ABORTED || url.startsWith(UI)) return
    // the one on this computer is started again, or brought up to date, and the page shows how far that is
    if (homes.isHere(settings.now.origin)) { void w.loadFile(join(ROOT, 'ui', 'connect.html'), { hash: 'here' }); void openHere() } else void w.loadFile(join(ROOT, 'ui', 'connect.html'), { hash: 'gone' })
  })
  const arrived = (_e: unknown, url: string) => { if (wanted && sameOrigin(url, settings.now.origin) && url.endsWith(wanted)) { wanted = ''; if (settings.now.opened) settings.set({ opened: null }) } }
  w.webContents.on('did-navigate', arrived)
  w.webContents.on('did-navigate-in-page', arrived)
  w.on('close', (e) => {
    settings.set({ bounds: w.getNormalBounds() })
    if (quitting) return
    e.preventDefault()
    w.hide()
    recorder.drop()
    if (settings.now.onClose === 'sleep') house.pauseAll(true).catch((err: Error) => tell('Not everybody could be paused', err.message, null))
    changed()
  })
  w.on('closed', () => { main = null })
  w.on('blur', () => { if (choosingKey) setKey() }) // the page may be gone before it says that it has a key
  w.webContents.on('did-start-navigation', (e) => { if (e.isMainFrame && !e.isSameDocument) recorder.drop() })
  if (MAC) for (const [what, full] of [['enter-full-screen', true], ['leave-full-screen', false]] as const) w.on(what as 'enter-full-screen', () => { if (!isOwn(w)) w.webContents.send('evoflock-full', full) })
  w.on('show', changed)
  return w
}
/** resolves once the window has the app's own page to show */
let ownPages: () => Promise<void> = async () => {}
/** Loads the observatory, at a place in it when one is given; without an address, the page that asks for it. */
function openPage(place = wanted): void {
  if (!main) return
  const turn = ++opening
  const { origin } = settings.now
  if (origin === null) void main.loadFile(join(ROOT, 'ui', 'connect.html'))
  // the pages of a house that is being brought up to date are those of its old version
  else if (outdated && !meanwhile && homes.isHere(origin)) { if (!isOwn(main)) void main.loadFile(join(ROOT, 'ui', 'connect.html'), { hash: 'here' }) }
  else if (place || !sameOrigin(main.webContents.getURL(), origin)) void openHouse(origin, place, turn)
}
/** the newest of what the window was asked to show: one that had to wait does not come after it */
let opening = 0
/** A house elsewhere that is older than this app: which one, and its version (null: older than 0.12.0, which says none). */
let old: OldHouse | null = null
const selfUpdate = new SelfUpdate({ observatory: (origin) => new Observatory(origin, fetcher), key: (origin) => homes.keyOf(origin), versionOf: (origin) => versionOf(origin, fetcher), isOlder })
/** Notes that a house is older, and asks it whether it can bring itself up to date: then no login to its computer is needed. */
function isOld(origin: string, version: string | null): void {
  // one that says no version is from before a house could do that
  old = { origin, version, self: version === null ? false : null, updating: false, error: null, step: null, since: null }
  if (version !== null) void selfUpdate.can(origin).then((self) => { if (old?.origin === origin && old.self === null) { old = { ...old, self }; changed() } })
}
/** The house fetches this app's version itself; the window waits and opens it when it is there. */
async function oldUpgrade(password?: string): Promise<void> {
  if (!old || old.updating) return
  const { origin } = old, version = app.getVersion(), self = old.self
  const mine = () => old?.origin === origin
  // said at once, so that the press is seen: asking can take a while on a small computer
  old = { ...old, updating: true, step: 'ask', since: Date.now(), error: null }
  changed()
  try {
    // the house lets only someone who is signed in to it start that: its own password, not the computer's
    if (self === 'login') {
      if (!password) throw new Error('Type the password of your house.')
      if (!await selfUpdate.signIn(origin, password)) throw new Error('That is not the password of your house.')
      const can = await selfUpdate.can(origin)
      if (!mine()) return
      if (can !== true) { old = { ...old!, self: false, updating: false, step: null, since: null }; return changed() }
      old = { ...old!, self: true }
    }
    await selfUpdate.start(origin, version)
  } catch (err) {
    if (mine()) { old = { ...old!, updating: false, step: null, since: null }; changed() }
    throw err
  }
  const at = (step: UpdateStep) => { if (mine() && old!.updating && old!.step !== step) { old = { ...old!, step }; changed() } }
  void selfUpdate.follow(origin, version, at).then((error) => {
    if (!mine()) return
    if (error) { old = { ...old!, updating: false, step: null, since: null, error }; return changed() }
    // a house that started anew may have forgotten who was signed in
    void (password ? selfUpdate.signIn(origin, password).catch(() => false) : Promise.resolve(false)).then(() => { if (mine()) old = null; openPage() })
  })
}
/** Opens the house. The page is the app's and may ask for what an older house does not know, so that is said first, until the person goes on. */
async function openHouse(origin: string, place: string, turn: number): Promise<void> {
  const mine = app.getVersion(), [version] = await Promise.all([homes.isHere(origin) ? mine : versionOf(origin, fetcher), ownPages()])
  if (!main || turn !== opening) return
  if (version !== undefined && isOlder(version, mine)) { if (old?.origin !== origin || !old.updating) isOld(origin, version) } else old = null
  void houseAhead(origin, version)
  if (old && (old.updating || settings.now.oldFine !== fineKey(old))) return showOld()
  main.loadURL(`${origin}/${place}`).catch(() => { /* did-fail-load shows why */ })
}
/** The house is newer than this app, for example brought up to date from another computer while this app was open. The app's
 *  own page still works with it, and misses what is new: said once, and the app looks for its own newer version at once. */
async function houseAhead(origin: string | null, known?: string | null): Promise<void> {
  if (origin === null) return
  const version = known !== undefined ? known : await versionOf(origin, fetcher)
  if (origin !== settings.now.origin) return
  const key = aheadKey(origin, version, app.getVersion(), settings.now.toldAhead)
  if (!key) return
  settings.set({ toldAhead: key })
  tell('Your Evoflock at home is newer than this app', `It runs ${version}, this app is ${app.getVersion()}. Everything works as before. Update the app to see what is new.`, () => { void lookNow().then(() => showPrefs()) })
  if (settings.now.lookForUpdates) void lookNow()
}
const fineKey = (o: { origin: string; version: string | null }) => [o.origin, o.version ?? '', app.getVersion()].join(' ')
function showOld(): void {
  if (!main || main.webContents.getURL().endsWith('connect.html#old')) return
  // from this page itself (an address was typed) only the part after # differs: that alone loads nothing, and the page would stay as it is
  if (main.webContents.getURL().split('#')[0]!.endsWith('/connect.html')) main.webContents.once('did-navigate-in-page', () => main?.webContents.reload())
  void main.loadFile(join(ROOT, 'ui', 'connect.html'), { hash: 'old' })
}
/** The page's way to it: a house on this computer is brought up to date by itself when the app starts. */
async function updateHouse(): Promise<void> {
  const { origin } = settings.now
  if (origin === null) return
  if (homes.isHere(origin)) return void openHere()
  const version = await versionOf(origin, fetcher)
  if (version === undefined) throw new Error('The house does not answer.')
  if (!isOlder(version, app.getVersion())) throw new Error('It has the version of this app already.')
  isOld(origin, version)
  showOld()
}
function showMain(place = wanted): void {
  main ??= makeMain()
  openPage(place)
  if (main.isMinimized()) main.restore()
  main.show()
  main.focus()
  panel?.hide()
  house.wokenByWindow().catch((err: Error) => tell('Not everybody goes on', err.message, null))
}
/** A link of the app that was pressed somewhere, on evoflock.com for example. */
function followLink(link: string | undefined): void {
  const place = link === undefined ? null : placeFromLink(link)
  if (place) { wanted = place; if (house) keepOpened() }
  if (house) { changed(); showMain() }
}
/** Before there is a house, what was opened outlives the app: getting Docker can mean to start the computer anew. */
function keepOpened(): void { if (wanted && settings.now.origin === null) settings.set({ opened: wanted }) }
const linkIn = (argv: string[]) => argv.find((a) => /^evoflock:/i.test(a))
/** The house on this computer is from an older version than this app, and is not up to date yet. */
let outdated = false
/** The person goes on in the old one until then. */
let meanwhile = false
/** The house on this computer: starts it, or brings it up to date, and opens it. */
async function openHere(way?: 'docker'): Promise<boolean> {
  if (!outdated && homes.isHere(settings.now.origin) && await homes.here.isOld().catch(() => false)) { outdated = true; meanwhile = false; openPage() }
  const ok = await homes.hereUp(way), { origin } = homes.here
  if (!ok || !origin) return false
  const was = outdated
  outdated = meanwhile = false
  goTo(origin)
  await house.refresh()
  // a page that is open is loaded again once the app has come in: see `entered`. One of the old version is, also without that
  if (main && isOwn(main)) openPage()
  else if (main && was && sameOrigin(main.webContents.getURL(), origin)) main.webContents.reload()
  return true
}
function computerName(): string { return hostname().replace(/\.(local|lan|home)$/i, '').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim().slice(0, 30) || 'this computer' }
function goTo(origin: string): void {
  if (origin === settings.now.origin) return
  settings.set({ origin, away: [], pausedHere: [], pausedByClose: false })
  house.open()
}
function showJoin(): void {
  if (!joining) {
    homes.clear()
    joining = ownPage(new BrowserWindow({ width: 620, height: 760, minWidth: 420, minHeight: 480, title: 'Add a computer', autoHideMenuBar: true, ...TOP, backgroundColor: ground(), icon: ICON, webPreferences: own }), 'connect.html', 'join')
    joining.on('closed', () => { joining = null; if (homes.other.ask) homes.trust(false) })
  }
  joining.show()
}
/** Its home without `where`; the old look and the new one both have these addresses. */
const placeOf = (id: string, where = '') => (id ? `#/c/${id}${where && `/${where}`}` : '#/')

function showPrefs(): void {
  if (!prefs) {
    prefs = ownPage(new BrowserWindow({ width: 980, height: 900, minWidth: 420, minHeight: 480, title: 'This computer', autoHideMenuBar: true, ...TOP, backgroundColor: ground(), icon: ICON, webPreferences: own }), 'settings.html')
    prefs.on('closed', () => { prefs = null; setKey() }) // a key that was being chosen works again
  }
  prefs.show()
  panel?.hide()
}

/** The menu under the picture in the bar, the same for both buttons of the mouse. A window of our own: the system's menu takes
 *  no colours and cuts a long warning off. On a Mac it is made of the computer's glass, which brings its corners and shadow. */
function togglePanel(): void {
  if (panel?.isVisible()) { panel.hide(); return }
  // the press on the picture took the focus from the panel, which closed it: that press means "close"
  if (Date.now() - panelHiddenAt < 250) return
  if (!panel) {
    panel = ownPage(new BrowserWindow({
      width: 348, height: 420, show: false, frame: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, title: 'Evoflock', webPreferences: own,
      ...(MAC ? { vibrancy: 'menu' as const, visualEffectState: 'active' as const, backgroundColor: '#00000000' } : { transparent: true }),
    }), 'panel.html')
    panel.on('blur', () => panel?.hide())
    panel.on('hide', () => { panelHiddenAt = Date.now() })
  }
  placePanel()
  panel.show()
  void house.refresh()
}
/** Under the picture, or above it where the bar is at the bottom; never taller than the screen. */
function placePanel(tall?: number): void {
  if (!panel || !tray) return
  const at = tray.getBounds(), { workArea: a } = screen.getDisplayMatching(at)
  const { width: w, height: was } = panel.getBounds()
  const h = Math.min(Math.ceil(tall ?? was), 760, a.height - 8)
  const x = Math.round(Math.min(Math.max(at.x + at.width / 2 - w / 2, a.x + 8), a.x + a.width - w - 8))
  const below = at.y < a.y + a.height / 2
  panel.setBounds({ x, y: Math.round(below ? Math.max(at.y + at.height + 4, a.y + 4) : Math.min(at.y - h - 4, a.y + a.height - h - 4)), width: w, height: h })
}
type BodyOf = (c: { id: string; awake: boolean } & Creature['body']) => string
let bodyOf: Promise<BodyOf | null> | null = null
/** An agent's body as the pages draw it, for a picture in the menu; '' when there is none, and the menu draws a plain one. */
async function bodyPicture(id: string): Promise<string> {
  bodyOf ??= import(pathToFileURL(join(PAGES, 'lib', 'creature.js')).href).then((m: { bodyOf: BodyOf }) => m.bodyOf, () => null)
  const draw = await bodyOf, c = creaturesOf(house.look).find((x) => x.id === id)
  try { return draw && c ? `data:image/svg+xml,${encodeURIComponent(draw({ id, awake: c.awake, ...c.body }))}` : '' } catch { return '' }
}

// ---------------------------------------------------------------- the edge of the screen: the one chat, without the window
const HEAD = 58, CHAT = { width: 404, height: 616 }
function placeEdge(): void {
  const look = house.look
  const n = creaturesOf(look).length
  const wanted = look.status === 'ok' && n > 0 && (chat.open || (settings.now.edge && !main?.isVisible()))
  if (!wanted) { if (edge?.isVisible()) edge.hide(); return }
  if (!edge) {
    edge = ownPage(new BrowserWindow({ ...CHAT, show: false, frame: false, transparent: true, hasShadow: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, title: 'Write to someone', webPreferences: own }), 'edge.html')
    edge.setVisibleOnAllWorkspaces(true, { skipTransformProcessType: true })
    edge.on('closed', () => { edge = null })
  }
  const h = heads(creaturesOf(look), null)
  // only as big as what is drawn: around it the programs below get the presses
  const size = chat.open ? CHAT : { width: (h.shown.length + (h.more ? 1 : 0)) * HEAD + 16, height: 52 }
  const a = screen.getPrimaryDisplay().workArea
  const bounds = { x: a.x + a.width - size.width - 24, y: a.y + a.height - size.height, ...size }
  const is = edge.getBounds()
  if (Object.entries(bounds).some(([k, v]) => is[k as keyof typeof is] !== v)) edge.setBounds(bounds)
  if (!edge.isVisible()) edge.showInactive()
}
function openChat(id: string | null): void {
  chat = { open: true, id: id ?? chat.id ?? heads(creaturesOf(house.look), null).shown[0]?.id ?? null }
  if (creaturesOf(house.look).length === 0) { chat.open = false; showMain(); return } // nobody to write to: the window says why
  changed()
  edge?.show()
  edge?.focus()
}
function closeChat(): void { chat = { ...chat, open: false }; edge?.blur(); changed() }
const toggleChat = () => (chat.open && edge?.isFocused() ? closeChat() : openChat(null))

function setKey(): void {
  choosingKey = false
  globalShortcut.unregisterAll()
  const { key } = settings.now
  try { keyWorks = key === '' || globalShortcut.register(key, toggleChat) } catch { keyWorks = false }
  changed()
}

// ---------------------------------------------------------------- the picture in the system's bar
type State = ReturnType<typeof state>
/** Only Linux: there the system draws the menu itself. */
/** The address at which the page shows the app as it is without extensions, in that window (keeper/public/lib/own-look.js). */
const PLAIN = '#/plain'
function trayMenu(s: State): Menu {
  const items: MenuItemConstructorOptions[] = [
    { label: s.heading, enabled: false },
    ...s.creatures.slice(0, 12).map((c) => ({ label: `${c.name}: ${c.line}`, click: () => showMain(placeOf(c.id)) })),
    ...(s.creatures.length > 12 ? [{ label: `${s.creatures.length - 12} more`, click: () => showMain('#/all') }] : []),
    ...(s.waiting.length ? [{ type: 'separator' as const }, ...s.waiting.slice(0, 5).map((w) => ({ label: `${w.name} ${w.key.startsWith('ask ') ? 'asks' : 'needs you'}: ${w.text.length > 60 ? `${w.text.slice(0, 59)}…` : w.text}`, click: () => look(w.key) }))] : []),
    { type: 'separator' },
    ...(s.creatures.length ? [
      { label: s.paused ? 'Go on, all' : 'Pause all', click: () => void pauseOrGo().catch((err: Error) => tell('That did not work for everybody', err.message, null)) },
      { label: 'Write to someone', ...(s.prefs.key && keyWorks ? { accelerator: s.prefs.key, registerAccelerator: false } : {}), click: () => openChat(null) },
    ] : []),
    { label: 'Open Evoflock', click: () => showMain() },
    { label: 'Open without extensions', click: () => showMain(PLAIN) },
    { label: 'This computer', click: showPrefs },
    { type: 'separator' },
    { label: 'Quit Evoflock', click: () => app.quit() },
  ]
  return Menu.buildFromTemplate(items)
}
function drawTray(s: State): void {
  if (!tray) return
  const picture = `tray-${s.creatures.some((c) => c.awake) ? 'awake' : 'asleep'}${s.waiting.length || s.creatures.some((c) => c.unread) ? '-dot' : ''}.png`
  const key = JSON.stringify([picture, s.heading, s.waiting, s.prefs.key, keyWorks, s.creatures.map((c) => [c.id, c.name, c.line])])
  if (key === lastTray) return // a menu that is open would close when it is set again
  lastTray = key
  tray.setImage(nativeImage.createFromPath(join(ROOT, 'assets', picture)))
  const waits = s.waiting.length
  tray.setToolTip(`Evoflock: ${s.heading}${waits ? `, ${waits} ${waits === 1 ? 'thing waits' : 'things wait'} for you` : ''}`)
  // on Linux the system shows the menu itself, and a press on the picture is not told
  if (process.platform === 'linux') tray.setContextMenu(trayMenu(s))
}
const pauseOrGo = () => (house.paused ? house.resumeAll() : house.pauseAll())
/** Shows what waits, and puts it away where that is allowed. */
function look(key: string): void {
  if (key === 'all') return showMain('#/work')
  const w = waiting(creaturesOf(house.look), settings.now.away, asks(), signedOut()).find((x) => x.key === key)
  if (!w) return
  if (w.canPutAway) settings.set({ away: [...settings.now.away, w.key] })
  // an ended sign-in is mended on the page of its connection
  showMain(w.key.startsWith('sign ') ? `#/connections/${w.key.slice(5)}` : w.key.startsWith('ask ') ? askPlace(w.key.slice(4)) : placeOf(w.id))
  changed()
}

// ---------------------------------------------------------------- telling
/** by what they tell of */
const open = new Map<string, Notification>()
const shown = new Set<Notification>() // kept, or a press on one that was cleaned up does nothing
function tell(title: string, body: string, press: (() => void) | null, stays = false, key = ''): void {
  if (!Notification.isSupported()) return
  const n = new Notification({ title, body: body.length > 240 ? `${body.slice(0, 239)}…` : body, icon: ICON, ...(stays ? { timeoutType: 'never' as const } : {}) })
  const gone = () => { shown.delete(n); if (open.get(key) === n) open.delete(key) }
  shown.add(n)
  // the newest of one takes the place of the one before
  if (key) { open.get(key)?.close(); open.set(key, n) }
  n.on('click', () => { gone(); (press ?? showMain)() })
  n.on('close', gone)
  n.show()
}
const TELLS = { wrote: 'tellWrote', needs: 'tellNeeds', asks: 'tellAsks', done: 'tellDone', drew: 'tellDrew' } as const
function news(l: Notice[]): void {
  // what is on the screen in front of the person need not be told
  if (main?.isFocused()) return
  for (const n of together(l.filter((x) => settings.now[TELLS[x.kind]] && !(x.kind === 'wrote' && chat.open && chat.id === x.id && edge?.isFocused())))) tell(n.title, n.body, n.kind === 'wrote' && n.id ? () => openChat(n.id) : () => showMain(n.to ?? (n.job !== undefined ? `#/jobs/${n.job}` : placeOf(n.id, n.kind === 'drew' ? 'canvas' : ''))), n.kind === 'asks', n.key)
}
/** Takes away what was answered or read meanwhile, here or on another device. */
function tidy(): void { const so = new Set(stillSo(house.look, [...open.keys()])); for (const [k, n] of open) if (!so.has(k)) n.close() }

// ---------------------------------------------------------------- newer versions
const DAY = 86_400_000
let looking: Promise<Update> | null = null
let installer: Installer | null = null
const isNow = (u: Partial<Update>): void => { update = { ...update, ...u }; changed() }
/** Looks for a newer one; where that was chosen, it is fetched too, which goes on after this has answered. */
function lookNow(): Promise<Update> {
  if (update.state === 'fetching' || update.state === 'ready') return Promise.resolve(update)
  return (looking ??= (async () => {
    isNow({ state: 'looking' })
    const installs = canInstall({ packaged: app.isPackaged, platform: process.platform, signedForMac: SIGNED_FOR_MAC, resources: process.resourcesPath, env: process.env })
    isNow(await lookForUpdate({ fetch: (url, init) => internet.fetch(url, init), version: app.getVersion(), platform: process.platform, now: Date.now(), installs }))
    if (settings.now.lookForUpdates) void fetchUpdate()
    return update
  })().finally(() => { looking = null }))
}
/** When it can't be fetched or put in, the person still gets the link to it. */
function notInstalled(err: Error): void {
  console.error('update:', err.message)
  quitting = noPause = false
  if (update.state === 'fetching' || update.state === 'ready') isNow({ state: 'newer', installs: false, percent: null })
}
async function fetchUpdate(): Promise<void> {
  if (update.state !== 'newer' || !update.installs) return
  isNow({ state: 'fetching', percent: 0 })
  const fetching = () => update.state === 'fetching' // false once something went wrong
  try {
    if (!installer) {
      const { default: updater } = await import('electron-updater')
      installer = new Installer(updater.autoUpdater, { percent: (percent) => { if (fetching()) isNow({ percent }) }, failed: notInstalled }, process.platform, process.env)
    }
    const version = await installer.fetch()
    if (fetching()) isNow({ state: 'ready', version, percent: null })
  } catch (err) { notInstalled(err as Error) }
}
/** The next step to the newer version: get it, or start again with it. */
function getUpdate(): void {
  if (update.state === 'ready') {
    // the windows must close for it, and nobody is paused for the few seconds
    quitting = noPause = true
    installer!.restart()
  } else if (update.state === 'newer') { if (update.installs) void fetchUpdate(); else if (update.url) toBrowser(update.url) }
}
/** Once a day (once an hour while GitHub can't be reached), only when that was chosen; a version is told about once. */
async function lookByItself(): Promise<void> {
  if (!settings.now.lookForUpdates || (update.at !== null && update.state !== 'failed' && Date.now() - update.at < DAY)) return
  await lookNow()
  const { version, state } = update as Update, { toldVersion } = settings.now
  if ((state !== 'newer' && state !== 'fetching') || (toldVersion !== null && compare(version!, toldVersion) <= 0)) return
  settings.set({ toldVersion: version })
  if (state === 'fetching') tell(`Evoflock ${version} is there`, 'The app gets it by itself. Press to see it.', showPrefs)
  else tell(`Evoflock ${version} is there`, 'Press to see it and to download it.', getUpdate)
}

// ---------------------------------------------------------------- what the app's own pages may ask for
function choose(arg: unknown): void {
  const p: Partial<Prefs> = checkPrefs(arg)
  if ('startWithComputer' in p) startWithComputer(p.startWithComputer!)
  settings.set(p)
  if ('theme' in p) nativeTheme.themeSource = p.theme!
  if ('key' in p) setKey()
  if (p.lookForUpdates) void lookByItself()
  changed()
}
const choosing = (on: unknown): void => { if (on === true) { choosingKey = true; globalShortcut.unregisterAll() } else setKey() }
const text = (v: unknown): string => { if (typeof v !== 'string') throw new Error('that is not a text'); return v }
const joinOf = (v: unknown): Join => { const j = (v ?? {}) as Record<string, unknown>; return { address: text(j.address), user: text(j.user), password: text(j.password), take: j.take === true } }
const known = (v: unknown): string => { const c = creaturesOf(house.look).find((x) => x.id === v); if (!c) throw new Error('no such creature'); return c.id }
const obs = (): Observatory => { if (!house.observatory) throw new Error('no observatory yet'); return house.observatory }
const CALLS: Record<string, (arg: unknown) => unknown> = {
  state: () => state(),
  async connect(arg) {
    const origin = originFrom(text(arg))
    let there: boolean
    try { there = await new Observatory(origin, fetcher).isThere() } catch { throw new Error(`Nothing answers at ${origin}. Is that computer on, and in the same network?`) }
    if (!there) throw new Error(`Something answers at ${origin}, but it is not Evoflock.`)
    if (origin === settings.now.origin) house.open(); else goTo(origin)
    showMain()
  },
  // a house on this computer. How far it is, and what is wrong, is in the state
  hereUp: (arg) => { void openHere(arg === 'docker' ? arg : undefined) },
  hereCancel: () => homes.here.cancel(),
  hereMeanwhile: () => { meanwhile = true; openPage() },
  hereStop: async () => { await homes.here.stop(); await house.refresh() },
  hereShare: async (arg) => { if (typeof arg !== 'boolean') throw new Error('yes or no'); if (!await homes.here.share(arg)) throw new Error(homes.here.state.trouble?.words ?? 'That did not work.'); await house.refresh() },
  getDocker: () => toBrowser(process.platform === 'linux' ? 'https://docs.docker.com/engine/install/' : 'https://www.docker.com/products/docker-desktop/'),
  // one on another computer
  build: async (arg) => { goTo(await homes.build(joinOf(arg))); await house.refresh(); showMain() },
  join: async (arg) => { await homes.join(joinOf(arg)); await house.refresh() },
  placeHere: async () => { await homes.placeHere(computerName()); await house.refresh() },
  placeCancel: () => homes.place.cancel(),
  placeStop: async () => { await homes.place.stop() },
  trust: (arg) => homes.trust(arg === true),
  forget: () => homes.clear(),
  joined: () => { joining?.close(); showMain('#/computers') },
  addComputer: () => showJoin(),
  retry: async () => { await house.refresh() },
  // an older house elsewhere, used as it is until it or this app is another version
  // the house brings itself up to date, where it can: no login to its computer
  oldUpgrade: (arg) => oldUpgrade(typeof arg === 'string' && arg ? arg : undefined),
  oldFine: () => { if (old) settings.set({ oldFine: fineKey(old) }); openPage() },
  open: (arg) => showMain(arg === undefined ? '' : placeOf(known(arg))),
  look: (arg) => look(text(arg)),
  prefs: () => showPrefs(),
  pauseOrGo: async () => { await pauseOrGo() },
  chat: (arg) => openChat(arg === undefined ? null : known(arg)),
  everybody: () => { chat = { open: true, id: null }; changed(); edge?.focus() },
  closeChat: () => closeChat(),
  bigger: () => { const { id } = chat; closeChat(); showMain(id ? placeOf(id, 'talk') : '') },
  async messages(arg) {
    const id = known(arg)
    const messages = await obs().messages(id)
    if (creaturesOf(house.look).find((c) => c.id === id)?.unread) { await obs().markRead(id); void house.refresh() }
    return messages
  },
  async write(arg) {
    const { id, text: t } = (arg ?? {}) as { id?: unknown; text?: unknown }
    const words = text(t).trim()
    if (!words || words.length > MAX_TEXT) throw new Error(`a message has 1 to ${MAX_TEXT} characters`)
    await obs().write(known(id), words)
  },
  // a folder for agents: only the system's own dialog says which one, never a page
  async doorOpen(arg) {
    const { origin } = settings.now
    if (origin === null || house.look.status !== 'ok') throw new Error('Open your house first; a folder is opened for the agents of one house.')
    const r = await dialog.showOpenDialog({ title: 'A folder your agents may use', buttonLabel: 'Open for agents', properties: ['openDirectory'] })
    const path = r.filePaths[0]
    if (r.canceled || !path) return
    const no = whyNot(path, app.getPath('home'), [app.getPath('userData')])
    if (no) throw new Error(no)
    doors.open(origin, path, arg === true, Date.now())
    await doorway.sync()
    changed()
  },
  async doorSet(arg) {
    const { id, change } = (arg ?? {}) as { id?: unknown; change?: unknown }
    if (typeof change !== 'boolean' || !doors.get(text(id), settings.now.origin)) throw new Error('no such folder')
    const d = doors.set(text(id), { change })!
    changed()
    await doorway.level(d)
  },
  async doorClose(arg) {
    const d = doors.get(text(arg), settings.now.origin)
    if (!d) return
    // closed here first: from this moment nothing gets through, whatever the house does
    doors.close(d.id)
    if (d.kind === 'browser') await agentBrowser.end()
    if (d.kind === 'program') programs.stop(d.id)
    changed()
    await doorway.forget(d)
  },
  // a program by the command that starts its tool server. Only this page, which is the app's own, can name a command
  async programAdd(arg) {
    const { origin } = settings.now, { name, command } = (arg ?? {}) as { name?: unknown; command?: unknown }
    if (origin === null || house.look.status !== 'ok') throw new Error('Open your house first; a program is added for the agents of one house.')
    const no = whyNotCommand(command)
    if (no) throw new Error(no)
    doors.openProgram(origin, text(name), text(command), Date.now())
    await doorway.sync()
    changed()
  },
  // the agents' own browser window: on or off for this house
  async browserSet(arg) {
    const { origin } = settings.now
    if (arg === true) {
      if (origin === null || house.look.status !== 'ok') throw new Error('Open your house first; the window is for the agents of one house.')
      doors.openBrowser(origin, Date.now())
      await doorway.sync()
    } else {
      const d = doors.browser(origin)
      if (d) { doors.close(d.id); await agentBrowser.end(); changed(); await doorway.forget(d) }
    }
    changed()
  },
  speechRemove: () => speech.remove(),
  browserShow: () => { if (!agentBrowser.show()) throw new Error('No agent has opened a page yet.') },
  doorWho: (arg) => { const d = arg === 'browser' ? doors.browser(settings.now.origin) : doors.get(text(arg), settings.now.origin); showMain(d?.connection ? `#/connections/${d.connection}` : '#/connections') },
  set: choose,
  choosing,
  lookForUpdate: async () => { await lookNow() },
  getUpdate: () => getUpdate(),
  tall: (arg) => { if (typeof arg === 'number' && arg > 80 && arg < 9000) placePanel(arg) },
  body: (arg) => bodyPicture(known(arg)),
  closePanel: () => panel?.hide(),
  quit: () => app.quit(),
}
/** The observatory's page comes over the network. It may see and change these choices, and that is all. */
const PAGE_CALLS: Record<string, (arg: unknown) => unknown> = {
  read: () => choices(),
  fullScreen: () => !!main?.isFullScreen(),
  set: (arg) => { choose(arg); return choices() },
  choosingKey: (arg) => choosing(arg),
  lookForUpdate: () => lookNow(),
  // only opens the app's own window, where the person types where it is
  addComputer: () => showJoin(),
  getUpdate: () => getUpdate(),
  // only shows the app's own page about it, where the person decides
  updateHouse: () => updateHouse(),
  // what is said aloud in the chat; it goes to the page, which sends it like any file
  record: (arg) => recorder.do(arg),
  // and writes it down, on this computer: 'state', 'bring' (fetches what it takes, once), or the sound itself, which gives the words
  speech: (arg) => speech.do(arg),
  // publishing on evoflock.com, with a key the page never sees; what it may ask for is in publish.ts
  publish: (arg) => publish.do(arg),
  // the house said that it erased itself: the app forgets its address and shows its first page
  // only once it is really gone, so that no page can make the app forget a house that is there
  houseErased: async () => {
    const { origin } = settings.now
    if (origin === null) return
    for (let i = 0; i < 20 && await versionOf(origin, fetcher) !== undefined; i++) await new Promise((r) => setTimeout(r, 1500))
    if (await versionOf(origin, fetcher) !== undefined) throw new Error('The house is still there.')
    if (settings.now.origin !== origin) return
    settings.set({ origin: null, away: [], pausedHere: [], pausedByClose: false }); old = null; house.open(); openPage()
  },
}
const fromOwnPage = (e: IpcMainInvokeEvent): boolean => { const f = e.senderFrame; return !!f && !f.parent && f.url.startsWith(UI) }
/** Only the page itself, in the main window: no frame in it, and nothing else the observatory serves, such as a creature's file. */
function fromPage(e: IpcMainInvokeEvent): boolean {
  const f = e.senderFrame
  return !!f && !f.parent && e.sender === main?.webContents && f.origin === settings.now.origin && /^\/(?:index\.html)?$/.test(new URL(f.url).pathname)
}
function answer(calls: Record<string, (arg: unknown) => unknown>, allowed: boolean, name: unknown, arg: unknown): unknown {
  if (!allowed) throw new Error('refused')
  if (typeof name !== 'string' || !Object.hasOwn(calls, name)) throw new Error('no such call')
  return calls[name]!(arg)
}
// a refusal in plain words: Electron puts its own in front of an error that is thrown
const plainly = (calls: Record<string, (arg: unknown) => unknown>, allowed: (e: IpcMainInvokeEvent) => boolean) => async (e: IpcMainInvokeEvent, name: unknown, arg: unknown) => {
  try { return { ok: true, value: await answer(calls, allowed(e), name, arg) } } catch (err) { return { ok: false, error: err instanceof Error ? err.message : String(err) } }
}
const recorder = new Recorder(join(ROOT, 'ui', 'record.html'))
ipcMain.handle('desk', plainly(CALLS, fromOwnPage))
ipcMain.handle('evoflock-app', plainly(PAGE_CALLS, fromPage))

const fetcher = (url: string, init?: RequestInit) => net.fetch(url, init)

function appMenu(): Menu {
  return Menu.buildFromTemplate([
    ...(MAC ? [{ label: 'Evoflock', submenu: [{ role: 'about' as const }, { type: 'separator' as const }, { label: 'This computer', accelerator: 'Command+,', click: showPrefs }, { type: 'separator' as const }, { role: 'hide' as const }, { role: 'hideOthers' as const }, { role: 'unhide' as const }, { type: 'separator' as const }, { role: 'quit' as const }] }] : []),
    {
      label: 'File', submenu: [
        { label: 'Open Evoflock', accelerator: 'CommandOrControl+O', click: () => showMain() },
        { label: 'Write to someone', click: () => openChat(null) },
        ...(MAC ? [] : [{ label: 'This computer', accelerator: 'Control+,', click: showPrefs }]),
        { type: 'separator' }, { role: 'close' }, ...(MAC ? [] : [{ role: 'quit' as const }]),
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View', submenu: [
        { label: 'Back', accelerator: MAC ? 'Command+[' : 'Alt+Left', click: () => { const h = main?.webContents.navigationHistory; if (main?.isFocused() && h?.canGoBack()) h.goBack() } },
        { role: 'reload' }, { type: 'separator' }, { role: 'togglefullscreen' },
        // the way back from an extension that changed the app badly: handled here, so nothing in the page can stand in its way
        { type: 'separator' }, { label: 'Open without extensions', accelerator: 'CommandOrControl+Shift+E', click: () => showMain(PLAIN) },
      ],
    },
    { role: 'windowMenu' },
  ])
}

// ---------------------------------------------------------------- the start and the end
async function start(): Promise<void> {
  settings = new Settings(join(app.getPath('userData'), 'app.json'))
  wanted ||= settings.now.opened ?? ''
  keepOpened()
  nativeTheme.themeSource = settings.now.theme
  publish = new Publish({
    file: join(app.getPath('userData'), 'publishing.key'), fetcher: (url, init) => internet.fetch(url, init),
    // on Linux without a keyring it would only be hidden, not locked
    safe: () => (safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text') ? { close: (t) => safeStorage.encryptString(t), open: (b) => safeStorage.decryptString(b) } : null),
  })
  try { startStill(settings.now.startWithComputer) } catch (err) { console.error('start with the computer:', (err as Error).message) }
  net = session.fromPartition('persist:observatory')
  // the page needs none of what a site can ask for, except to put a text on the clipboard, and a film on the whole screen: only
  // the page itself, never what an agent drew in it
  net.setPermissionRequestHandler((_w, what, done, d) => done(what === 'clipboard-sanitized-write' || (what === 'fullscreen' && d.isMainFrame)))
  net.setPermissionCheckHandler((_w, what, _from, d) => what === 'clipboard-sanitized-write' || (what === 'fullscreen' && d.isMainFrame))
  Menu.setApplicationMenu(appMenu())
  try {
    tray = new Tray(nativeImage.createFromPath(join(ROOT, 'assets', 'tray-asleep.png')))
    if (process.platform !== 'linux') { tray.on('click', togglePanel); tray.on('right-click', togglePanel) }
  } catch (err) { console.error('no picture in the bar:', (err as Error).message) } // the app works without it
  homes = new Homes({
    file: join(app.getPath('userData'), 'houses.json'), source: SOURCE, home: app.getPath('home'), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    changed, origin: () => settings.now.origin, code: () => obs().code(),
    answers: async (origin) => { try { return await new Observatory(origin, fetcher).isThere() } catch { return false } },
  })
  // after the app has come in, a page that shows the door is loaded again
  const entered = () => { if (main && !isOwn(main) && sameOrigin(main.webContents.getURL(), settings.now.origin)) main.webContents.reload() }
  house = new House({ settings, observatory: (origin) => new Observatory(origin, fetcher), changed, tell: news, key: (origin) => homes.keyOf(origin), entered })
  doors = new Doors(join(app.getPath('userData'), 'doors.json'))
  agentBrowser = new AgentBrowser({ icon: ICON })
  speech = new Speech({ dir: join(app.getPath('userData'), 'speech'), file: join(ROOT, 'src', 'speech-worker.ts'), changed })
  programs = new Programs({ dir: join(app.getPath('userData'), 'programs'), home: app.getPath('home'), changed })
  doorway = new Doorway({
    doors, fetch: fetcher, origin: () => settings.now.origin, computerName: computerName(),
    hands: { trash: (path) => shell.trashItem(path), program: programs, browser: { changes: browserChanges, what: browserWhat, use: (tool, a) => agentBrowser.use(tool, a) } }, changed,
  })
  doorway.start()
  setKey()
  screen.on('display-metrics-changed', placeEdge)
  // what the page sends to the house and has no answer to yet (see before-quit)
  const toHouse = (url: string) => sameOrigin(url, settings.now.origin)
  let unanswered = false
  net.webRequest.onBeforeRequest((d, go) => { if (toHouse(d.url)) onTheWay.began(d.id, d.method); go({}) })
  net.webRequest.onCompleted((d) => {
    onTheWay.ended(d.id)
    if (!toHouse(d.url)) return
    // the house answers the window again after it did not, or somebody had to sign in again there: it was started again
    // meanwhile, perhaps as a newer version
    const back = unanswered && d.statusCode < 500
    if (back) unanswered = false
    if (back || (d.method === 'POST' && d.statusCode === 200 && new URL(d.url).pathname === '/login')) void houseAhead(settings.now.origin)
  })
  net.webRequest.onErrorOccurred((d) => { onTheWay.ended(d.id); if (toHouse(d.url) && !/ERR_ABORTED|ERR_CACHE/.test(d.error)) unanswered = true })
  // a login or a logout on the page is one for the app
  net.cookies.on('changed', (_e, c) => { if (c.name === 'session') void house.refresh() })
  // the computer woke up, or was unlocked: what the bar and the panel say is from before, so the house is looked at now
  // and not at the next turn of the clock; the line may need a moment to come up, so once more a little later
  const woke = () => { void house.refresh(); setTimeout(() => void house.refresh(), 5000) }
  powerMonitor.on('resume', woke)
  powerMonitor.on('unlock-screen', woke)
  setInterval(() => { void lookByItself(); void houseAhead(settings.now.origin) }, 3_600_000)
  setTimeout(() => void lookByItself(), 30_000) // the network may come up after the login
  if (startedByComputer() && settings.now.origin !== null && !wanted) changed(); else showMain()
  // it may have been stopped with the computer, or be older than this app
  if (homes.isHere(settings.now.origin)) void openHere()
  void homes.placeUp()
}

const onTheWay = new OnTheWay()
let waitedForSent = false
if (!app.requestSingleInstanceLock()) app.quit()
else {
  if (process.platform === 'linux' && process.env.XDG_SESSION_TYPE === 'wayland') app.commandLine.appendSwitch('enable-features', 'GlobalShortcutsPortal')
  // Chromium would fetch a dictionary from Google: the app asks nobody on the internet by itself
  app.on('session-created', (s) => { s.setSpellCheckerEnabled(false); s.setSpellCheckerLanguages([]) })
  // only an installed app takes these links: one that is being worked on would leave its own path behind in the system
  if (app.isPackaged) app.setAsDefaultProtocolClient('evoflock')
  app.on('second-instance', (_e, argv) => followLink(linkIn(argv)))
  // a Mac tells of it this way, also before the app is ready
  app.on('open-url', (e, link) => { e.preventDefault(); followLink(link) })
  wanted = placeFromLink(linkIn(process.argv) ?? '') ?? ''
  app.on('activate', () => { if (house) showMain() })
  app.on('window-all-closed', () => { /* the app lives on in the bar */ })
  app.on('before-quit', (e) => {
    quitting = true
    // something the person just sent is still on its way to the house: it gets a moment to arrive, once
    if (!waitedForSent && onTheWay.count) { waitedForSent = true; e.preventDefault(); void onTheWay.idle(4000).then(() => app.quit()); return }
    if (noPause || !house || settings.now.onClose !== 'sleep' || house.look.status !== 'ok') return
    // "all sleep" also counts for quitting; not for longer than a few seconds
    noPause = true
    e.preventDefault()
    void Promise.race([house.pauseAll(true).catch((err: Error) => console.error('pause:', err.message)), new Promise((r) => setTimeout(r, 5000))]).then(() => app.quit())
  })
  app.on('will-quit', () => { homes?.here.cancel(); globalShortcut.unregisterAll(); house?.stop(); doorway?.stop(); programs?.stopAll(); void agentBrowser?.end(); speech?.end() })
  app.whenReady().then(start).catch((err: Error) => { dialog.showErrorBox('Evoflock can’t start', err.message); app.exit(1) })
}
