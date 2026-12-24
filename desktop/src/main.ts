// The desktop app: a window on the observatory, the picture in the system's bar, the edge of the screen with the one
// chat, and the key for every program. It holds no data of the creatures: all of it comes from the observatory.
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, nativeTheme, Notification, powerSaveBlocker, screen, session, shell, Tray, type IpcMainInvokeEvent, type MenuItemConstructorOptions, type Session } from 'electron'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { forBrowser, onThisComputer, originFrom, sameOrigin } from './address.ts'
import { canStartWithComputer, startedByComputer, startWithComputer } from './autostart.ts'
import { House } from './house.ts'
import { Observatory } from './observatory.ts'
import { checkPrefs, prefsOf, Settings, type Prefs } from './settings.ts'
import { allPaused, creaturesOf, heading, heads, waiting, type Notice } from './words.ts'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const UI = pathToFileURL(join(ROOT, 'ui')).href + '/'
const MAC = process.platform === 'darwin'
const PRELOAD = join(ROOT, 'src', 'preload.cjs')
const MAX_TEXT = 4000

let settings: Settings, house: House, net: Session
let main: BrowserWindow | null = null, panel: BrowserWindow | null = null, edge: BrowserWindow | null = null, prefs: BrowserWindow | null = null
let tray: Tray | null = null
let quitting = false
let keyWorks = true
let panelHiddenAt = 0
let awakeBlock: number | null = null
/** the chat on the edge: whether it is open, and with whom (null: the list of all) */
let chat: { open: boolean; id: string | null } = { open: false, id: null }

// ---------------------------------------------------------------- what the app's own pages are told
function state() {
  const { look } = house
  const cs = creaturesOf(look), s = settings.now
  const h = heads(cs, chat.open ? chat.id : null)
  return {
    status: look.status, heading: heading(look), paused: allPaused(cs), creatures: cs, waiting: waiting(cs, s.away), heads: h.shown.map((c) => c.id), more: h.more, chat,
    prefs: prefsOf(s), origin: s.origin, here: onThisComputer(s.origin), keyWorks, canStart: canStartWithComputer(), version: app.getVersion(), platform: process.platform,
  }
}
const isOwn = (w: BrowserWindow) => w.webContents.getURL().startsWith(UI)
let lastTray = ''
function changed(): void {
  if (!app.isReady() || !house || quitting) return // while quitting, no window may come back
  const s = state()
  for (const w of [main, panel, edge, prefs]) if (w && !w.isDestroyed() && isOwn(w)) w.webContents.send('state', s)
  drawTray(s)
  placeEdge()
  // the observatory is back: from the page that said it was gone to the real one
  if (main && isOwn(main) && (s.status === 'ok' || s.status === 'login') && main.webContents.getURL().endsWith('#gone')) openPage()
  const block = s.here && s.prefs.onNap === 'awake' && s.creatures.some((c) => c.awake)
  if (block && awakeBlock === null) awakeBlock = powerSaveBlocker.start('prevent-app-suspension')
  if (!block && awakeBlock !== null) { powerSaveBlocker.stop(awakeBlock); awakeBlock = null }
}

// ---------------------------------------------------------------- windows
const own = { preload: PRELOAD, contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false }
/** The app's own pages never go anywhere else. */
function ownPage(w: BrowserWindow, page: string): BrowserWindow {
  w.webContents.on('will-navigate', (e) => e.preventDefault())
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  void w.loadFile(join(ROOT, 'ui', page))
  return w
}
function toBrowser(url: string): void { const u = forBrowser(url); if (u) void shell.openExternal(u) }

function makeMain(): BrowserWindow {
  const { bounds } = settings.now
  // a place on a screen that is no longer there is not used
  const onScreen = bounds && screen.getAllDisplays().some((d) => bounds.x < d.workArea.x + d.workArea.width - 80 && bounds.x + bounds.width > d.workArea.x + 80 && bounds.y >= d.workArea.y - 10 && bounds.y < d.workArea.y + d.workArea.height - 80)
  const w = new BrowserWindow({
    ...(onScreen ? bounds : { width: 1440, height: 900 }), minWidth: 390, minHeight: 560, show: false, title: 'Wren', autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0C0F14' : '#F7F6F2', icon: join(ROOT, 'assets', 'icon.png'),
    webPreferences: { ...own, session: net },
  })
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
    if (isMainFrame && code !== ABORTED && !url.startsWith(UI)) void w.loadFile(join(ROOT, 'ui', 'connect.html'), { hash: 'gone' })
  })
  w.on('close', (e) => {
    settings.set({ bounds: w.getNormalBounds() })
    if (quitting) return
    e.preventDefault()
    w.hide()
    if (settings.now.onClose === 'sleep') house.pauseAll(true).catch((err: Error) => tell('Not everybody could be paused', err.message, null))
    changed()
  })
  w.on('closed', () => { main = null })
  w.on('show', changed)
  return w
}
/** Loads the observatory, at a place in it when one is given; without an address, the page that asks for it. */
function openPage(place = ''): void {
  if (!main) return
  const { origin } = settings.now
  if (origin === null) void main.loadFile(join(ROOT, 'ui', 'connect.html'))
  else if (place || !sameOrigin(main.webContents.getURL(), origin)) main.loadURL(`${origin}/${place}`).catch(() => { /* did-fail-load shows why */ })
}
function showMain(place = ''): void {
  main ??= makeMain()
  openPage(place)
  if (main.isMinimized()) main.restore()
  main.show()
  main.focus()
  panel?.hide()
  house.wokenByWindow().catch((err: Error) => tell('Not everybody goes on', err.message, null))
}
const placeOf = (id: string, where: string) => `#/c/${id}/${where}`

function showPrefs(): void {
  if (!prefs) {
    prefs = ownPage(new BrowserWindow({ width: 980, height: 900, minWidth: 420, minHeight: 480, title: 'The app', autoHideMenuBar: true, backgroundColor: nativeTheme.shouldUseDarkColors ? '#0C0F14' : '#F7F6F2', icon: join(ROOT, 'assets', 'icon.png'), webPreferences: own }), 'settings.html')
    prefs.on('closed', () => { prefs = null; setKey() }) // a key that was being chosen works again
  }
  prefs.show()
  panel?.hide()
}

function togglePanel(): void {
  if (panel?.isVisible()) { panel.hide(); return }
  // the press on the picture took the focus from the panel, which closed it: that press means "close"
  if (Date.now() - panelHiddenAt < 250) return
  if (!panel) {
    panel = ownPage(new BrowserWindow({ width: 372, height: 420, show: false, frame: false, resizable: false, movable: false, skipTaskbar: true, transparent: true, alwaysOnTop: true, title: 'Wren', webPreferences: own }), 'panel.html')
    panel.on('blur', () => panel?.hide())
    panel.on('hide', () => { panelHiddenAt = Date.now() })
  }
  const at = tray!.getBounds(), { workArea: a } = screen.getDisplayMatching(at)
  const [w, h] = panel.getSize() as [number, number]
  const x = Math.round(Math.min(Math.max(at.x + at.width / 2 - w / 2, a.x + 8), a.x + a.width - w - 8))
  const below = at.y < a.y + a.height / 2
  panel.setPosition(x, below ? Math.max(at.y + at.height + 4, a.y + 4) : Math.min(at.y - h - 4, a.y + a.height - h - 4))
  panel.show()
  void house.refresh()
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
  globalShortcut.unregisterAll()
  const { key } = settings.now
  try { keyWorks = key === '' || globalShortcut.register(key, toggleChat) } catch { keyWorks = false }
  changed()
}

// ---------------------------------------------------------------- the picture in the system's bar
type State = ReturnType<typeof state>
function trayMenu(s: State): Menu {
  const items: MenuItemConstructorOptions[] = [
    { label: s.heading, enabled: false },
    ...s.creatures.slice(0, 12).map((c) => ({ label: `${c.name}: ${c.line}`, click: () => showMain(placeOf(c.id, 'now')) })),
    ...(s.creatures.length > 12 ? [{ label: `${s.creatures.length - 12} more`, click: () => showMain('#/all') }] : []),
    ...(s.waiting.length ? [{ type: 'separator' as const }, ...s.waiting.slice(0, 5).map((w) => ({ label: `${w.name} needs you: ${w.text.length > 60 ? `${w.text.slice(0, 59)}…` : w.text}`, click: () => look(w.key) }))] : []),
    { type: 'separator' },
    ...(s.creatures.length ? [
      { label: s.paused ? 'Go on, all' : 'Pause all', click: () => void pauseOrGo().catch((err: Error) => tell('That did not work for everybody', err.message, null)) },
      { label: 'Write to someone', ...(s.prefs.key && keyWorks ? { accelerator: s.prefs.key, registerAccelerator: false } : {}), click: () => openChat(null) },
    ] : []),
    { label: 'Open Observatory', click: () => showMain() },
    { label: 'App settings', click: showPrefs },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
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
  tray.setToolTip(`Wren: ${s.heading}${waits ? `, ${waits} ${waits === 1 ? 'thing waits' : 'things wait'} for you` : ''}`)
  // on Linux the system shows the menu itself, and a press on the picture is not told
  if (process.platform === 'linux') tray.setContextMenu(trayMenu(s))
}
const pauseOrGo = () => (house.paused ? house.resumeAll() : house.pauseAll())
/** Shows what waits, and puts it away where that is allowed. */
function look(key: string): void {
  const w = waiting(creaturesOf(house.look), settings.now.away).find((x) => x.key === key)
  if (!w) return
  if (w.canPutAway) settings.set({ away: [...settings.now.away, w.key] })
  showMain(placeOf(w.id, 'now'))
  changed()
}

// ---------------------------------------------------------------- telling
const shown = new Set<Notification>() // kept, or a press on one that was cleaned up does nothing
function tell(title: string, body: string, press: (() => void) | null): void {
  if (!Notification.isSupported()) return
  const n = new Notification({ title, body: body.length > 240 ? `${body.slice(0, 239)}…` : body, icon: join(ROOT, 'assets', 'icon.png') })
  shown.add(n)
  n.on('click', () => { shown.delete(n); (press ?? showMain)() })
  n.on('close', () => shown.delete(n))
  n.show()
}
function news(n: Notice): void {
  const s = settings.now
  if (n.kind === 'wrote' ? !s.tellWrote : !s.tellNeeds) return
  // what is on the screen in front of the person need not be told
  if (main?.isFocused() || (n.kind === 'wrote' && chat.open && chat.id === n.id && edge?.isFocused())) return
  tell(n.title, n.body, n.kind === 'wrote' ? () => openChat(n.id) : () => showMain(placeOf(n.id, 'now')))
}

// ---------------------------------------------------------------- what the app's own pages may ask for
const text = (v: unknown): string => { if (typeof v !== 'string') throw new Error('that is not a text'); return v }
const known = (v: unknown): string => { const c = creaturesOf(house.look).find((x) => x.id === v); if (!c) throw new Error('no such creature'); return c.id }
const obs = (): Observatory => { if (!house.observatory) throw new Error('no observatory yet'); return house.observatory }
const CALLS: Record<string, (arg: unknown) => unknown> = {
  state: () => state(),
  async connect(arg) {
    const origin = originFrom(text(arg))
    let there: boolean
    try { there = await new Observatory(origin, fetcher).isThere() } catch { throw new Error(`Nothing answers at ${origin}. Is that computer on, and in the same network?`) }
    if (!there) throw new Error(`Something answers at ${origin}, but it is not an observatory.`)
    if (origin !== settings.now.origin) settings.set({ origin, away: [], pausedHere: [], pausedByClose: false })
    house.open()
    showMain()
  },
  retry: async () => { await house.refresh() },
  open: (arg) => showMain(arg === undefined ? '' : placeOf(known(arg), 'now')),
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
  set(arg) {
    const p: Partial<Prefs> = checkPrefs(arg)
    if ('startWithComputer' in p) startWithComputer(p.startWithComputer!)
    settings.set(p)
    if ('theme' in p) nativeTheme.themeSource = p.theme!
    if ('key' in p) setKey()
    changed()
  },
  /** While a new key is being pressed, the old one must not open the chat. */
  choosing: (arg) => { if (arg === true) globalShortcut.unregisterAll(); else setKey() },
  tall: (arg) => { if (panel && typeof arg === 'number' && arg > 80 && arg < 2000) { const [w, h] = panel.getSize() as [number, number]; const tall = Math.min(Math.ceil(arg), 640); if (h !== tall) panel.setSize(w, tall) } },
}
function answer(e: IpcMainInvokeEvent, name: unknown, arg: unknown): unknown {
  const frame = e.senderFrame
  if (!frame || frame.parent || !frame.url.startsWith(UI)) throw new Error('refused')
  if (typeof name !== 'string' || !Object.hasOwn(CALLS, name)) throw new Error('no such call')
  return CALLS[name]!(arg)
}
// a refusal in plain words: Electron puts its own in front of an error that is thrown
ipcMain.handle('desk', async (e, name, arg) => {
  try { return { ok: true, value: await answer(e, name, arg) } } catch (err) { return { ok: false, error: err instanceof Error ? err.message : String(err) } }
})

const fetcher = (url: string, init?: RequestInit) => net.fetch(url, init)

function appMenu(): Menu {
  return Menu.buildFromTemplate([
    ...(MAC ? [{ label: 'Wren', submenu: [{ role: 'about' as const }, { type: 'separator' as const }, { label: 'App settings', accelerator: 'Command+,', click: showPrefs }, { type: 'separator' as const }, { role: 'hide' as const }, { role: 'hideOthers' as const }, { role: 'unhide' as const }, { type: 'separator' as const }, { role: 'quit' as const }] }] : []),
    {
      label: 'File', submenu: [
        { label: 'Open Observatory', accelerator: 'CommandOrControl+O', click: () => showMain() },
        { label: 'Write to someone', click: () => openChat(null) },
        ...(MAC ? [] : [{ label: 'App settings', accelerator: 'Control+,', click: showPrefs }]),
        { type: 'separator' }, { role: 'close' }, ...(MAC ? [] : [{ role: 'quit' as const }]),
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View', submenu: [
        { label: 'Back', accelerator: MAC ? 'Command+[' : 'Alt+Left', click: () => { const h = main?.webContents.navigationHistory; if (main?.isFocused() && h?.canGoBack()) h.goBack() } },
        { role: 'reload' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
  ])
}

// ---------------------------------------------------------------- the start and the end
async function start(): Promise<void> {
  settings = new Settings(join(app.getPath('userData'), 'app.json'))
  nativeTheme.themeSource = settings.now.theme
  net = session.fromPartition('persist:observatory')
  // the page needs none of what a site can ask for, except to put a text on the clipboard
  net.setPermissionRequestHandler((_w, what, done) => done(what === 'clipboard-sanitized-write'))
  net.setPermissionCheckHandler((_w, what) => what === 'clipboard-sanitized-write')
  Menu.setApplicationMenu(appMenu())
  try {
    tray = new Tray(nativeImage.createFromPath(join(ROOT, 'assets', 'tray-asleep.png')))
    if (process.platform !== 'linux') { tray.on('click', togglePanel); tray.on('right-click', () => tray!.popUpContextMenu(trayMenu(state()))) }
  } catch (err) { console.error('no picture in the bar:', (err as Error).message) } // the app works without it
  house = new House({ settings, observatory: (origin) => new Observatory(origin, fetcher), changed, tell: news })
  setKey()
  screen.on('display-metrics-changed', placeEdge)
  // a login or a logout on the page is one for the app
  net.cookies.on('changed', (_e, c) => { if (c.name === 'session') void house.refresh() })
  if (startedByComputer() && settings.now.origin !== null) changed(); else showMain()
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  if (process.platform === 'linux' && process.env.XDG_SESSION_TYPE === 'wayland') app.commandLine.appendSwitch('enable-features', 'GlobalShortcutsPortal')
  // Chromium would fetch a dictionary from Google: nothing here comes from the internet
  app.on('session-created', (s) => { s.setSpellCheckerEnabled(false); s.setSpellCheckerLanguages([]) })
  app.on('second-instance', () => { if (house) showMain() })
  app.on('activate', () => { if (house) showMain() })
  app.on('window-all-closed', () => { /* the app lives on in the bar */ })
  let sleeping = false
  app.on('before-quit', (e) => {
    quitting = true
    if (sleeping || !house || settings.now.onClose !== 'sleep' || house.look.status !== 'ok') return
    // "all sleep" also counts for quitting; not for longer than a few seconds
    sleeping = true
    e.preventDefault()
    void Promise.race([house.pauseAll(true).catch((err: Error) => console.error('pause:', err.message)), new Promise((r) => setTimeout(r, 5000))]).then(() => app.quit())
  })
  app.on('will-quit', () => { globalShortcut.unregisterAll(); house?.stop() })
  app.whenReady().then(start).catch((err: Error) => { dialog.showErrorBox('Wren can’t start', err.message); app.exit(1) })
}
