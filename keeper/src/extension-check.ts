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
const wants = (r: Read): string[] => { const out = new Set<string>(), walk = (v: unknown): void => { if (typeof v === 'string') for (const m of v.matchAll(/\{(\w+)\}/g)) out.add(m[1]!); else if (v && typeof v === 'object') Object.values(v).forEach(walk) }; walk(r.input); return [...out] }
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
  ] }
}

/** `--run`: starts the extension's program here (not in the closed box: this is the writer's own code on the writer's own
 *  computer) and asks it what a home would ask: its tools, every read that is asked by itself, and for each card the read
 *  of one link that the program itself gave. Says what came back, and what a home would miss. */
export async function tryProgram(at: string): Promise<{ ok: boolean; lines: string[] }> {
  const first = check(at)
  if (!first.ok) return first
  const file = statSync(at).isDirectory() ? join(at, FILE) : at, dir = dirname(resolve(file)), e = JSON.parse(readFileSync(file, 'utf8')) as Extension
  if (!e.program) return { ok: true, lines: [...first.lines, '  It brings no program, so there is nothing to run here. Its reads are asked of the service it connects to.'] }
  const boxes = new Boxes({ runtime: 'none', image: 'none', memoryLimit: false, spawn: () => spawn(e.program!.run[0] === 'node' ? process.execPath : e.program!.run[0]!, e.program!.run.slice(1), { cwd: dir, stdio: ['pipe', 'pipe', 'inherit'] }) })
  const lines: string[] = [], wrong: string[] = [], short = (v: unknown) => { const t = JSON.stringify(v); return t.length > 160 ? `${t.slice(0, 160)}…` : t }
  try {
    const tools = await boxes.tools(e.id, dir, e.program)
    lines.push(`Its program answers. Tools: ${tools.map((t) => `${t.name}${t.reads ? ' (reads)' : ' (changes, so only a button may use it)'}`).join(', ') || 'none'}`)
    const links: string[] = []
    const ask = async (name: string, r: Read, vars: Vars): Promise<Item[] | null> => {
      const tool = tools.find((t) => t.name === r.tool)
      if (!tool) { wrong.push(`reads.${name}.tool: the program has no tool "${r.tool}". It has: ${tools.map((t) => t.name).join(', ')}`); return null }
      if (!tool.reads) { wrong.push(`reads.${name}.tool: "${r.tool}" does not say that it only reads, so a home will not ask it by itself. In tools/list give it "annotations": { "readOnlyHint": true }`); return null }
      let got: unknown
      try { got = answerOf(await boxes.use(e.id, dir, e.program!, r.tool!, fill(r.input ?? {}, vars))) } catch (err) { wrong.push(`reads.${name}: the program answered with an error: ${(err as Error).message}`); return null }
      const { items } = shape(r, got)
      if (!items.length) { wrong.push(`reads.${name}: nothing came of it. The program answered ${short(got)}${r.items && r.items !== '.' ? `, and "items" looks for a list at "${r.items}"` : ''}`); return items }
      for (const [k, path] of Object.entries(r.pick)) if (!items.some((x) => x[k] !== undefined)) wrong.push(`reads.${name}.pick.${k}: no item has "${path}". An item has: ${Object.keys((Array.isArray(r.items && r.items !== '.' ? atPath(got, r.items) : got) ? (r.items && r.items !== '.' ? atPath(got, r.items) as unknown[] : got as unknown[])[0] : got) as object ?? {}).join(', ')}`)
      for (const x of items) if (typeof x.link === 'string') links.push(x.link)
      return items
    }
    for (const [name, ways] of Object.entries(e.reads ?? {})) {
      const r = (Array.isArray(ways) ? ways[0] : ways) as Read
      if (!r?.tool) continue
      if (wants(r).length) { lines.push(`  reads.${name}: wants {${wants(r).join('}, {')}}, so it is asked when a card or a search gives that`); continue }
      const items = await ask(name, r, {})
      if (items?.length) lines.push(`  reads.${name}: ${items.length} ${items.length === 1 ? 'item' : 'items'}, the first is ${short(items[0])}`)
    }
    for (const [i, card] of (e.cards ?? []).entries()) {
      if (!card.link) continue
      const link = links.find((l) => linked(card, l))
      if (!link) { lines.push(`  cards.${i}: none of the links your reads gave (${links.length}) fits "${card.link}", so it was not tried. Pick a "link" in a read to try a card here`); continue }
      const vars = linked(card, link)!, name = Array.isArray(card.read) ? card.read[0] : card.read, ways = name ? (e.reads ?? {})[name] : undefined, r = (Array.isArray(ways) ? ways[0] : ways) as Read | undefined
      if (!r?.tool || !name) continue
      const items = await ask(name, r, vars)
      if (items?.length) lines.push(`  cards.${i}: the link ${link} gives ${short(vars)}, and its card is filled from ${short(items[0])}`)
    }
  } catch (err) { wrong.push(`The program did not answer as a tool server: ${(err as Error).message}. It is spoken to through its input and output, one JSON message a line: docs/examples/shelf/server.js is one to copy`) } finally { boxes.end() }
  return wrong.length ? { ok: false, lines: [...lines, `${wrong.length === 1 ? 'One thing' : `${wrong.length} things`} a home would miss:`, ...wrong.map((w) => `  ${w}`)] } : { ok: true, lines: [...first.lines, ...lines] }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const said = process.argv.slice(2), run = said.includes('--run'), at = said.find((x) => x !== '--run') ?? '.'
  const r = run ? await tryProgram(at) : check(at)
  console.log(r.lines.join('\n'))
  process.exit(r.ok ? 0 : 1)
}
