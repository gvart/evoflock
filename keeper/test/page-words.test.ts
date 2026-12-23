import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const at = (...p: string[]) => join(import.meta.dirname, '..', ...p)
/** A file's lines without its comments. */
const lines = (file: string) => readFileSync(file, 'utf8').replace(/<!--[^]*?-->|\/\*[^]*?\*\//g, '').split('\n').map((l) => l.replace(/(^|\s)\/\/ .*$/, ''))

test('no text says it runs on a Raspberry Pi: it may be any machine', () => {
  const files = [...readdirSync(at('public')).map((f) => at('public', f)), at('src', 'web.ts'), at('src', 'lifecycle.ts')]
  for (const f of files) assert.deepEqual(lines(f).filter((l) => /\bPi\b/.test(l)), [], f)
})

test('the page of the models has none of the words of the machinery, and says nowhere that no money is counted yet', () => {
  const words = ['models.js', 'money.js'].flatMap((f) => lines(at('public', f))).join('\n').match(/'(?:[^'\\\n]|\\.)*'|`[^`]*`/g)!.filter((t) => / /.test(t) && !/^.\/api\//.test(t))
  assert.ok(words.length > 100)
  // "API key" is what the providers call it; a memory and a price are given in tokens, as on their own pages
  for (const w of words) assert.doesNotMatch(w.replace(/API key/g, ''), /\brelay\b|\bPi\b|\bMCP\b|\brunner\b|\bharness\b|\bAPI\b|counts money yet/i, w)
  assert.deepEqual(words.filter((w) => /token/i.test(w)).filter((w) => !/million tokens|Above how many tokens|above \$\{[^}]+\} tokens|in tokens|16,000 tokens/.test(w)), [])
})
