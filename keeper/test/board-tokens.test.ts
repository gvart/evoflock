import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { boardEnv, creatureOfToken, ensureToken } from '../src/board-tokens.ts'

test('each creature has one token of its own, kept where the board reads it', () => {
  const k = mkdtempSync(join(tmpdir(), 'bt-'))
  const a = ensureToken(k, 2)
  assert.match(a, /^[0-9a-f]{64}$/)
  assert.equal(ensureToken(k, 2), a)
  const b = ensureToken(k, 3)
  assert.notEqual(a, b)
  assert.equal(creatureOfToken(k)(a), 2)
  assert.equal(creatureOfToken(k)(b), 3)
  assert.equal(creatureOfToken(k)('nope'), null)
  assert.equal(statSync(join(k, 'board', 'tokens.json')).mode & 0o777, 0o640)
})

test('its env file gets the board, replacing an older one, keeping the rest', () => {
  const e = boardEnv('CLAUDE_CODE_OAUTH_TOKEN=x\nBOARD_URL=old\nBOARD_TOKEN=old\n', 'http://10.90.2.1:8090', 'abc')
  assert.equal(e, 'CLAUDE_CODE_OAUTH_TOKEN=x\nBOARD_URL=http://10.90.2.1:8090\nBOARD_TOKEN=abc\n')
  assert.equal(boardEnv('', 'u', 't'), 'BOARD_URL=u\nBOARD_TOKEN=t\n')
})
