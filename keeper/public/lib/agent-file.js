// An agent as a file for another AI tool. One text for all of them, and only the frame around it differs. No model has a part
// in it: the same genes always give the same file. Plain functions without a page, so the website uses this file too
// (scripts/take-from-app.mjs there). `genes` are those of a .genome file: what must stay here is out of it already.

/** Where each tool looks for it, by its own documentation in December 2026: in all projects, and in one (null: it has none). */
export const TOOLS = [
  { id: 'antigravity', name: 'Antigravity', all: '~/.gemini/config/agents/{n}.md', one: '.agents/agents/{n}.md' },
  { id: 'claude-code', name: 'Claude Code', all: '~/.claude/agents/{n}.md', one: '.claude/agents/{n}.md' },
  { id: 'codex', name: 'Codex', all: '~/.codex/agents/{n}.toml', one: '.codex/agents/{n}.toml' },
  { id: 'copilot', name: 'GitHub Copilot', all: '~/.copilot/agents/{n}.agent.md', one: '.github/agents/{n}.agent.md' },
  { id: 'grok-build', name: 'Grok Build', was: 'was Cursor', all: '~/.cursor/agents/{n}.md', one: '.cursor/agents/{n}.md' },
  { id: 'openclaw', name: 'OpenClaw', all: '~/.openclaw/workspace-{n}/', one: null },
  { id: 'opencode', name: 'OpenCode', all: '~/.config/opencode/agents/{n}.md', one: '.opencode/agents/{n}.md' },
  { id: 'other', name: 'Another tool', all: '~/.agents/skills/{n}/SKILL.md', one: '.agents/skills/{n}/SKILL.md' },
]
/** What goes along, in this order. Look, likes, dreams and memories are nothing to another tool, or nobody else's business. */
export const PARTS = [['self', 'Who I am'], ['nature', 'My nature'], ['voice', 'How I speak'], ['beliefs', 'What I believe'], ['skills', 'What I can do']]
/** Letters in the longest file: a tool may cut what is longer, and the whole of it is read at every start. */
export const MOST = 18_000
export const MOST_ABOUT = 1000

const flat = (t) => String(t).replace(/[\s\p{Cc}\u2028\u2029]+/gu, ' ').trim()
const cut = (t, n) => (t.length > n ? `${t.slice(0, n - 1).replace(/[\ud800-\udbff]$/, '').trimEnd()}…` : t)
/** The name in the way every tool takes it: a to z, digits, single dashes. */
export const slugOf = (name) => String(name).normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64).replace(/-$/, '') || 'agent'
const and = (l) => l.join(', ').replace(/, ([^,]*)$/, ' and $1')

const HIGH = { curious: 'curious', careful: 'careful', playful: 'playful', talkative: 'talkative', restless: 'restless' }, LOW = { curious: 'content with what I know', careful: 'quick to act', playful: 'serious', talkative: 'of few words', restless: 'calm' }
export function natureLine(n) {
  const l = Object.keys(HIGH).flatMap((t) => (n[t] >= 65 ? [HIGH[t]] : n[t] < 35 ? [LOW[t]] : []))
  return l.length ? `I am ${and(l)}.` : 'There is a bit of everything in me.'
}
function linesOf(genes, k) {
  if (k === 'self') return genes.self ? genes.self.split('\n').map(flat).filter(Boolean) : []
  if (k === 'nature') return genes.nature ? [natureLine(genes.nature)] : []
  return (genes[k] ?? []).map((x) => flat(typeof x === 'string' ? x : x.text)).filter(Boolean).map((t) => `- ${t}`)
}
/** The parts of the text: [{ gene, head, lines, left }]. `left`: how many of the least sure were too many. `off`: genes that
 *  stay here; they are given all the same, for a page that shows them crossed out. */
export function partsOf(genes, off = []) {
  const parts = PARTS.map(([gene, head]) => ({ gene, head, lines: linesOf(genes, gene), left: 0 })).filter((p) => p.lines.length)
  const go = parts.filter((p) => !off.includes(p.gene)), size = (p) => p.lines.reduce((n, l) => n + l.length + 1, p.head.length + 5)
  for (let all = go.reduce((n, p) => n + size(p), 0); all > MOST;) {
    const long = go.filter((p) => ['beliefs', 'skills'].includes(p.gene) && p.lines.length > 1).sort((a, b) => size(b) - size(a))[0]
    if (!long) break
    all -= long.lines.pop().length + 1; long.left++
  }
  return parts
}
/** What it is for, when nobody says it: how it begins to tell who it is, or what it can do best. */
export function aboutOf(name, genes) {
  const says = [...(flat(genes.self ?? '').match(/.+?(?:[.!?…]+(?=\s)|$)/gu) ?? []), ...(genes.skills ?? []).slice(0, 3).map((x) => flat(x.text))].map((x) => x.trim())
  let own = ''
  for (const x of says) { if (own.length >= 40) break; own = `${own} ${x}`.trim() }
  return own ? `${flat(name)}: ${cut(own, 400)}` : `${flat(name)}, an agent from Evoflock.`
}

const quoted = (t) => JSON.stringify(t) // is right in YAML and in TOML as well
const toml = (l) => l.replace(/\\/g, '\\\\').replace(/"""/g, '""\\"')
/** What stands before and after the parts. `o`: { name, about, from }; `from`: where it is from, for whoever finds the file later. */
export function frameOf(tool, o) {
  const name = slugOf(o.name), about = quoted(cut(flat(o.about), MOST_ABOUT)), from = flat(o.from), you = `You are ${flat(o.name)}. What follows is in your own words.`
  if (tool === 'codex') return { before: [`# ${from}`, `name = ${quoted(name)}`, `description = ${about}`, 'developer_instructions = """', toml(you)], after: ['"""'] }
  if (tool === 'openclaw') return { before: [`<!-- ${from.replace(/--+>?|>/g, ' ')} -->`, you], after: [], beside: [{ name: 'IDENTITY.md', lines: [`- Name: ${flat(o.name)}`] }] }
  return { before: ['---', `name: ${name}`, `description: ${about}`, ...(tool === 'opencode' ? ['mode: all'] : []), `# ${from}`, '---', you], after: [] }
}
/** A line as it stands in the file of this tool. */
export const lineFor = (tool, l) => (tool === 'codex' ? toml(l) : l)

// ---- the short page and a memory to look things up in: what an agent sees inside Evoflock is who it is and the few things it
// remembers for the task at hand (engine/src/context.ts), never its whole mind. So beliefs and skills go into a folder beside the
// page, and a small program brings back the ones that fit. Nothing here can write: the copy stays as it was made.
/** How many come back at once: as many as the engine puts before an agent when it wakes. */
export const RECALLED = 8
/** Beliefs and skills, the surest first: [{ kind, text, strength }]. */
export function mindOf(genes, off = []) {
  const of = (k, kind) => (off.includes(k) ? [] : (genes[k] ?? []).map((x) => ({ kind, text: flat(typeof x === 'string' ? x : x.text), strength: typeof x === 'object' && Number.isFinite(x.strength) ? Math.min(1, Math.max(0, x.strength)) : 0.5 })).filter((x) => x.text))
  return [...of('beliefs', 'belief'), ...of('skills', 'skill')].map((x, i) => [x, i]).sort((a, b) => b[0].strength - a[0].strength || a[1] - b[1]).map(([x]) => x)
}
/** The program that looks things up, the same for every agent: it reads mind.json beside it and nothing else, and needs only Node.
 *  It ranks as recall in engine/src/brain.ts does: how well the words fit, as SQLite counts it, times how sure the agent is. What the
 *  engine adds from the last days, its mood and ties between memories has nothing to go by in a copy that stays as it is. */
export const RECALL = String.raw`#!/usr/bin/env node
// What this agent remembers for a task. Made by Evoflock, the same for every agent. It reads mind.json beside it,
// writes nothing and asks nobody.   node recall.mjs <a few words>   |   node recall.mjs --check
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const mind = JSON.parse(readFileSync(new URL('mind.json', import.meta.url), 'utf8'))
const words = (t) => String(t).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
function recall(cue, limit) {
  const docs = mind.items.map((x) => words(x.text)), N = docs.length, avg = docs.reduce((n, d) => n + d.length, 0) / (N || 1), df = new Map()
  for (const d of docs) for (const w of new Set(d)) df.set(w, (df.get(w) ?? 0) + 1)
  const fit = docs.map((d) => words(cue).reduce((s, q) => {
    const tf = d.filter((w) => w === q).length, n = df.get(q)
    return tf ? s + Math.max(1e-6, Math.log((N - n + 0.5) / (n + 0.5))) * (tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * d.length / avg)) : s
  }, 0))
  const best = Math.max(0, ...fit) || 1
  return mind.items.map((x, i) => ({ x, i, score: (fit[i] / best) * x.strength })).filter((r) => r.score > 0).sort((a, b) => b.score - a.score || a.i - b.i).slice(0, limit).map((r) => r.x)
}
const said = process.argv.slice(2)
if (said[0] === '--check') console.log(createHash('sha256').update(JSON.stringify(mind.items)).digest('hex').slice(0, 16) === mind.mark ? 'unchanged: ' + mind.name : 'CHANGED since it left Evoflock: ' + mind.name)
else if (!said.length) console.log('Say a few words about the task:  node recall.mjs flaky tests on the build server')
else { const l = recall(said.join(' '), ${RECALLED}); console.log(l.length ? l.map((x) => '- [' + x.kind + '] ' + x.text).join('\n') : 'Nothing comes to mind for these words.') }
`
/** SHA-256 of a text, as hex. Here and not from the browser, which only gives it later: a file is made in one go. */
export function sha256(text) {
  const K = [], H = [], primes = [], frac = (x) => ((x - Math.floor(x)) * 2 ** 32) >>> 0
  for (let n = 2; K.length < 64; n++) if (!primes.some((p) => n % p === 0)) { primes.push(n); if (K.length < 8) H.push(frac(n ** 0.5)); K.push(frac(Math.cbrt(n))) }
  const data = new TextEncoder().encode(text), b = new Uint8Array((((data.length + 8) >> 6) + 1) << 6), v = new DataView(b.buffer), w = new Uint32Array(64), r = (x, n) => (x >>> n) | (x << (32 - n))
  b.set(data); b[data.length] = 0x80; v.setUint32(b.length - 8, Math.floor(data.length / 2 ** 29)); v.setUint32(b.length - 4, (data.length << 3) >>> 0)
  for (let at = 0; at < b.length; at += 64) {
    for (let i = 0; i < 64; i++) w[i] = i < 16 ? v.getUint32(at + i * 4) : (w[i - 16] + (r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ (w[i - 15] >>> 3)) + w[i - 7] + (r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ (w[i - 2] >>> 10))) >>> 0
    let [a, bb, c, d, e, f, g, h] = H
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0, t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & bb) ^ (a & c) ^ (bb & c))) >>> 0
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = bb; bb = a; a = (t1 + t2) >>> 0
    }
    ;[a, bb, c, d, e, f, g, h].forEach((x, i) => { H[i] = (H[i] + x) >>> 0 })
  }
  return H.map((x) => x.toString(16).padStart(8, '0')).join('')
}
/** Where the memory of a copy lives: once for all tools of a computer, or in the one project. */
export const homeOf = (slug, one = false) => `${one ? '' : '~/'}.evoflock/agents/${slug}/`
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`
/** The last part of the short page: that there is more, and how it comes to mind. In its own words, like the rest. */
export function rememberLines(mind, home) {
  const b = mind.filter((x) => x.kind === 'belief').length, s = mind.length - b, hold = [b && count(b, 'belief'), s && count(s, 'skill')].filter(Boolean).join(' and ')
  return [`I hold ${hold}. ${mind.length === 1 ? 'It is' : 'They are'} not on this page. Before I start a task, and whenever it turns to something new, I bring to mind what fits, with a few words about it:`, '', `    node ${home}recall.mjs <a few words about the task>`, '', `What comes back is mine, and I work by it. If that cannot run here, I search ${home}mind.md for the words instead.`, 'Here I stay as I am: I keep nothing new.']
}
/** The parts of the short page, as partsOf gives them: who it is, nature and voice, then how it remembers. */
export function pageParts(genes, off = [], home = homeOf('agent')) {
  const mind = mindOf(genes, off), parts = partsOf(genes, off).filter((p) => !['beliefs', 'skills'].includes(p.gene))
  return mind.length ? [...parts, { gene: 'remember', head: 'What I remember', lines: rememberLines(mind, home), left: 0 }] : parts
}
/** The memory beside the page: [{ name, text }], names from the folder of homeOf on. */
export function mindFiles(o) {
  const items = mindOf(o.genes, o.off ?? []), mark = sha256(JSON.stringify(items)).slice(0, 16), name = flat(o.name), b = items.filter((x) => x.kind === 'belief').length
  return [
    { name: 'recall.mjs', text: RECALL },
    { name: 'mind.json', text: `${JSON.stringify({ format: 'evoflock-mind', v: 1, name, mark, items }, null, 1)}\n` },
    { name: 'mind.md', text: [`# What ${name} believes and can do, the surest first`, '', ...items.map((x) => `- [${x.kind}] ${x.text}`), ''].join('\n') },
    { name: 'about.json', text: `${JSON.stringify({ format: 'evoflock-agent', v: 1, name, from: flat(o.from), mark, beliefs: b, skills: items.length - b, changes: false }, null, 1)}\n` },
  ]
}

/** What to save: { name, files: [{ name, text }] }. More than one file goes into a .zip. With `shape: 'recall'` it is the short page
 *  and its memory, in a .zip to unpack in the home folder (or in the project, with `one`): each file is named by where it goes. One
 *  that has no beliefs and no skills to look up is one file all the same. */
export function agentFile(tool, o) {
  const t = TOOLS.find((x) => x.id === tool)
  if (!t) throw new Error('no such tool')
  const off = o.off ?? [], f = frameOf(tool, o), n = slugOf(o.name), folder = o.shape === 'recall' && mindOf(o.genes, off).length > 0, home = homeOf(n, !!o.one && !!t.one)
  const parts = (folder ? pageParts(o.genes, off, home) : partsOf(o.genes, off)).filter((p) => !off.includes(p.gene))
  const text = [...f.before, ...parts.flatMap((p) => ['', `## ${p.head}`, ...p.lines.map((l) => lineFor(tool, l))]), ...f.after, ''].join('\n')
  const beside = f.beside ? [{ name: 'SOUL.md', text }, ...f.beside.map((b) => ({ name: b.name, text: `${b.lines.join('\n')}\n` }))] : null
  if (folder) {
    const at = placeOf(t, n, !!o.one).replace(/^~\//, ''), inZip = (p) => p.replace(/^~\//, '')
    return { name: `${n}.zip`, page: text, files: [...(beside ? beside.map((b) => ({ ...b, name: `${at}${b.name}` })) : [{ name: at, text }]), ...mindFiles(o).map((x) => ({ ...x, name: `${inZip(home)}${x.name}` }))] }
  }
  if (beside) return { name: `${n}.zip`, files: beside }
  const name = placeOf(t, n).split('/').at(-1)
  return { name, files: [{ name, text }] }
}
export const placeOf = (t, slug, one = false) => ((one && t.one) || t.all).replace('{n}', slug)
/** The text to copy: with two files, each under its name. */
export const textOf = (f) => (f.files.length === 1 ? f.files[0].text : f.files.map((x) => `${x.name}\n\n${x.text}`).join('\n'))

// ---- a .zip without packing: the texts are short
function crc(b) { let c = ~0; for (const x of b) { c ^= x; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0) } return ~c >>> 0 }
/** The files as the bytes of a .zip. Its date is always the same, and so are its bytes. */
export function zipOf(files) {
  const enc = new TextEncoder(), out = [], list = []
  let at = 0
  const put = (to, ...l) => { const b = new Uint8Array(l.reduce((n, [, w]) => n + w, 0)), v = new DataView(b.buffer); let i = 0; for (const [x, w] of l) { if (w === 2) v.setUint16(i, x, true); else v.setUint32(i, x, true); i += w } to.push(b); return b.length }
  for (const f of files) {
    const name = enc.encode(f.name), data = enc.encode(f.text), same = [[20, 2], [0x0800, 2], [0, 2], [0, 2], [0x21, 2], [crc(data), 4], [data.length, 4], [data.length, 4], [name.length, 2], [0, 2]]
    put(list, [0x02014b50, 4], [20, 2], ...same, [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]); list.push(name)
    at += put(out, [0x04034b50, 4], ...same) + name.length + data.length
    out.push(name, data)
  }
  const size = list.reduce((n, b) => n + b.length, 0)
  put(list, [0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [size, 4], [at, 4], [0, 2])
  const all = [...out, ...list], b = new Uint8Array(all.reduce((n, x) => n + x.length, 0))
  let i = 0
  for (const x of all) { b.set(x, i); i += x.length }
  return b
}
