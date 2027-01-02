import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

// "17780 memories" on one page and "20,005 memories" on the next read like two different things.
const from = (file: string, name: string) => {
  const line = readFileSync(new URL(`../public/pages/${file}.js`, import.meta.url), 'utf8').split('\n').find((l) => l.startsWith(`export const ${name} = `))!
  return new Function('KIND', `return ${line.slice(line.indexOf('=') + 1)}`)({ episode: ['memory', 'memories'] }) as (n: number, one: string, more?: string) => string
}
test('a large number of memories is written the same on every page of an agent', () => {
  assert.equal(from('versions-parts', 'count')(17780, 'episode'), '17,780 memories')
  assert.equal(from('versions-parts', 'count')(1, 'episode'), '1 memory')
  assert.equal(from('mix-parts', 'count')(2225, 'belief'), '2,225 beliefs')
  assert.equal(from('story-parts', 'some')(1200, 'day'), '1,200 days')
  assert.equal(from('mind-parts', 'big')(20005, ''), '20,005')
})
