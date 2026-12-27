import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const PUBLIC = join(import.meta.dirname, '../public')
/** The classes a rule of this file begins with: what it styles wherever it stands. */
function begins(file: string): Set<string> {
  const css = readFileSync(join(PUBLIC, file), 'utf8').replace(/\/\*.*?\*\//gs, ''), out = new Set<string>()
  for (const [, rule] of css.matchAll(/([^{}]+)\{/g)) for (const one of rule!.split(',')) { const name = /^\s*\.([a-zA-Z][\w-]*)/.exec(one)?.[1]; if (name && name !== 'm') out.add(name) }
  return out
}

test('the styles of the chat, which are on every page, take no name that a page has for something else', () => {
  const chat = begins('chat.css'), both: string[] = []
  for (const f of readdirSync(join(PUBLIC, 'pages')).filter((x) => x.endsWith('.css'))) for (const name of begins(join('pages', f))) if (chat.has(name)) both.push(`${f} .${name}`)
  // boxes over a page are shared on purpose, and the box to write in is drawn by the page Talk
  assert.deepEqual(both.filter((x) => !x.endsWith(' .dlg') && x !== 'talk.css .cmp'), [])
})
