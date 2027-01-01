/** How an extension may arrange the app: the order, the hidden entries and the names of the menu, the order and the hidden kinds
 *  of Home's tiles, and the page the app opens on. Nothing here is code. This file only checks, in sentences a person reads; the
 *  home keeps an arrangement beside the looks (web-looks.ts) and the page applies it (public/lib/own-look.js, app.js, pages/front.js).
 *  The extension format checks the same form for a whole file (extension.ts); here are the names this app knows today. */
export type Arrange = { menu?: { order?: string[]; hide?: string[]; names?: Record<string, string> }; home?: { order?: string[]; hide?: string[] }; first?: string }

/** The entries of the menu that can be moved, hidden or named: Home, Everything, the projects, the agents, How it works. */
export const MENU = ['front', 'work', 'projects', 'agents', 'guide'] as const
/** The kinds of tiles on Home (public/pages/front.js KINDS). What waits for the person is never hidden. */
export const HOME = ['waits', 'agents', 'projects', 'trainings', 'better', 'planned', 'extensions'] as const
/** The pages the app can open on. */
export const FIRST = ['front', 'work', 'agents', 'projects', 'talk', 'whiteboards'] as const
const NAME = 30, PAGE = /^[a-z][a-z0-9-]{0,29}$/
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const names = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 40 && v.every((x) => typeof x === 'string' && PAGE.test(x))

/** What is wrong with an arrangement, in sentences. An empty list: the home takes it. Names the app does not know are left out
 *  (tidyArrange), not refused: a later app may know them. */
export function arrangeProblems(v: unknown): string[] {
  if (!isObj(v)) return ['"arrange" says how the menu, Home or the first page change. This one says nothing of that.']
  const out: string[] = [], extra = Object.keys(v).filter((k) => !['menu', 'home', 'first', 'words'].includes(k))
  if (extra.length) out.push(`"arrange" has a part the app does not know: ${extra[0]}.`)
  if (v.words !== undefined) out.push('This app does not change its words for an extension yet. Take "words" out.')
  for (const k of ['menu', 'home'] as const) {
    const m = v[k]
    if (m === undefined) continue
    if (!isObj(m)) { out.push(`"arrange.${k}" needs "order" or "hide".`); continue }
    for (const l of ['order', 'hide'] as const) if (m[l] !== undefined && !names(m[l])) out.push(`"arrange.${k}.${l}" is a list of page names in small letters, at most 40.`)
    if (k === 'home' && names(m.hide) && m.hide.includes('waits')) out.push('What waits for you always stands on Home. Take "waits" out of "arrange.home.hide".')
    if (k === 'menu' && m.names !== undefined && (!isObj(m.names) || !Object.entries(m.names).every(([n, w]) => PAGE.test(n) && typeof w === 'string' && !!w.trim() && w.length <= NAME && !/[<>\u0000-\u001f]/.test(w)))) out.push(`"arrange.menu.names" gives pages a name of at most ${NAME} letters each.`)
  }
  if (v.first !== undefined && !(FIRST as readonly unknown[]).includes(v.first)) out.push(`The app can open on one of: ${FIRST.join(', ')}.`)
  if (!out.length && !says(tidyArrange(v as Arrange)).length) out.push('This arrangement changes nothing this app knows.')
  return out
}
const known = (l: string[] | undefined, among: readonly string[]) => [...new Set((l ?? []).filter((x) => among.includes(x)))]
/** The arrangement with only what this app applies. */
export function tidyArrange(a: Arrange): Arrange {
  const menu = { order: known(a.menu?.order, MENU), hide: known(a.menu?.hide, MENU), names: Object.fromEntries(Object.entries(a.menu?.names ?? {}).filter(([n]) => (MENU as readonly string[]).includes(n)).map(([n, w]) => [n, w.replace(/\s+/g, ' ').trim()])) }
  const home = { order: known(a.home?.order, HOME), hide: known(a.home?.hide, HOME).filter((x) => x !== 'waits') }
  return {
    ...(menu.order.length || menu.hide.length || Object.keys(menu.names).length ? { menu: { ...(menu.order.length ? { order: menu.order } : {}), ...(menu.hide.length ? { hide: menu.hide } : {}), ...(Object.keys(menu.names).length ? { names: menu.names } : {}) } } : {}),
    ...(home.order.length || home.hide.length ? { home: { ...(home.order.length ? { order: home.order } : {}), ...(home.hide.length ? { hide: home.hide } : {}) } } : {}),
    ...(a.first && a.first !== 'front' ? { first: a.first } : {}),
  }
}
/** What an arrangement changes, as the words of a card: "the menu", "Home", "the first page". Empty: nothing. */
export function says(a: Arrange | undefined): string[] { return a ? [...(a.menu ? ['the menu'] : []), ...(a.home ? ['Home'] : []), ...(a.first ? ['the first page'] : [])] : [] }
