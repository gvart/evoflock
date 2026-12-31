/** The look an extension may give the app: other values for colours and corners that the app has names for (public/tokens.css),
 *  for dark and for light. Nothing here is code and nothing is fetched: a value is a colour such as #1B222C or a length such as 12px,
 *  and whatever else is refused. A look that would make the app hard to read is refused too. This file only checks; the home keeps
 *  looks (app-looks.ts) and the page applies them (public/lib/own-look.js). */
export type Side = Record<string, string>
export type Look = { dark?: Side; light?: Side }
export type Facts = { /** how many values it changes, both sides together */ changes: number; /** the weakest text on its ground, as x to 1 */ contrast: number; /** six colours to show it by, as it is in dark and in light */ shows: Record<'dark' | 'light', string[]> }

/** The colours an extension may set. */
export const COLOURS = ['bg', 'surface', 'raised', 'raised-2', 'press', 'line', 'edge', 'edge-hi', 'field', 'quiet', 'nav', 't1', 't2', 't3', 'acc', 'acc-hi', 'ok', 'warn', 'danger', 'key', 'key-hi', 'key-t', 'sky-1', 'sky-2', 'sky-3', 'sky-4', 'hill-1', 'hill-2'] as const
/** The corners, with the most each may be. */
export const CORNERS: Record<string, number> = { 'r-1': 16, 'r-2': 24, 'r-3': 32 }
const SIDES = ['dark', 'light'] as const
const COLOUR = /^#[0-9a-fA-F]{6}$/, LENGTH = /^(\d{1,2})px$/
/** Text on a ground must reach this, as everywhere in the app. */
export const READABLE = 4.5
/** What says "on", "fine", "needs you" and "broken" is seen as a mark too, so it needs less, and must stay apart from the others. */
const MARK = 3, APART = 25
const TEXT = ['t1', 't2', 't3'], GROUND = ['bg', 'surface', 'raised'], MEANS = ['acc', 'ok', 'warn', 'danger']

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
const lum = (hex: string) => { const [r, g, b] = rgb(hex).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b }
/** How well one colour reads on another, from 1 to 21. */
export function contrast(a: string, b: string): number { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
/** The hue of a colour in degrees, or null for a grey. */
export function hue(hex: string): number | null {
  const [r, g, b] = rgb(hex), max = Math.max(r, g, b), d = max - Math.min(r, g, b)
  if (d < 0.08) return null
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return (h * 60 + 360) % 360
}
const between = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d }

/** The app's own values of the names above, read from its tokens.css: {dark, light}. The light side lists only what differs. */
export function baseOf(css: string): Required<Look> {
  const side = (from: RegExp) => { const out: Side = {}, body = from.exec(css)?.[1] ?? ''; for (const [, name, value] of body.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) if (!(name! in out)) out[name!] = value!.trim(); return out }
  const dark = side(/:root,\s*\[data-theme="dark"\]\s*\{([^}]*)\}/), size = side(/:root\s*\{\s*--f-text([^}]*)\}/)
  for (const r of Object.keys(CORNERS)) if (size[r]) dark[r] = size[r]!
  return { dark, light: { ...dark, ...side(/\[data-theme="light"\]\s*\{([^}]*)\}/) } }
}

/** What is wrong with a look, in sentences a person can read; none when it can be used. `base`: the app's own values. */
export function problems(look: unknown, base: Required<Look>): string[] {
  const out: string[] = []
  if (!look || typeof look !== 'object' || Array.isArray(look)) return ['A look is a list of values for "dark", for "light", or for both.']
  const l = look as Record<string, unknown>
  for (const k of Object.keys(l)) if (!(SIDES as readonly string[]).includes(k)) out.push(`A look has "dark" and "light", not "${k.slice(0, 40)}".`)
  if (!SIDES.some((s) => l[s] && typeof l[s] === 'object' && Object.keys(l[s] as object).length)) out.push('It changes nothing.')
  for (const s of SIDES) {
    const side = l[s]
    if (side === undefined) continue
    if (!side || typeof side !== 'object' || Array.isArray(side)) { out.push(`"${s}" is a list of names with their values.`); continue }
    const set: Side = {}
    for (const [name, value] of Object.entries(side as Record<string, unknown>)) {
      const colour = (COLOURS as readonly string[]).includes(name), most = CORNERS[name]
      if (!colour && most === undefined) out.push(`The app has no colour or corner called "${name.slice(0, 40)}".`)
      else if (typeof value !== 'string' || !(colour ? COLOUR.test(value) : LENGTH.test(value))) out.push(colour ? `"${name}" needs a colour such as #1B222C.` : `"${name}" needs a length such as 12px.`)
      else if (!colour && Number(LENGTH.exec(value)![1]) > most!) out.push(`"${name}" can be ${most}px at most.`)
      else set[name] = value
    }
    const now = { ...base[s], ...set }, name = s === 'dark' ? 'the dark look' : 'the light look'
    for (const t of TEXT) for (const g of GROUND) if (COLOUR.test(now[t] ?? '') && COLOUR.test(now[g] ?? '') && contrast(now[t]!, now[g]!) < READABLE) out.push(`In ${name}, the text "${t}" can't be read well on "${g}": ${contrast(now[t]!, now[g]!).toFixed(1)} to 1, and it needs ${READABLE}.`)
    if (COLOUR.test(now.key ?? '') && COLOUR.test(now['key-t'] ?? '') && contrast(now['key-t']!, now.key!) < READABLE) out.push(`In ${name}, the words on a button can't be read well.`)
    for (const m of MEANS) if (COLOUR.test(now[m] ?? '') && COLOUR.test(now.surface ?? '') && contrast(now[m]!, now.surface!) < MARK) out.push(`In ${name}, "${m}" is hard to see on a card.`)
    for (let i = 0; i < MEANS.length; i++) for (let j = i + 1; j < MEANS.length; j++) {
      const a = hue(now[MEANS[i]!] ?? ''), b = hue(now[MEANS[j]!] ?? '')
      if (a === null || b === null || between(a, b) < APART) out.push(`In ${name}, "${MEANS[i]}" and "${MEANS[j]}" look alike. Each of them means one thing.`)
    }
  }
  return [...new Set(out)].slice(0, 12)
}

/** A checked look with nothing in it but what counts: sides that are set, names in the app's order. */
export function tidy(look: Look): Look {
  const out: Look = {}
  for (const s of SIDES) { const side = look[s]; if (side && Object.keys(side).length) out[s] = Object.fromEntries([...COLOURS, ...Object.keys(CORNERS)].filter((n) => n in side).map((n) => [n, side[n]!.toUpperCase().replace('PX', 'px')])) }
  return out
}

/** What a card says of a look: how much it changes, how well its weakest text reads, and colours to show it by. */
export function factsOf(look: Look, base: Required<Look>): Facts {
  let changes = 0, weakest = 21
  for (const s of SIDES) {
    if (!look[s]) continue
    changes += Object.keys(look[s]!).length
    const now = { ...base[s], ...look[s] }
    for (const t of TEXT) for (const g of GROUND) if (COLOUR.test(now[t] ?? '') && COLOUR.test(now[g] ?? '')) weakest = Math.min(weakest, contrast(now[t]!, now[g]!))
  }
  const shows = (side: 'dark' | 'light') => { const now = { ...base[side], ...look[side] }; return ['bg', 'surface', 'raised', 't1', 'acc', 'key'].map((n) => now[n]!).filter((v) => COLOUR.test(v ?? '')) }
  return { changes, contrast: Math.round(weakest * 10) / 10, shows: { dark: shows('dark'), light: shows('light') } }
}
