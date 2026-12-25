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

/** What to save: { name, files: [{ name, text }] }. More than one file goes into a .zip. */
export function agentFile(tool, o) {
  const t = TOOLS.find((x) => x.id === tool)
  if (!t) throw new Error('no such tool')
  const off = o.off ?? [], f = frameOf(tool, o), parts = partsOf(o.genes, off).filter((p) => !off.includes(p.gene)), n = slugOf(o.name)
  const text = [...f.before, ...parts.flatMap((p) => ['', `## ${p.head}`, ...p.lines.map((l) => lineFor(tool, l))]), ...f.after, ''].join('\n')
  if (f.beside) return { name: `${n}.zip`, files: [{ name: 'SOUL.md', text }, ...f.beside.map((b) => ({ name: b.name, text: `${b.lines.join('\n')}\n` }))] }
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
