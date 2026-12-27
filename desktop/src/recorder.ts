// Records what the person says aloud to an agent. A browser gives the microphone only to a page with a safe address, and a
// house in the home network has none (http://evoflock.local:8080). So a window of the app's own, which nobody sees, listens instead,
// from the press on the microphone until it is sent or thrown away; then the window and the microphone are gone.
import { BrowserWindow, session, systemPreferences } from 'electron'

/** longer than anybody speaks; one that was forgotten doesn't listen for ever */
const LONGEST = 30 * 60_000

export class Recorder {
  private readonly page: string
  private window: BrowserWindow | null = null
  private timer: NodeJS.Timeout | undefined
  constructor(page: string) { this.page = page }

  /** What the page of the house may ask for. */
  async do(what: unknown): Promise<unknown> {
    if (what === 'start') return this.start()
    if (what === 'drop') return this.drop()
    if (what !== 'level' && what !== 'stop') throw new Error('no such call')
    const w = this.window
    if (!w) { if (what === 'level') return 0; throw new Error('The recording has ended.') }
    const v = await w.webContents.executeJavaScript(`recorder.${what}()`) as unknown
    if (what === 'level') return v
    if (this.window === w) this.drop()
    return { bytes: v, type: 'audio/webm' }
  }
  private async start(): Promise<void> {
    this.drop()
    if (process.platform === 'darwin' && !await systemPreferences.askForMediaAccess('microphone')) throw new Error('Your Mac keeps the microphone closed. Allow it for Evoflock in System Settings, Privacy & Security, Microphone.')
    const own = session.fromPartition('recorder')
    own.setPermissionRequestHandler((_w, asked, done, d) => done(asked === 'media' && 'mediaTypes' in d && !!d.mediaTypes?.length && d.mediaTypes.every((t) => t === 'audio')))
    own.setPermissionCheckHandler((_w, asked) => asked === 'media')
    const w = this.window = new BrowserWindow({ show: false, webPreferences: { session: own, contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false } })
    w.webContents.on('will-navigate', (e) => e.preventDefault())
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    this.timer = setTimeout(() => this.drop(), LONGEST)
    try {
      await w.loadFile(this.page)
      const wrong = await w.webContents.executeJavaScript('recorder.start().then(() => null, (err) => err.name)', true) as string | null
      if (wrong) throw new Error(wrong === 'NotFoundError' ? 'This computer has no microphone.' : 'This computer keeps the microphone closed. Allow it for Evoflock in the settings of your system.')
    } catch (err) { if (this.window === w) { this.drop(); throw err } throw new Error('The recording was thrown away.') }
  }
  drop(): void {
    clearTimeout(this.timer)
    const w = this.window
    this.window = null
    if (w && !w.isDestroyed()) w.destroy()
  }
}
