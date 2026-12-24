import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'

const at = (...p: string[]) => join(import.meta.dirname, '..', ...p)
/** The files of a folder of the pages, and of the folders in it. */
const pages = (...p: string[]) => readdirSync(at('public', ...p), { recursive: true, encoding: 'utf8' }).filter((f) => extname(f)).map((f) => at('public', ...p, f))
/** A file's lines without its comments. */
const lines = (file: string) => readFileSync(file, 'utf8').replace(/<!--[^]*?-->|\/\*[^]*?\*\//g, '').split('\n').map((l) => l.replace(/(^|\s)\/\/ .*$/, ''))

test('no text says it runs on a Raspberry Pi: it may be any machine', () => {
  const files = [...pages(), at('src', 'web.ts'), at('src', 'lifecycle.ts')]
  for (const f of files) assert.deepEqual(lines(f).filter((l) => /\bPi\b/.test(l)), [], f)
})

test('the page of the models has none of the words of the machinery, and says nowhere that no money is counted yet', () => {
  const words = ['models.js', 'money.js'].flatMap((f) => lines(at('public', f))).join('\n').match(/'(?:[^'\\\n]|\\.)*'|`[^`]*`/g)!.filter((t) => / /.test(t) && !/^.\/api\//.test(t))
  assert.ok(words.length > 100)
  // "API key" is what the providers call it; a memory and a price are given in tokens, as on their own pages
  for (const w of words) assert.doesNotMatch(w.replace(/API key/g, ''), /\brelay\b|\bPi\b|\bMCP\b|\brunner\b|\bharness\b|\bAPI\b|counts money yet/i, w)
  assert.deepEqual(words.filter((w) => /token/i.test(w)).filter((w) => !/million tokens|Above how many tokens|above \$\{[^}]+\} tokens|in tokens|16,000 tokens/.test(w)), [])
})

test('the new look has none of the words of the machinery either', () => {
  const texts = pages('new').filter((f) => f.endsWith('.js')).flatMap((f) => (lines(f).join('\n').match(/>[^<>{}=;]*[a-z]{3}[^<>{}=;]*</g) ?? []).map((text) => ({ f, text })))
  assert.ok(texts.length > 30)
  for (const { f, text } of texts) assert.doesNotMatch(text, /\brelay\b|\bPi\b|\bMCP\b|\brunner\b|\bharness\b|\bdaemon\b|\btoken\b/i, `${f}: ${text}`)
})
