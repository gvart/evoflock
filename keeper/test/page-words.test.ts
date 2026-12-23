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
