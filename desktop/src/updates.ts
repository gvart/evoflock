// Whether there is a newer Evoflock, and putting it in. GitHub is asked when the person presses the button, and once a day
// unless they turned that off. electron-updater downloads it and checks it: its checksum everywhere, and on Windows and
// Mac also that it is signed by whoever signed the one that runs.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { AppUpdater } from 'electron-updater'

export const RELEASES = 'https://github.com/gvart/wren/releases'
const ASK = 'https://api.github.com/repos/gvart/wren/releases?per_page=30'
/** The app was called Wren. When the repository gets the new name too, GitHub sends the addresses above on, and answers with the new one. */
const PAGE = /^https:\/\/github\.com\/gvart\/(wren|evoflock)\/releases\//
const TIMEOUT = 15_000

export type Update = {
  /** never: not looked yet. none: nothing is published for this system. newest: this one is. newer: there is one.
   *  fetching: it is being downloaded. ready: it is put in when the app quits, or at once when the person says so */
  state: 'never' | 'looking' | 'none' | 'newest' | 'newer' | 'fetching' | 'ready' | 'failed'
  /** the newest one that is published, and the page to get it from */
  version: string | null
  url: string | null
  /** when it was last looked for */
  at: number | null
  /** whether the app can put it in by itself; if not, the person gets it from the page */
  installs: boolean
  /** how much of it is here, while it is fetched */
  percent: number | null
}
export const NOT_LOOKED: Update = { state: 'never', version: null, url: null, at: null, installs: false, percent: null }

const SYSTEM: Record<string, string> = { darwin: 'mac', win32: 'win', linux: 'linux' }
const numbers = (v: string) => v.split('.').map(Number)
/** Above 0 when a is the newer one. Both are three numbers. */
export function compare(a: string, b: string): number {
  const x = numbers(a), y = numbers(b)
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! - y[i]!
  return 0
}
/** The newest release that has an installer for this system. The repository may also release other things: the file's name tells. */
export function newest(releases: unknown, platform: string): { version: string; url: string } | null {
  if (!Array.isArray(releases)) throw new Error('GitHub answered something else')
  let best: { version: string; url: string } | null = null
  for (const r of releases as Record<string, unknown>[]) {
    if (r?.draft !== false || r.prerelease !== false || !Array.isArray(r.assets) || typeof r.html_url !== 'string' || !PAGE.test(r.html_url)) continue
    for (const a of r.assets as Record<string, unknown>[]) {
      const [, version, system] = /^Evoflock-(\d{1,5}\.\d{1,5}\.\d{1,5})-(mac|win|linux)\b/.exec(String(a?.name)) ?? []
      if (version && system === SYSTEM[platform] && (!best || compare(version, best.version) > 0)) best = { version, url: r.html_url }
    }
  }
  return best
}
export async function lookForUpdate(p: { fetch(url: string, init: RequestInit): Promise<Response>; version: string; platform: string; now: number; installs: boolean }): Promise<Update> {
  const always = { at: p.now, installs: p.installs, percent: null }
  try {
    const res = await p.fetch(ASK, { headers: { accept: 'application/vnd.github+json' }, credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT) })
    if (!res.ok) throw new Error(`GitHub: ${res.status}`)
    const found = newest(await res.json(), p.platform)
    return { state: !found ? 'none' : compare(found.version, p.version) > 0 ? 'newer' : 'newest', version: found?.version ?? null, url: found?.url ?? null, ...always }
  } catch { return { state: 'failed', version: null, url: null, ...always } }
}

/** An app that runs from its source, or from a folder it was unpacked to, is not replaced. A Mac replaces only what is signed. */
export function canInstall(p: { packaged: boolean; platform: string; signedForMac: boolean; resources: string; env: Record<string, string | undefined> }): boolean {
  if (!p.packaged) return false
  if (p.platform === 'darwin') return p.signedForMac
  return p.platform !== 'linux' || !!p.env.APPIMAGE || existsSync(join(p.resources, 'package-type'))
}

/** Gets the newer version and puts it in. */
export class Installer {
  private readonly updater: AppUpdater
  private percent = 0
  /** `failed` may also come later than the download: a Mac checks the signature after it */
  constructor(updater: AppUpdater, on: { percent(n: number): void; failed(err: Error): void }, platform: string, env: Record<string, string | undefined>) {
    this.updater = updater
    updater.autoDownload = false
    updater.allowDowngrade = false
    // a .deb asks for the password of the computer: never when the person only wanted to quit
    updater.autoInstallOnAppQuit = platform !== 'linux' || !!env.APPIMAGE
    // it would send a number that tells this computer from the others
    updater.requestHeaders = { 'x-user-staging-id': 'none' }
    updater.logger = null
    updater.on('download-progress', (p) => { const n = Math.floor(p.percent); if (n !== this.percent) { this.percent = n; on.percent(n) } })
    updater.on('error', on.failed)
  }
  /** Downloads and checks it; returns which version it is. */
  async fetch(): Promise<string> {
    this.percent = 0
    const found = await this.updater.checkForUpdates()
    if (!found?.isUpdateAvailable) throw new Error('the release has nothing for this system')
    await this.updater.downloadUpdate()
    return found.updateInfo.version
  }
  /** Ends the app, puts it in and starts it again. */
  restart(): void { this.updater.quitAndInstall(true, true) }
}
