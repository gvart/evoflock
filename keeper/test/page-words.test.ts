import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'

const at = (...p: string[]) => join(import.meta.dirname, '..', ...p)
/** The files of a folder of the pages, and of the folders in it; the fonts and sounds are not text. */
const pages = (...p: string[]) => readdirSync(at('public', ...p), { recursive: true, encoding: 'utf8' }).filter((f) => extname(f) && !['.woff2', '.mp3'].includes(extname(f))).map((f) => at('public', ...p, f))
/** A file's lines without its comments. */
const lines = (file: string) => readFileSync(file, 'utf8').replace(/<!--[^]*?-->|\/\*[^]*?\*\//g, '').split('\n').map((l) => l.replace(/(^|\s)\/\/ .*$/, ''))

test('no text says it runs on a Raspberry Pi: it may be any machine', () => {
  const files = [...pages(), at('src', 'web.ts'), at('src', 'lifecycle.ts')]
  for (const f of files) assert.deepEqual(lines(f).filter((l) => /\bPi\b/.test(l)), [], f)
})

test('no page has the words of the machinery', () => {
  const texts = pages().filter((f) => f.endsWith('.js')).flatMap((f) => (lines(f).join('\n').match(/>[^<>{}=;]*[a-z]{3}[^<>{}=;]*</g) ?? []).map((text) => ({ f, text })))
  assert.ok(texts.length > 30)
  for (const { f, text } of texts) assert.doesNotMatch(text, /\brelay\b|\bPi\b|\bMCP\b|\brunner\b|\bharness\b|\bdaemon\b|\btoken\b/i, `${f}: ${text}`)
})
