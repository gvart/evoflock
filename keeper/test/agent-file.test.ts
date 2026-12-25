import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
