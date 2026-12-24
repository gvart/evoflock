// Whether there is a newer Wren to download. Nothing is downloaded or installed here: that needs signed releases.
// GitHub is asked only when the person presses the button, or once a day when they chose that.

export const RELEASES = 'https://github.com/gvart/wren/releases'
const ASK = 'https://api.github.com/repos/gvart/wren/releases?per_page=30'
const TIMEOUT = 15_000

export type Update = {
  /** never: not looked yet. none: nothing is published for this system. newest: this one is */
  state: 'never' | 'looking' | 'none' | 'newest' | 'newer' | 'failed'
  /** the newest one that is published, and the page to get it from */
  version: string | null
  url: string | null
  /** when it was last looked for */
  at: number | null
}
export const NOT_LOOKED: Update = { state: 'never', version: null, url: null, at: null }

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
    if (r?.draft !== false || r.prerelease !== false || !Array.isArray(r.assets) || typeof r.html_url !== 'string' || !r.html_url.startsWith(`${RELEASES}/`)) continue
    for (const a of r.assets as Record<string, unknown>[]) {
      const [, version, system] = /^Wren-(\d{1,5}\.\d{1,5}\.\d{1,5})-(mac|win|linux)\b/.exec(String(a?.name)) ?? []
      if (version && system === SYSTEM[platform] && (!best || compare(version, best.version) > 0)) best = { version, url: r.html_url }
    }
  }
  return best
}
export async function lookForUpdate(p: { fetch(url: string, init: RequestInit): Promise<Response>; version: string; platform: string; now: number }): Promise<Update> {
  try {
    const res = await p.fetch(ASK, { headers: { accept: 'application/vnd.github+json' }, credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT) })
    if (!res.ok) throw new Error(`GitHub: ${res.status}`)
    const found = newest(await res.json(), p.platform)
    return { state: !found ? 'none' : compare(found.version, p.version) > 0 ? 'newer' : 'newest', version: found?.version ?? null, url: found?.url ?? null, at: p.now }
  } catch { return { state: 'failed', version: null, url: null, at: p.now } }
}
