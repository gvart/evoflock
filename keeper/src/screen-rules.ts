/** The screens an extension may add to the app: pages in the menu, of each agent or on each project's page, made of the app's own blocks, that read only the home's own
 *  things: its agents, its work, what waits for the person, its projects. Nothing here is code. This file only checks, in
 *  sentences a person reads; the home keeps such screens beside the looks (web-looks.ts) and the page draws them from what it
 *  holds (public/pages/xs.js). The extension format checks the same form for a whole file (extension.ts); here is what this app
 *  draws today. */
export const OWN = ['agents', 'work', 'waits', 'projects'] as const
export const SHOWS = ['list', 'board'] as const
/** A part as the home keeps it: what it reads is written out, so that nothing but this is ever looked up. */
export type Part = { name: string; own: (typeof OWN)[number]; show: (typeof SHOWS)[number]; empty?: string }
/** The pages a screen may stand in for: the ones one opens from the menu. What agents ask, Access, the settings and the rest of extension.ts KEPT never are. */
export const STANDS = ['front', 'work', 'agents', 'guide'] as const
export const PLACES = ['menu', 'agent', 'project'] as const
/** `place`: in the menu, as a page of each agent, or on the page of each project. Without one (kept by an older app): the menu. */
/** Either `parts`, or `frame`: one page the extension wrote itself, shown only in the closed frame (web-looks.ts keeps its files). */
export type Screen = { id: string; name: string; frame?: string; place?: (typeof PLACES)[number]; /** the page of the app it stands in for; the original stays one press away */ replaces?: (typeof STANDS)[number]; parts: Part[] }
export const MOST = { screens: 5, parts: 6, name: 30, line: 140 }
const ID = /^[a-z][a-z0-9-]{0,29}$/
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const words = (v: unknown, most: number): string | null => (typeof v === 'string' && !!v.trim() && v.length <= most && !/[<>\u0000-\u001f]/.test(v) ? v.replace(/\s+/g, ' ').trim() : null)

/** What is wrong with the screens of a file, in sentences. `reads`: the file's reads, which the parts name. An empty list: the home takes them. */
export function screenProblems(v: unknown, reads: unknown, framed: readonly string[] = []): string[] {
  if (!Array.isArray(v) || !v.length || v.length > MOST.screens) return [`"screens" is a list of one to ${MOST.screens} screens.`]
  const out: string[] = [], seen = new Set<string>(), stands = new Set<string>(), r = isObj(reads) ? reads : {}
  v.forEach((s, i) => {
    const at = `Screen ${i + 1}`
    if (!isObj(s)) { out.push(`${at} needs an id, a name, a place and parts.`); return }
    if (typeof s.id !== 'string' || !ID.test(s.id) || seen.has(s.id)) out.push(`${at} needs an "id" of its own, in small letters.`); else seen.add(s.id)
    if (!words(s.name, MOST.name)) out.push(`${at} needs a "name" of at most ${MOST.name} letters.`)
    if (!(PLACES as readonly unknown[]).includes(s.place)) out.push(`${at} needs a "place": ${PLACES.join(', ')}.`)
    if (s.frame !== undefined) {
      if (s.parts !== undefined) out.push(`${at} has either "parts" or a "frame", not both.`)
      else if (typeof s.frame !== 'string' || !framed.includes(s.frame) || !/\.html$/.test(s.frame)) out.push(`${at}: its "frame" must be one of the files of "frame", a page that ends in .html.`)
      else if (s.place !== 'menu' || s.replaces !== undefined) out.push(`${at}: a page an extension wrote itself stands in the menu only, and in place of no page of the app.`)
      return
    }
    if (s.replaces !== undefined) {
      if (!(STANDS as readonly unknown[]).includes(s.replaces)) out.push(`${at}: a screen can stand in for one of these pages: ${STANDS.join(', ')}.`)
      else if (s.place !== 'menu') out.push(`${at}: only a screen of the menu stands in for a page.`)
      else if (stands.has(s.replaces as string)) out.push(`${at}: one screen stands in for a page, and "${s.replaces}" has one.`)
      else stands.add(s.replaces as string)
    }
    if (!Array.isArray(s.parts) || !s.parts.length || s.parts.length > MOST.parts) { if (s.frame === undefined) out.push(`${at} needs one to ${MOST.parts} "parts".`); return }
    s.parts.forEach((p, j) => {
      const of = `${at}, part ${j + 1}`
      if (!isObj(p)) { out.push(`${of} needs a name, a read and what to show.`); return }
      if (!words(p.name, MOST.name)) out.push(`${of} needs a "name" of at most ${MOST.name} letters.`)
      if (!(SHOWS as readonly unknown[]).includes(p.show)) out.push(`${of}: this app draws a "list" or a "board" on such a screen so far.`)
      const read = typeof p.read === 'string' ? r[p.read] : undefined
      if (!isObj(read) || !(OWN as readonly unknown[]).includes(read.own) || Object.keys(read).some((k) => k !== 'own')) out.push(`${of}: its "read" must be one of the file's reads that says only "own": ${OWN.join(', ')}.`)
      if (p.empty !== undefined && !words(p.empty, MOST.line)) out.push(`${of}: "empty" is one sentence of at most ${MOST.line} letters.`)
    })
  })
  return out
}
/** The screens as the home keeps them. Only for what screenProblems took. */
export function tidyScreens(v: unknown, reads: unknown): Screen[] {
  const r = reads as Record<string, { own: Part['own'] }>
  return (v as { id: string; name: string; frame?: string; place: Screen['place']; replaces?: Screen['replaces']; parts?: { name: string; read: string; show: Part['show']; empty?: string }[] }[]).map((s) => ({ id: s.id, name: words(s.name, MOST.name)!, place: s.place, ...(s.replaces ? { replaces: s.replaces } : {}), ...(s.frame ? { frame: s.frame } : {}), parts: (s.parts ?? []).map((p) => ({ name: words(p.name, MOST.name)!, own: r[p.read]!.own, show: p.show, ...(p.empty ? { empty: words(p.empty, MOST.line)! } : {}) })) }))
}
/** What the screens of an extension read of the home, for its card: "your agents", "what waits for you". */
export function readsOf(l: Screen[] | undefined): string[] { const say = { agents: 'your agents', work: 'your work', waits: 'what waits for you', projects: 'your projects' }; return [...new Set((l ?? []).flatMap((s) => s.parts.map((p) => p.own)))].map((o) => say[o]) }
/** The files of an extension's own pages: how many, how large together, and which kinds. */
export const FRAME = { files: 20, bytes: 1_000_000, path: /^[\w-][\w.-]*(\/[\w-][\w.-]*){0,7}$/, kinds: /\.(html|css|js|mjs|json|txt|svg|png|jpg|jpeg|gif|webp|avif|woff2?|ttf|otf)$/i }
