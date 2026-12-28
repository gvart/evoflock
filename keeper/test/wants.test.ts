import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseGenome } from '../src/genes.ts'
import { keepWants, kindsBy, lackLines, lackOf, readWants, wantsOf } from '../src/wants.ts'

test('what an agent has to have is read from its file, kept for its life, and compared with the connections it may use', () => {
  const file = (needs: unknown) => parseGenome({ format: 'evoflock-genome', v: 1, name: 'Vesper', made: 1, day: null, generation: 1, genes: { self: 'You are Vesper.' }, needs })
  const g = file({ connections: ['elevenlabs'], programs: ['ffmpeg', ' ffmpeg '], references: ['a recording of the voice'] })
  assert.deepEqual(g.needs, { connections: ['elevenlabs'], programs: ['ffmpeg'], references: ['a recording of the voice'] })
  assert.throws(() => file({ programs: 'ffmpeg' }), /what it needs/)
  assert.throws(() => file({ references: ['x'.repeat(201)] }), /what it needs/)
  assert.equal(wantsOf({ model: { provider: 'local' }, may: [] }), null, 'a model and what is switched off are no wish')
  const dir = mkdtempSync(join(tmpdir(), 'wants-')), w = wantsOf(g.needs)!
  assert.equal(readWants(dir, 1), null)
  keepWants(dir, 1, w)
  assert.deepEqual(readWants(dir, 1), w)
  assert.equal(readWants(dir, 2), null, 'another life in its place has none')
  writeFileSync(join(dir, 'wants.json'), '{"lifeId":1,"programs":[7,"ffmpeg"]}')
  assert.deepEqual(readWants(dir, 1), { programs: ['ffmpeg'] })
  const kinds = kindsBy([{ kind: 'elevenlabs', usable: true, who: [2] }, { kind: 'youtube', usable: false, who: [3] }])
  assert.deepEqual([[...kinds.get(2)!], kinds.get(3)], [['elevenlabs'], undefined], 'one that cannot be used counts for nothing')
  assert.deepEqual(lackOf(w, kinds.get(2)!).connections, [{ kind: 'elevenlabs', name: 'ElevenLabs', has: true }])
  assert.deepEqual(lackOf(w, null).connections[0]!.has, null, 'nobody could say')
  const lines = lackLines('Vesper', lackOf(w, new Set()))
  assert.match(lines[0]!, /Vesper needs a connection of the kind ElevenLabs \(elevenlabs\), and has none/)
  assert.deepEqual(lines.slice(1), ['Vesper needs these programs on its computer: ffmpeg', 'Vesper needs from whoever gives it work: a recording of the voice'])
  assert.deepEqual(lackLines('Vesper', lackOf({ connections: ['elevenlabs'] }, null)), [], 'what is not known is not said')
})
