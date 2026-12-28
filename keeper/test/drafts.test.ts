import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { writeDraft } from '../../engine/src/drafts.ts'
import { parseGenome } from '../src/genes.ts'

test('a draft of an agent is a whole .genome file in its home of its maker, and a later one of the name takes its place without losing it', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'drafts-'))
  const file = writeDraft(home, { name: 'Juno / the first', self: 'You are Juno. You check results.', voice: ['Short.'], skills: ['Read the whole result first.'], beliefs: ['Nothing is right because it sounds right.'] }, 5000)
  assert.equal(file, path.join('drafts', 'Juno  the first.genome'))
  const g = parseGenome(JSON.parse(fs.readFileSync(path.join(home, file), 'utf8')))
  assert.deepEqual([g.name, g.made, g.genes.self, g.genes.voice, g.genes.skills?.[0]?.text, g.genes.beliefs?.length], ['Juno / the first', 5000, 'You are Juno. You check results.', ['Short.'], 'Read the whole result first.', 1])
  writeDraft(home, { name: 'Juno / the first', self: 'You are another.' }, 6000)
  assert.deepEqual(fs.readdirSync(path.join(home, 'drafts')), ['Juno  the first (earlier 1).genome', 'Juno  the first.genome'])
  // the same once more is no other draft
  writeDraft(home, { name: 'Juno / the first', self: 'You are another.' }, 7000)
  assert.equal(fs.readdirSync(path.join(home, 'drafts')).length, 2)
  assert.equal(parseGenome(JSON.parse(fs.readFileSync(path.join(home, file), 'utf8'))).genes.self, 'You are another.')
  // a name can’t lead out of the folder
  assert.equal(writeDraft(home, { name: '../..', self: 'You are nobody.' }, 1), path.join('drafts', 'agent.genome'))
})
