/** For somebody who writes an extension: `npm run check-extension -- <its folder>` in keeper/ says what a home would say
 *  when the extension is added, before anything is public. It checks the file as one from a repository, compares the
 *  files of its own pages and of its program with the sha256 the file names (and prints the right one to paste), and
 *  says what it reaches and changes. It asks nobody anything and writes nothing. */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readExtension, reach } from './extension.ts'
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

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = check(process.argv[2] ?? '.')
  console.log(r.lines.join('\n'))
  process.exit(r.ok ? 0 : 1)
}
