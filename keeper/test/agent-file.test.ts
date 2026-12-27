import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as m from '../public/lib/agent-file.js'

const item = (text: string) => ({ text, strength: 0.5, valence: 0 })
const genes = { self: 'I read maps for people in a hurry. I check the scale first.\nI say when I am not sure.', nature: { curious: 90, careful: 50, playful: 50, talkative: 10, restless: 80 }, voice: ['short sentences'], beliefs: [item('A map is a promise.')], skills: [item('I read a contour map.'), item('I compare\nthree routes.')], likes: [item('Rain.')], dreams: [item('To see the sea.')], memories: [item('Ada came by.')] }
const o = { name: 'Alba', about: 'Plans trips.', from: 'From Evoflock, 2026-12-25', genes }
const text = (tool: string, more = {}) => m.agentFile(tool, { ...o, ...more }).files[0]!.text

test('one text, and a frame for each tool', () => {
  const body = 'You are Alba. What follows is in your own words.\n\n## Who I am\nI read maps for people in a hurry. I check the scale first.\nI say when I am not sure.\n\n## My nature\nI am curious, of few words and restless.\n\n## How I speak\n- short sentences\n\n## What I believe\n- A map is a promise.\n\n## What I can do\n- I read a contour map.\n- I compare three routes.\n'
  assert.equal(text('claude-code'), `---\nname: alba\ndescription: "Plans trips."\n# From Evoflock, 2026-12-25\n---\n${body}`)
  assert.equal(text('codex'), `# From Evoflock, 2026-12-25\nname = "alba"\ndescription = "Plans trips."\ndeveloper_instructions = """\n${body}"""\n`)
  assert.match(text('opencode'), /\nmode: all\n/)
  for (const t of m.TOOLS) { assert.ok(text(t.id).includes(body), t.id); for (const no of ['Rain', 'sea', 'Ada']) assert.ok(!text(t.id).includes(no), `${t.id}: ${no}`) }
  assert.deepEqual(m.TOOLS.map((t) => m.agentFile(t.id, o).name), ['alba.md', 'alba.md', 'alba.toml', 'alba.agent.md', 'alba.md', 'alba.zip', 'alba.md', 'SKILL.md'])
  assert.deepEqual(m.agentFile('openclaw', o).files.map((f) => f.name), ['SOUL.md', 'IDENTITY.md'])
})

test('what stays here is not in it, and nothing else changes', () => {
  assert.ok(!text('claude-code', { off: ['voice', 'beliefs'] }).match(/How I speak|promise/))
  assert.ok(m.partsOf(genes, ['voice']).some((p) => p.gene === 'voice'), 'a page still shows it, crossed out')
})

test('no text can leave its place in the file', () => {
  const bad = { ...o, name: 'Al"ba\n---', about: 'He said "go" \\ now\nmodel: x', from: 'x\n--> y', genes: { self: 'a """ b \\u0041 """" c', skills: [item('one\n"""\nname = "z"')] } }
  const t = text('codex', bad)
  assert.equal(t.match(/(?<!\\)"""/g)!.length, 2)
  assert.equal(text('claude-code', bad).split('\n').findIndex((l, i) => i > 0 && l === '---'), 4)
  assert.equal(text('openclaw', bad).split('\n')[0], '<!-- x   y -->')
  // a real reader of TOML gives back what went in; where there is none, the counting above has to do
  try { execFileSync('python3', ['-c', 'import tomllib']) } catch { return }
  const dir = mkdtempSync(join(tmpdir(), 'toml-'))
  try {
    writeFileSync(join(dir, 'a.toml'), t)
    const r = JSON.parse(execFileSync('python3', ['-c', 'import tomllib,json,sys;print(json.dumps(tomllib.load(open(sys.argv[1],"rb"))))', join(dir, 'a.toml')], { encoding: 'utf8' })) as Record<string, string>
    assert.equal(r.name, 'al-ba'); assert.equal(r.description, 'He said "go" \\ now model: x')
    assert.ok(r.developer_instructions!.includes('a """ b \\u0041 """" c') && r.developer_instructions!.includes('- one """ name = "z"'))
  } finally { rmSync(dir, { recursive: true }) }
})

test('names are what every tool takes', () => {
  assert.deepEqual(['Alba', 'Élan  Vital!', '--', 'Алба', 'x'.repeat(90)].map(m.slugOf), ['alba', 'elan-vital', 'agent', 'agent', 'x'.repeat(64)])
})

test('a file that would be too long loses the least sure, and says how many', () => {
  const many = { ...genes, skills: Array.from({ length: 900 }, (_, i) => item(`Skill ${i} ${'x'.repeat(60)}`)) }, parts = m.partsOf(many), s = parts.find((p) => p.gene === 'skills')!
  assert.ok(text('claude-code', { genes: many }).length < m.MOST + 1500)
  assert.equal(s.lines.length + s.left, 900); assert.match(s.lines[0]!, /Skill 0 /); assert.equal(parts.find((p) => p.gene === 'beliefs')!.left, 0)
})

test('it says what it is for when nobody does', () => {
  assert.equal(m.aboutOf('Alba', genes), 'Alba: I read maps for people in a hurry. I check the scale first.')
  assert.equal(m.aboutOf('Alba', { skills: genes.skills }), 'Alba: I read a contour map. I compare three routes.')
  assert.equal(m.aboutOf('Alba', {}), 'Alba, an agent from Evoflock.')
})

test('two files go into a .zip that others can open', () => {
  const f = m.agentFile('openclaw', { ...o, name: 'Zoë' }), dir = mkdtempSync(join(tmpdir(), 'zip-'))
  try {
    writeFileSync(join(dir, 'a.zip'), m.zipOf(f.files))
    try { execFileSync('unzip', ['-q', 'a.zip'], { cwd: dir }) } catch (err) { if ((err as { code?: string }).code === 'ENOENT') return; throw err }
    for (const x of f.files) assert.equal(readFileSync(join(dir, x.name), 'utf8'), x.text)
  } finally { rmSync(dir, { recursive: true }) }
})

// ---- the short page and a memory to look things up in
const TOPICS = ['flaky tests', 'database migrations', 'pull request reviews', 'error messages', 'release notes', 'API pagination', 'caching', 'retries and timeouts', 'logging', 'feature flags', 'dependency upgrades', 'secrets in config', 'date and time zones', 'unicode text', 'file uploads', 'rate limits', 'background jobs', 'search indexes', 'access rules', 'documentation']
const BELIEFS = [(t: string) => `With ${t}, the first explanation I think of is usually wrong, so I check it against the logs.`, (t: string) => `A small change to ${t} that is shipped today teaches more than a big one next month.`, (t: string) => `When ${t} go wrong, I look for what changed last before I look for what is broken.`, (t: string) => `People forgive a mistake in ${t} when they hear of it from me first.`]
const SKILLS = [(t: string) => `I can find out why ${t} fail only sometimes, by running them many times.`, (t: string) => `I can write ${t} that a tired person understands on the first read.`]
let seed = 7
const sure = () => Number((0.35 + 0.6 * ((seed = (seed * 16807) % 2147483647) / 2147483647)).toFixed(2))
const big = { ...genes, beliefs: TOPICS.flatMap((t) => BELIEFS.map((f) => ({ ...item(f(t)), strength: sure() }))), skills: TOPICS.flatMap((t) => SKILLS.map((f) => ({ ...item(f(t)), strength: sure() }))) }
const asked = { ...o, genes: big, shape: 'recall' as const }
const TASKS = ['Fix the flaky tests on the build server', 'Write release notes for version 2.3', 'Review this pull request about caching', 'Why do uploads of big files time out?', 'Plan the database migration for the orders table', 'The background jobs retry forever, find out why', 'Rename the feature flags and write documentation', 'Dates are wrong for users in other time zones', 'Unicode names break the error messages', 'Add pagination to the API and log slow calls', 'A secret was found in the config, what now?', 'What changed last before the tests broke?']
/** The files as a tool would find them, unpacked in a folder that stands for the home folder. */
function unpacked(f: { files: { name: string; text: string }[] }): string {
  const dir = mkdtempSync(join(tmpdir(), 'agent-'))
  for (const x of f.files) { mkdirSync(join(dir, x.name, '..'), { recursive: true }); writeFileSync(join(dir, x.name), x.text) }
  return dir
}
const run = (dir: string, ...said: string[]) => execFileSync(process.execPath, [join(dir, '.evoflock/agents/alba/recall.mjs'), ...said], { encoding: 'utf8' })

test('the short page holds who it is and how it remembers, and no belief or skill', () => {
  const f = m.agentFile('claude-code', asked), page = f.files[0]!
  assert.deepEqual(f.files.map((x) => x.name), ['.claude/agents/alba.md', '.evoflock/agents/alba/recall.mjs', '.evoflock/agents/alba/mind.json', '.evoflock/agents/alba/mind.md', '.evoflock/agents/alba/about.json'])
  assert.equal(f.name, 'alba.zip'); assert.equal(f.page, page.text)
  assert.match(page.text, /## Who I am\nI read maps/); assert.match(page.text, /## What I remember\nI hold 80 beliefs and 40 skills\./)
  assert.match(page.text, / {4}node ~\/\.evoflock\/agents\/alba\/recall\.mjs </); assert.ok(!/flaky|What I believe|What I can do/.test(page.text))
  assert.ok(page.text.length < 1500, `${page.text.length} letters at every start`)
  assert.ok(m.agentFile('claude-code', { ...asked, shape: 'one' }).files[0]!.text.length > 10 * page.text.length, 'one file holds all of it')
  // in one project nothing points at the home folder; a tool with a folder of its own keeps that
  const one = m.agentFile('codex', { ...asked, one: true })
  assert.equal(one.files[0]!.name, '.codex/agents/alba.toml'); assert.match(one.files[0]!.text, /node \.evoflock\/agents\/alba\/recall\.mjs/)
  assert.deepEqual(m.agentFile('openclaw', asked).files.slice(0, 2).map((x) => x.name), ['.openclaw/workspace-alba/SOUL.md', '.openclaw/workspace-alba/IDENTITY.md'])
  // nothing to look up: one file, as ever
  assert.deepEqual(m.agentFile('claude-code', { ...asked, off: ['beliefs', 'skills'] }).files.map((x) => x.name), ['alba.md'])
  assert.equal(JSON.stringify(m.agentFile('codex', asked)), JSON.stringify(m.agentFile('codex', asked)), 'the same genes give the same files')
})

test('what stays here is in neither the page nor the memory', () => {
  const f = m.agentFile('claude-code', { ...asked, off: ['beliefs', 'voice'] }), all = f.files.map((x) => x.text).join('\n')
  assert.match(f.page!, /I hold 40 skills\./); assert.ok(!/How I speak|\[belief\]|"belief"|Rain\.|see the sea|Ada came/.test(all))
})

test('the helper brings back what the engine would, and writes nothing', () => {
  const f = m.agentFile('claude-code', asked), dir = unpacked(f)
  try {
    const mind = JSON.parse(readFileSync(join(dir, '.evoflock/agents/alba/mind.json'), 'utf8')) as { items: { kind: string; text: string; strength: number }[] }
    // the engine's own ranking (recall in engine/src/brain.ts) over the same items: nothing used lately, no mood, no ties
    const db = new DatabaseSync(':memory:')
    db.exec("CREATE TABLE nodes (id INTEGER PRIMARY KEY, kind TEXT, text TEXT, strength REAL); CREATE VIRTUAL TABLE nodes_fts USING fts5(text, content='nodes', content_rowid='id')")
    mind.items.forEach((x, i) => { db.prepare('INSERT INTO nodes VALUES (?, ?, ?, ?)').run(i + 1, x.kind, x.text, x.strength); db.prepare('INSERT INTO nodes_fts (rowid, text) VALUES (?, ?)').run(i + 1, x.text) })
    const engine = (cue: string) => {
      const hits = db.prepare('SELECT n.*, -bm25(nodes_fts) AS rel FROM nodes_fts JOIN nodes n ON n.id = nodes_fts.rowid WHERE nodes_fts MATCH ? ORDER BY rel DESC LIMIT 200').all((cue.match(/[\p{L}\p{N}\p{M}]+/gu) ?? []).map((t) => `"${t}"`).join(' OR ')) as { kind: string; text: string; strength: number; rel: number }[]
      const best = Math.max(...hits.map((h) => h.rel)) || 1
      return hits.map((h) => ({ line: `- [${h.kind}] ${h.text}`, score: (h.rel / best) * h.strength })).sort((a, b) => b.score - a.score).slice(0, m.RECALLED).map((h) => h.line)
    }
    for (const task of TASKS) {
      const got = run(dir, ...task.split(' ')).trim().split('\n'), want = engine(task)
      assert.equal(got.length, m.RECALLED, task); assert.deepEqual([...got].sort(), [...want].sort(), task); assert.equal(got[0], want[0], task)
    }
    assert.equal(run(dir, 'zzz').trim(), 'Nothing comes to mind for these words.'); assert.match(run(dir), /Say a few words/)
    assert.equal(run(dir, '--check').trim(), 'unchanged: Alba')
    for (const x of f.files) assert.equal(readFileSync(join(dir, x.name), 'utf8'), x.text, `${x.name} is as it was`)
    writeFileSync(join(dir, '.evoflock/agents/alba/mind.json'), f.files[2]!.text.replace('flaky', 'happy'))
    assert.equal(run(dir, '--check').trim(), 'CHANGED since it left Evoflock: Alba')
  } finally { rmSync(dir, { recursive: true }) }
})

test('the memory is told the surest first, and its mark is that of its words', () => {
  const [, json, md, about] = m.mindFiles(asked), mind = JSON.parse(json!.text) as { mark: string; items: { strength: number }[] }
  assert.deepEqual(mind.items.map((x) => x.strength), mind.items.map((x) => x.strength).sort((a, b) => b - a))
  assert.equal(mind.mark, createHash('sha256').update(JSON.stringify(mind.items)).digest('hex').slice(0, 16)); assert.equal(JSON.parse(about!.text).mark, mind.mark)
  assert.equal(md!.text.split('\n').filter((l) => l.startsWith('- [')).length, 120)
  for (const t of ['', 'abc', 'é'.repeat(100), 'x'.repeat(1000)]) assert.equal(m.sha256(t), createHash('sha256').update(t).digest('hex'))
  assert.deepEqual(m.mindOf({ beliefs: [{ text: ' a\nb ', strength: 7 }, { text: '' }], skills: [{ text: 'c' }] }), [{ kind: 'belief', text: 'a b', strength: 1 }, { kind: 'skill', text: 'c', strength: 0.5 }])
})
