/** For somebody who writes an extension: `npm run check-extension -- <its folder>` in keeper/ says what a home would say
 *  when the extension is added, before anything is public. It checks the file as one from a repository, compares the
 *  files of its own pages and of its program with the sha256 the file names (and prints the right one to paste), and
 *  says what it reaches and changes. It asks nobody anything and writes nothing. */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { readExtension, reach, type Extension, type Read } from './extension.ts'
import { Boxes } from './extension-box.ts'
import { answerOf, at as atPath, fill, linked, shape, type Item, type Vars } from './extension-read.ts'

/** The names in braces that a read's input wants to be given. */
const wants = (r: Read): string[] => { const out = new Set<string>(), walk = (v: unknown): void => { if (typeof v === 'string') for (const m of v.matchAll(/\{(\w+)\}/g)) out.add(m[1]!); else if (v && typeof v === 'object') Object.values(v).forEach(walk) }; walk(r.input); walk(r.get); return [...out] }
import { arrangeProblems } from './arrange-rules.ts'
import { screenProblems } from './screen-rules.ts'

export const FILE = 'evoflock-extension.json'
/** What is wrong, in lines to read, and what the extension is when nothing is. `at`: its folder, or the file itself. */
export function check(at: string): { ok: boolean; lines: string[] } {
  const file = existsSync(at) && statSync(at).isDirectory() ? join(at, FILE) : at, dir = dirname(resolve(file))
  if (!existsSync(file)) return { ok: false, lines: [`There is no ${FILE} in ${dir}. An extension is a folder with that file; docs/extensions.md says what stands in it, and docs/examples/ has one to copy.`] }
  const text = readFileSync(file, 'utf8'), read = readExtension(text, 'repository'), wrong: string[] = []
  if ('problems' in read) wrong.push(...read.problems.map((p) => (p.at ? `${p.at}: ${p.says}` : p.says)))
  let v: Record<string, any> = {}
  try { const j = JSON.parse(text); if (j && typeof j === 'object' && !Array.isArray(j)) v = j } catch { /* said above */ }
  // the files it names: each must be there, and be the one the file names
  for (const [part, files] of [['frame', v.frame?.files], ['program', v.program?.files]] as const) {
    if (!files || typeof files !== 'object') continue
    for (const [path, sum] of Object.entries(files)) {
      const on = resolve(dir, path)
      if (!on.startsWith(`${dir}/`) || !existsSync(on) || !statSync(on).isFile()) { wrong.push(`${part}.files.${path}: there is no such file beside ${FILE}`); continue }
      const is = createHash('sha256').update(readFileSync(on)).digest('hex')
      if (is !== sum) wrong.push(`${part}.files.${path}: the file changed since its sha256 was written down. Put this in its place: "${is}"`)
    }
  }
  // what "Your app" checks when the file is added by hand, so that one file is good for both ways
  const framed = v.frame?.files && typeof v.frame.files === 'object' ? Object.keys(v.frame.files) : []
  const byHand = [...(v.arrange === undefined ? [] : arrangeProblems(v.arrange)), ...(v.screens === undefined ? [] : screenProblems(v.screens, v.reads, framed))]
  for (const says of byHand) if (!wrong.length) wrong.push(`Added by hand under Extensions, Your app, a home would say: ${says}`)
  if (wrong.length) return { ok: false, lines: [`${wrong.length === 1 ? 'One thing is' : `${wrong.length} things are`} wrong in ${file}:`, ...wrong.map((w) => `  ${w}`)] }
  const e = (read as { extension: import('./extension.ts').Extension }).extension, r = reach(e), app = r.app
  const list = (l: readonly string[]) => (l.length ? l.join(', ') : 'nothing')
  const changes = [app.look ? 'a look' : '', app.arrange ? 'an arrangement' : '', ...app.screens.map((s) => `the screen ${s.name}${s.frame ? ` (its own page ${s.frame})` : ''}${s.replaces ? ` in place of ${s.replaces}` : ''}`)].filter(Boolean)
  return { ok: true, lines: [
    `${e.name} ${e.version} by ${e.maker} is in order.`,
    `  It reaches: ${list(r.hosts)}`,
    `  It reads of the home: ${list(r.own)}`,
    `  It reads by itself: ${list(r.alone)}`,
    `  It changes with a yes: ${list(r.changes)}`,
    `  It changes the app: ${list(changes)}`,
    ...(app.frame?.rights.length ? [`  Its own page asks to see: ${list(app.frame.rights)}`] : []),
    ...(r.program ? ['  It brings a program, which runs in the closed box.'] : []),
    ...(app.frame ? ['  Its own pages are taken only from a file chosen under Extensions, Your app. From a repository a home takes everything else and says that they stay off.'] : []),
    // what the format lets one write and a home does not use yet: said here, so that nobody waits for it in a home
    ...(e.connect.sign === 'key' ? [`  A home asks its person for the key and uses it only to read from ${e.connect.base}: nothing of it can change anything there, and a program does not get the key.`] : []),
    ...(e.mentions?.length ? [`  After @ in the chat box a home offers what ${e.mentions.map((m) => `"${m.search}"`).join(' and ')} ${e.mentions.length === 1 ? 'finds' : 'find'} for the letters typed: each item needs a "title" and an https "link", and the link is what gets written.`] : []),
    ...(e.starts?.some((y) => 'read' in y) ? ['  A home shows each of "starts" on the extension’s row with a switch, and all are off. Its person switches one on and says what should be done, by whom, and how many jobs a day at most. Only what comes after that starts a job, and the agent gets the "title" of the item and its https "link" when that leads to a host among "reaches". An update that changes a start switches it off again.'] : []),
    ...(e.news !== undefined ? ['  A home hands "news" of an extension to no agent: what it reads is for its person’s own screen. The tile on Home says by itself how many of its things are new.'] : []),
  ] }
}

/** `--run`: starts the extension's program here (not in the closed box: this is the writer's own code on the writer's own
 *  computer) and asks it what a home would ask: its tools, every read that is asked by itself, and for each card the read
 *  of one link that the program itself gave. Says what came back, and what a home would miss. */
type Tool = { name: string; reads: boolean }
/** Asks what a home would ask, of whoever answers for the tools: each read, then one card with its buttons. */
async function tryWith(e: Extension, tools: Tool[], use: (tool: string, input: unknown) => Promise<unknown>, who: string): Promise<{ lines: string[]; wrong: string[] }> {
  const lines: string[] = [], wrong: string[] = [], short = (v: unknown) => { const t = JSON.stringify(v); return t.length > 160 ? `${t.slice(0, 160)}…` : t }
  const links: string[] = []
  const ask = async (name: string, r: Read, vars: Vars): Promise<Item[] | null> => {
    // a read by path (a service with a key) is answered under the path as it is asked, or as the read writes it
    const path = r.get === undefined ? undefined : String(fill(r.get, vars))
    const tool = path === undefined ? tools.find((t) => t.name === r.tool) : tools.find((t) => t.name === path) ?? tools.find((t) => t.name === r.get)
    if (!tool && path !== undefined) { wrong.push(`reads.${name}.get: ${who} has no answer for "${path}"${path === r.get ? '' : ` or "${r.get}"`}. It has: ${tools.map((t) => t.name).join(', ')}`); return null }
    if (!tool) { wrong.push(`reads.${name}.tool: ${who} has no tool "${r.tool}". It has: ${tools.map((t) => t.name).join(', ')}`); return null }
    if (!tool.reads) { wrong.push(`reads.${name}.tool: "${r.tool}" does not say that it only reads, so a home will not ask it by itself. In tools/list give it "annotations": { "readOnlyHint": true }`); return null }
    let got: unknown
    try { got = path === undefined ? answerOf(await use(r.tool!, fill(r.input ?? {}, vars))) : await use(tool.name, {}) } catch (err) { wrong.push(`reads.${name}: ${who} answered with an error: ${(err as Error).message}`); return null }
    const { items } = shape(r, got)
    if (!items.length) { wrong.push(`reads.${name}: nothing came of it. ${who[0]!.toUpperCase()}${who.slice(1)} answered ${short(got)}${r.items && r.items !== '.' ? `, and "items" looks for a list at "${r.items}"` : ''}`); return items }
    for (const [k, path] of Object.entries(r.pick)) if (!items.some((x) => x[k] !== undefined)) wrong.push(`reads.${name}.pick.${k}: no item has "${path}". An item has: ${Object.keys((Array.isArray(r.items && r.items !== '.' ? atPath(got, r.items) : got) ? (r.items && r.items !== '.' ? atPath(got, r.items) as unknown[] : got as unknown[])[0] : got) as object ?? {}).join(', ')}`)
    for (const x of items) if (typeof x.link === 'string') links.push(x.link)
    return items
  }
  // what a person chooses once ("Which one?"): here the first that the service names stands in for the person's choice
  const chosen: Vars = {}, got = new Map<string, Item[]>()
  const readOf = (name: string) => { const ways = (e.reads ?? {})[name]; return (Array.isArray(ways) ? ways[0] : ways) as Read | undefined }
  for (const [k, ch] of Object.entries(e.choose ?? {})) {
    const r = readOf(ch.read)
    if (!(r?.tool ?? r?.get) || wants(r).some((w) => chosen[w] === undefined)) continue
    const items = await ask(ch.read, r, chosen)
    if (!items?.length) continue
    got.set(ch.read, items)
    const value = items[0]![ch.value]
    if (value === undefined || value === null) { wrong.push(`choose.${k}.value: the first item of "${ch.read}" has no "${ch.value}", so nothing could be chosen`); continue }
    chosen[k] = String(value)
    lines.push(`  choose.${k}: ${items.length === 1 ? 'the service names one, so nobody is asked' : `a person is asked “${ch.name}?” with ${items.length} to choose from (${items.slice(0, 4).map((x) => String(x[ch.show] ?? x[ch.value])).join(', ')}${items.length > 4 ? ', …' : ''})`}. Tried here with ${short(String(items[0]![ch.show] ?? value))}, as {${k}} = ${short(chosen[k])}`)
  }
  for (const [name, ways] of Object.entries(e.reads ?? {})) {
    const r = (Array.isArray(ways) ? ways[0] : ways) as Read
    if (!(r?.tool ?? r?.get)) continue
    const open = wants(r).filter((w) => chosen[w] === undefined)
    if (open.length) { lines.push(`  reads.${name}: wants {${open.join('}, {')}}, so it is asked when a card or a search gives that`); continue }
    const items = got.get(name) ?? await ask(name, r, chosen)
    if (items) got.set(name, items)
    if (items?.length) lines.push(`  reads.${name}: ${items.length} ${items.length === 1 ? 'item' : 'items'}, the first is ${short(items[0])}`)
  }
  // the tile on Home and the strip of a project, in words: what they would count or list from those answers
  const tally = (items: Item[], by: string) => { const n = new Map<string, number>(); for (const x of items) { const v = String(x[by] ?? 'none'); n.set(v, (n.get(v) ?? 0) + 1) } return [...n].map(([v, c]) => `${c} ${v}`).join(', ') }
  const drawn = (at: string, p: { name?: string; read?: string; show?: string; by?: string }) => {
    const items = p.read ? got.get(p.read) : undefined
    if (!p.read) return
    if (!items) { lines.push(`  ${at}${p.name ? ` “${p.name}”` : ''}: its read "${p.read}" was not asked here, so it is not shown`); return }
    lines.push(`  ${at}${p.name ? ` “${p.name}”` : ''}: ${p.by && items.length ? `${p.show === 'board' ? 'a board with the columns' : 'counts'} ${tally(items, p.by)}` : `${items.length} ${items.length === 1 ? 'line' : 'lines'}${items.length ? `, the first says ${short(String(Object.values(items[0]!)[0]))}` : ''}`}`)
    if (p.by && items.length && !items.some((x) => x[p.by!] !== undefined)) wrong.push(`${at}.by: the read "${p.read}" picks no "${p.by}", so there is nothing to count by`)
  }
  if (e.widget) drawn('widget', e.widget as never)
  if (e.panel) for (const [i, part] of ((e.panel as { parts?: unknown[] }).parts ?? [e.panel]).entries()) drawn((e.panel as { parts?: unknown[] }).parts ? `panel.parts.${i}` : 'panel', part as never)
  for (const [i, card] of (e.cards ?? []).entries()) {
    if (!card.link) continue
    const link = links.find((l) => linked(card, l))
    if (!link) { lines.push(`  cards.${i}: none of the links your reads gave (${links.length}) fits "${card.link}", so it was not tried. Pick a "link" in a read to try a card here`); continue }
    const vars = { ...chosen, ...linked(card, link)! }, name = Array.isArray(card.read) ? card.read[0] : card.read, ways = name ? (e.reads ?? {})[name] : undefined, r = (Array.isArray(ways) ? ways[0] : ways) as Read | undefined
    if (!(r?.tool ?? r?.get) || !name) continue
    const items = await ask(name, r, vars)
    if (!items?.length) continue
    lines.push(`  cards.${i}: the link ${link} gives ${short(vars)}, and its card is filled from ${short(items[0])}`)
    // its buttons, as a person would meet them under this card
    const all: Vars = { ...vars, link, ...items[0] }, words = (v: string) => String(fill(v, all))
    for (const [j, b] of (card.buttons ?? []).entries()) {
      const at = `  cards.${i}.buttons.${j} “${b.name}”`
      if (b.if !== undefined && !all[b.if]) { lines.push(`${at}: not shown here, since "${b.if}" is ${all[b.if] === undefined ? 'not picked by the read' : 'empty or no'}`); if (all[b.if] === undefined) wrong.push(`cards.${i}.buttons.${j}.if: the read "${name}" picks no "${b.if}", so this button would never show`); continue }
      if (b.tool) {
        const tool = tools.find((t) => t.name === b.tool)
        if (!tool) wrong.push(`cards.${i}.buttons.${j}.tool: ${who} has no tool "${b.tool}". It has: ${tools.map((t) => t.name).join(', ')}`)
        lines.push(`${at}: asks “${b.name} at ${e.name}, in your name?”, and after the yes uses ${b.tool} with ${short(fill(b.input ?? {}, all))}. It is not used here`)
      } else if (b.job) lines.push(`${at}: writes into the chat box: ${words(b.job)}`)
      else if (b.open) { const to = words(b.open); lines.push(`${at}: opens ${to}`); if (!/^https:\/\//.test(to)) wrong.push(`cards.${i}.buttons.${j}.open: "${to}" is no https address, so the button is left out`) }
    }
  }
  return { lines, wrong }
}
const told = (first: { lines: string[] }, r: { lines: string[]; wrong: string[] }) => r.wrong.length ? { ok: false, lines: [...r.lines, `${r.wrong.length === 1 ? 'One thing' : `${r.wrong.length} things`} a home would miss:`, ...r.wrong.map((w) => `  ${w}`)] } : { ok: true, lines: [...first.lines, ...r.lines] }

/** What stands in for a service one signs in to: `answers.json` beside the file, `{ "<tool>": <what it answers> }`. A tool
 *  whose name is also under "changes" (a list) is one that changes something. */
export const ANSWERS = 'answers.json'
/** Tries an extension as a home would use it: with its program when it brings one, otherwise with the answers written
 *  beside it. Nothing outside this computer is asked. */
export async function tryProgram(at: string): Promise<{ ok: boolean; lines: string[] }> {
  const first = check(at)
  if (!first.ok) return first
  const file = statSync(at).isDirectory() ? join(at, FILE) : at, dir = dirname(resolve(file)), e = JSON.parse(readFileSync(file, 'utf8')) as Extension
  if (!e.program) {
    const from = join(dir, ANSWERS)
    // nothing of a service is read: there is nothing to try here
    if (!Object.values(e.reads ?? {}).some((w) => (Array.isArray(w) ? w : [w]).some((r) => (r as Read)?.tool ?? (r as Read)?.get))) return first
    if (!existsSync(from)) return { ok: true, lines: [...first.lines, `  It brings no program, so there is nothing to run here. To try its reads, cards and buttons without the service, write ${ANSWERS} beside it: ${e.connect.sign === 'key' ? '{ "<path of a read>": <what the service answers there> }, with the path as the read writes it ("/harbours/{id}") or as it is asked ("/harbours/kiel"). docs/examples/harbour-weather has one.' : '{ "<tool>": <what the tool answers>, "changes": ["<tools that change something>"] }. docs/examples/errands has one.'}`] }
    let said: Record<string, unknown>
    try { said = JSON.parse(readFileSync(from, 'utf8')); if (!said || typeof said !== 'object' || Array.isArray(said)) throw new Error('not tools with their answers') } catch (err) { return { ok: false, lines: [`${ANSWERS} cannot be read: ${(err as Error).message}. It is { "<tool>": <what the tool answers> }`] } }
    const changes = Array.isArray(said.changes) ? said.changes.map(String) : [], tools = [...Object.keys(said).filter((k) => k !== 'changes').map((name) => ({ name, reads: true })), ...changes.map((name) => ({ name, reads: false }))]
    const r = await tryWith(e, tools, async (tool) => said[tool], ANSWERS)
    return told(first, { ...r, lines: [`Tried with ${ANSWERS}, not with the service: ${tools.map((t) => `${t.name}${t.reads ? '' : ' (changes)'}`).join(', ') || 'no tools'}. ${e.connect.sign === 'key' ? 'In a home each is a GET below the address, with the person’s key.' : 'Whether the real tools say that they only read is not known here.'}`, ...r.lines] })
  }
  const boxes = new Boxes({ runtime: 'none', image: 'none', memoryLimit: false, spawn: () => spawn(e.program!.run[0] === 'node' ? process.execPath : e.program!.run[0]!, e.program!.run.slice(1), { cwd: dir, stdio: ['pipe', 'pipe', 'inherit'] }) })
  try {
    const tools = await boxes.tools(e.id, dir, e.program)
    const r = await tryWith(e, tools, (tool, input) => boxes.use(e.id, dir, e.program!, tool, input), 'the program')
    return told(first, { ...r, lines: [`Its program answers. Tools: ${tools.map((t) => `${t.name}${t.reads ? ' (reads)' : ' (changes, so only a button may use it)'}`).join(', ') || 'none'}`, ...r.lines] })
  } catch (err) { return told(first, { lines: [], wrong: [`The program did not answer as a tool server: ${(err as Error).message}. It is spoken to through its input and output, one JSON message a line: docs/examples/shelf/server.js is one to copy`] }) } finally { boxes.end() }
}

/** What a page of one's own is told in this try, for each right it names: a few made-up agents and pieces of work, shaped as the app sends them. */
export const SAMPLE = {
  agents: [{ name: 'Echo', state: 'awake' }, { name: 'Moss', state: 'asleep' }, { name: 'Pip', state: 'working' }],
  work: [{ text: 'Cut the film to one minute', by: 'Echo', state: 'running', at: 1_800_000_000_000 }, { text: 'Read the numbers of last week', by: 'Pip', state: 'done', at: 1_799_990_000_000 }],
}
const COLOURS = 'look=dark&bg=%230b0d12&text=%23eceae4&quiet=%239a9aa2&line=%23262a33&acc=%237db4ff'
/** Opens each page the extension wrote itself (`frame`) as the app would: closed in, with the app's colours in its address,
 *  then told what its rights name. Says what the page shows before and after, what it asked the network for (which never
 *  comes in a home), and what it threw. Needs the browser of the page tests; without one it says how to get it. Only for
 *  a folder on this computer: nothing here takes a page from a repository. */
export async function tryPages(at: string): Promise<{ ok: boolean; lines: string[] }> {
  const first = check(at)
  if (!first.ok) return first
  const file = statSync(at).isDirectory() ? join(at, FILE) : at, dir = dirname(resolve(file)), e = JSON.parse(readFileSync(file, 'utf8')) as Extension
  const screens = (e.screens ?? []).filter((x) => typeof x.frame === 'string')
  if (!screens.length) return { ok: true, lines: ['  It brings no page of its own, so there is none to open.'] }
  let browser
  try { const { chromium } = await import('playwright'); browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) }
  catch (err) { return { ok: true, lines: [`  Its pages were not opened: no browser for it here (${(err as Error).message.split('\n')[0]}). In keeper/: npx playwright install chromium, or set CHROMIUM to one.`] } }
  const lines: string[] = [], wrong: string[] = [], rights = e.frame?.rights ?? [], short = (t: string) => { const one = t.replace(/\s+/g, ' ').trim(); return one.length > 200 ? `${one.slice(0, 200)}…` : one }
  const TYPES: Record<string, string> = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', png: 'image/png', jpg: 'image/jpeg', svg: 'image/svg+xml', json: 'application/json', woff2: 'font/woff2' }
  try {
    for (const [i, x] of screens.entries()) {
      const here = `screens.${(e.screens ?? []).indexOf(x)} “${x.name}” (${x.frame})`, page = await browser.newPage({ viewport: { width: 900, height: 600 } }), asked: string[] = [], threw: string[] = []
      page.on('pageerror', (err) => threw.push(err.message))
      await page.route('**/*', (route) => {
        const u = new URL(route.request().url()), name = decodeURIComponent(u.pathname.slice(1))
        // only the files the extension names are there, as in a home; everything else never comes
        if (u.origin === 'https://page.invalid' && Object.hasOwn(e.frame?.files ?? {}, name) && existsSync(join(dir, name))) return route.fulfill({ body: readFileSync(join(dir, name)), contentType: TYPES[name.split('.').pop() ?? ''] ?? 'application/octet-stream' })
        asked.push(route.request().url()); return route.abort()
      })
      await page.goto(`https://page.invalid/${encodeURIComponent(String(x.frame))}?${COLOURS}`).catch((err: Error) => threw.push(err.message.split('\n')[0]!))
      const says = async () => short(await page.evaluate(() => document.body?.innerText ?? ''))
      const before = await says()
      lines.push(`  ${here}: opened. Before it is told anything it says: ${before ? `“${before}”` : 'nothing'}`)
      if (rights.length) {
        const told = { evoflock: 'home', ...Object.fromEntries(rights.filter((r) => r in SAMPLE).map((r) => [r, SAMPLE[r as keyof typeof SAMPLE]])) }
        await page.evaluate((m) => window.postMessage(m, '*'), told); await page.waitForTimeout(150)
        const after = await says()
        lines.push(`    told ${rights.map((r) => `${(SAMPLE[r as keyof typeof SAMPLE] ?? []).length} ${r}`).join(' and ')}, as after the person's yes, it says: ${after ? `“${after}”` : 'nothing'}`)
        if (after === before) wrong.push(`${here}: it looks the same after it was told its ${rights.join(' and ')}. A page listens with addEventListener('message', …) for { evoflock: "home", ${rights.map((r) => `${r}: […]`).join(', ')} }`)
      } else lines.push('    it names no rights, so the home tells it nothing')
      for (const a of [...new Set(asked)].slice(0, 5)) wrong.push(`${here}: it asked for ${a.length > 120 ? `${a.slice(0, 120)}…` : a}. A page has no network, and only the files under frame.files are there, so this never comes`)
      for (const t of [...new Set(threw)].slice(0, 5)) wrong.push(`${here}: it threw “${short(t)}”`)
      await page.close()
      if (i >= 4) break
    }
  } finally { await browser.close() }
  return wrong.length ? { ok: false, lines: [...lines, `${wrong.length === 1 ? 'One thing' : `${wrong.length} things`} a person would miss on its pages:`, ...wrong.map((w) => `  ${w}`)] } : { ok: true, lines }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const said = process.argv.slice(2), run = said.includes('--run'), at = said.find((x) => x !== '--run') ?? '.'
  const r = run ? await tryProgram(at) : check(at)
  // with --run, the pages it wrote itself are opened too
  const pages = run && r.ok ? await tryPages(at) : { ok: true, lines: [] }
  console.log([...r.lines, ...pages.lines].join('\n'))
  process.exit(r.ok && pages.ok ? 0 : 1)
}
