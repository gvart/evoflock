import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { originFrom } from './address.ts'

/** What the person chose about the app itself, on this computer. */
export type Prefs = {
  startWithComputer: boolean
  /** when the window is closed: the creatures live on, or all are paused until it is opened again */
  onClose: 'live' | 'sleep'
  /** when the computer would go to sleep and the observatory runs on it: let it, or keep it up while one is awake */
  onNap: 'wait' | 'awake'
  /** the creatures look over the edge of the screen while the window is closed */
  edge: boolean
  tellWrote: boolean
  /** something is wrong with one, or it can't think */
  tellNeeds: boolean
  /** one waits for a yes or an answer */
  tellAsks: boolean
  /** a job came back */
  tellDone: boolean
  /** there is a new picture of a canvas */
  tellDrew: boolean
  /** the key for every program, as Electron names it; '' for none */
  key: string
  theme: 'system' | 'light' | 'dark'
  /** ask GitHub once a day for a newer version, and get it; off, only the button does */
  lookForUpdates: boolean
}
export type Saved = Prefs & {
  origin: string | null
  bounds: { x: number; y: number; width: number; height: number } | null
  /** alerts put away by the person */
  away: string[]
  /** whom "Pause all" paused, so that "Go on" does not wake one that was paused by itself before */
  pausedHere: string[]
  /** the pause came from closing the window: opening it ends it */
  pausedByClose: boolean
  /** the newer version that was told about: once is enough */
  toldVersion: string | null
  /** an older house that the person goes on with: its address, its version and that of the app */
  oldFine: string | null
  /** a house that is newer than this app, which was said once: its address, its version and that of the app */
  toldAhead: string | null
  /** what was opened from evoflock.com while the app had no house yet: kept until there is one, also when the app or the computer starts anew for Docker */
  opened: string | null
  /** since the app is dark at first: files from before hold 'system' although nobody chose it */
  darkFirst: boolean
}
export const DEFAULTS: Saved = {
  startWithComputer: false, onClose: 'live', onNap: 'wait', edge: true, tellWrote: true, tellNeeds: true, tellAsks: true, tellDone: true, tellDrew: false, key: 'Alt+Space', theme: 'dark', lookForUpdates: true,
  origin: null, bounds: null, away: [], pausedHere: [], pausedByClose: false, toldVersion: null, oldFine: null, toldAhead: null, opened: null, darkFirst: true,
}

const MODIFIERS = ['Control', 'Alt', 'Shift', 'Super', 'Command']
/** A key for every program needs a modifier, or it would take a letter away from them all. */
export const isKey = (v: unknown): v is string => {
  if (v === '') return true
  if (typeof v !== 'string') return false
  const parts = v.split('+'), last = parts.pop()!
  return parts.length > 0 && parts.every((p) => MODIFIERS.includes(p)) && new Set(parts).size === parts.length && parts.some((p) => p !== 'Shift')
    && /^(?:[A-Z0-9]|F(?:[1-9]|1\d|2[0-4])|Space|Up|Down|Left|Right|Home|End|PageUp|PageDown|Insert|Enter)$/.test(last)
}
const bool = (v: unknown) => typeof v === 'boolean'
const one = (...of: string[]) => (v: unknown) => typeof v === 'string' && of.includes(v)
const PREFS: { [K in keyof Prefs]: (v: unknown) => boolean } = {
  startWithComputer: bool, onClose: one('live', 'sleep'), onNap: one('wait', 'awake'), edge: bool, tellWrote: bool, tellNeeds: bool, tellAsks: bool, tellDone: bool, tellDrew: bool, key: isKey, theme: one('system', 'light', 'dark'), lookForUpdates: bool,
}
const strings = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === 'string')
const VALID: { [K in keyof Saved]: (v: unknown) => boolean } = {
  ...PREFS,
  origin: (v) => { try { return v === null || (typeof v === 'string' && originFrom(v) === v) } catch { return false } },
  bounds: (v) => v === null || (typeof v === 'object' && v !== null && ['x', 'y', 'width', 'height'].every((k) => Number.isInteger((v as Record<string, unknown>)[k]))),
  away: strings, pausedHere: strings, pausedByClose: bool, toldVersion: (v) => v === null || typeof v === 'string', oldFine: (v) => v === null || typeof v === 'string', toldAhead: (v) => v === null || typeof v === 'string', darkFirst: bool,
  opened: (v) => v === null || (typeof v === 'string' && /^#\/(?:agent|pair|version\/new)(?:\/@?[a-z0-9-]{1,60}){2,4}$/i.test(v)),
}

/** Only known choices with a value they can have; throws for anything else. */
export function checkPrefs(v: unknown): Partial<Prefs> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error('no such setting')
  for (const [k, x] of Object.entries(v)) if (!Object.hasOwn(PREFS, k) || !PREFS[k as keyof Prefs](x)) throw new Error(`${k} can’t be set to that`)
  return v as Partial<Prefs>
}

export class Settings {
  private value: Saved
  private readonly file: string
  constructor(file: string) {
    this.file = file
    let raw: Record<string, unknown> = {}
    try { const v: unknown = JSON.parse(readFileSync(file, 'utf8')); if (typeof v === 'object' && v !== null) raw = v as Record<string, unknown> } catch { /* the first start, or a broken file: the defaults */ }
    if (raw.theme === 'system' && raw.darkFirst !== true) delete raw.theme
    const good = Object.entries(VALID).filter(([k, ok]) => k in raw && ok(raw[k])).map(([k]) => [k, raw[k]])
    this.value = { ...DEFAULTS, ...Object.fromEntries(good) }
  }
  get now(): Readonly<Saved> { return this.value }
  set(patch: Partial<Saved>): void {
    this.value = { ...this.value, ...patch }
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(this.value, null, 2), { mode: 0o600 })
    renameSync(tmp, this.file)
  }
}
export const prefsOf = (s: Saved): Prefs => Object.fromEntries(Object.keys(PREFS).map((k) => [k, s[k as keyof Prefs]])) as Prefs
