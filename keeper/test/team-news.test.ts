import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chat, type Life } from '../src/chat.ts'
import { membersOf, teamNews, TEAM_ABOUT, TEAM_YES } from '../src/team-news.ts'

const DAY = 86_400_000
function world() {
  const dir = mkdtempSync(join(tmpdir(), 'teams-')), now = { t: Date.UTC(2026, 11, 24) }
  const who = new Map<number, string>([[1, 'Alba'], [2, 'Moss']]), born = new Map<number, string>()
  const people = { ids: () => [...who.keys()], name: (id: number) => who.get(id) ?? null, bornAs: (id: number) => born.get(id) ?? null, life: (id: number) => (who.has(id) ? { id: 1, bornAt: 0, alone: false } : undefined) }
  const chat = new Chat(join(dir, 'chat.db'), () => now.t, people), me: Life = { creature: 1, life: 1 }
  const team = (members: object[]) => {
    const id = chat.newFileId(), data = JSON.stringify({ format: 'evoflock-team', v: 1, members })
    writeFileSync(chat.fileAt(id), data)
    chat.askPair(1, { text: 'These?', answers: [TEAM_YES, 'Change something'], files: [{ name: 'team.team', data: Buffer.from(data) }], brief: { about: TEAM_ABOUT } })
    return chat.questions().at(-1)!
  }
  let seen = 0
  const told = () => { const v = chat.next(me, seen, 0); seen = v.seen; return v.events.filter((e) => e.kind === 'answer').map((e) => [e.text, e.wakes]) as [string, boolean][] }
  return { chat, people, who, born, now, team, told, look: () => { teamNews(chat, people); return told() } }
}
const TEAM = [{ name: 'Alba', does: 'Leads', from: 'here' }, { name: 'Moss', does: 'Draws', from: 'here' }, { name: 'Builder', does: 'Builds', from: 'draft', file: 'Builder.genome' }, { name: 'Vesper', does: 'Reads', from: 'site' }]

test('after a yes to a team its agent hears who is missing, once, and is woken when the last one has come', () => {
  const w = world(), q = w.team(TEAM)
  assert.deepEqual(w.look(), [], 'nothing before the yes')
  w.chat.say(q.room, { text: TEAM_YES, answers: q.id })
  w.told()
  const [first, ...more] = w.look()
  assert.deepEqual([more, first![1]], [[], false])
  assert.match(first![0], /Here: Alba and Moss\. Missing: Builder \(a draft, not awake yet\) and Vesper \(on evoflock\.com, not brought in yet\)\. Only your person .*what needs Builder and Vesper waits/)
  assert.deepEqual(w.look(), [])
  w.who.set(3, 'builder')
  assert.deepEqual(w.look(), [], 'one is still missing')
  w.who.set(4, 'Vesper')
  const [all] = w.look()
  assert.deepEqual([all![1], /everyone .* is here: Alba, Moss, Builder and Vesper/.test(all![0])], [true, true])
  w.who.delete(4)
  assert.deepEqual([w.look(), w.chat.teams()], [[], []])
})

test('nothing is said of a team that is whole, of another answer, or long after the yes', () => {
  const w = world(), whole = w.team(TEAM.slice(0, 2))
  w.chat.say(whole.room, { text: TEAM_YES, answers: whole.id })
  const other = w.team(TEAM)
  w.chat.say(other.room, { text: 'Change something', answers: other.id })
  w.told()
  assert.deepEqual([w.look(), w.chat.teams()], [[], []])
  const old = w.team(TEAM)
  w.chat.say(old.room, { text: TEAM_YES, answers: old.id })
  w.told()
  w.now.t += 15 * DAY
  assert.deepEqual(w.look(), [])
  assert.deepEqual([membersOf('{'), membersOf('{"format":"x"}'), membersOf(null)], [null, null, null])
})

test('a draft that got another name when it was woken is not missing, and its agent hears how it is called now', () => {
  const w = world(), q = w.team(TEAM.slice(0, 3))
  w.chat.say(q.room, { text: TEAM_YES, answers: q.id })
  w.told()
  assert.match(w.look()[0]![0], /Missing: Builder/)
  w.who.set(3, 'Rex'); w.born.set(3, 'Builder')
  assert.match(w.look()[0]![0], /everyone .* is here: Alba, Moss and Builder \(now called Rex\)\./)
  assert.deepEqual(w.chat.teams(), [])
})
