// What is in a file, as elements: a note to read, lines of code in colour, what changed between two versions. Everything from
// the file goes in as text, never as markup.
const el = (tag, cls, ...inside) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...inside); return e }

// ---- code: a few colours for the common languages, no more
const WORDS = 'abstract and as assert async await break case catch class const continue def default del do done elif else enum esac except export extends false False fi final finally fn for from fun func function global if impl implements import in include interface is lambda let local match mod mut namespace new nil None nonlocal not null object of or override package pass private protected pub public raise return select self static struct super switch then this throw trait true True try type typeof undefined unset until use val var void when where while with yield'.split(' ')
const HASH = /\.(py|sh|bash|zsh|rb|pl|r|ya?ml|toml|ini|conf|cfg|service|timer|env|mk|cmake)$|(^|\/)(Makefile|Dockerfile|\.[a-z]+rc|crontab)$/i
const SLASH = /\.([cm]?[jt]sx?|java|kts?|go|rs|c|h|cc|cpp|hpp|cs|swift|php|css|scss|less|json5?|glsl|dart|scala)$/i
const TAGS = /\.(html?|xml|svg|vue)$/i, DASH = /\.(sql|lua|hs)$/i
const STRING = String.raw`"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'`, TAIL = String.raw`|\b\d[\d_.]*\b|[A-Za-z_$][\w$]*(?=\s*\()|[A-Za-z_$][\w$]*`
function langOf(path) {
  if (TAGS.test(path)) return { tags: true, re: /<!--[\s\S]*?(?:-->|$)|<\/?[A-Za-z][\w:-]*|"[^"\n]*"|'[^'\n]*'/g }
  const c = HASH.test(path) ? String.raw`"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|(?<![\w$&{])#[^\n]*|` : SLASH.test(path) ? String.raw`\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*|` + '`(?:\\\\.|[^`\\\\])*`|' : DASH.test(path) ? String.raw`--[^\n]*|` : null
  return c === null ? null : { re: new RegExp(c + STRING + TAIL, 'g') }
}
const KNOWN = new Set(WORDS)
function colour(word, lang, next) {
  const c = word[0]
  if (lang.tags) return word.startsWith('<!--') ? 'hc' : c === '<' ? 'hk' : 'hs'
  if (/^(#|\/\/|\/\*|--)/.test(word)) return 'hc'
  if (c === '"' || c === "'" || c === '`') return 'hs'
  if (/\d/.test(c)) return 'hn'
  return KNOWN.has(word) ? 'hk' : /^\s*\(/.test(next) ? 'hf' : ''
}
export const MOST = 5000
/** Its lines, at most MOST of them, with their numbers. */
export function code(text, path) {
  const lang = langOf(path), out = document.createDocumentFragment(), lines = text.split('\n')
  if (lines.length > 1 && lines.at(-1) === '') lines.pop()
  const cut = lines.length > MOST, all = cut ? lines.slice(0, MOST).join('\n') : lines.join('\n')
  let n = 0, line
  const fresh = () => { line = el('span'); out.append(el('div', 'fln', el('i', '', String(++n)), line)) }
  const put = (s, cls) => s.split('\n').forEach((part, i) => { if (i) fresh(); if (part) line.append(cls ? el('span', cls, part) : part) })
  fresh()
  let at = 0
  if (lang && all.length < 600_000) for (const m of all.matchAll(lang.re)) { put(all.slice(at, m.index)); at = m.index + m[0].length; put(m[0], colour(m[0], lang, all.slice(at, at + 12))) }
  put(all.slice(at))
  if (cut) out.append(el('p', 'fsk', `Only the first ${MOST} of ${lines.length} lines are shown. Download it to see the rest.`))
  return out
}

// ---- a note: headings, lists, quotes, code, links. `to(path)` gives the address of another file here, `pic(path)` of a picture
const INLINE = /(`+)([^`]|[^`][\s\S]*?[^`])\1|!\[([^\]\n]*)\]\(([^()\s]+)[^()\n]*\)|\[([^\]\n]+)\]\(([^()\s]+)[^()\n]*\)|\*\*([^\n]+?)\*\*|(?<![\w*])[*_](?![\s*_])([^\n*_]+?)[*_](?![\w*])|(https?:\/\/[^\s<>()"'`]+[^\s<>()"'`.,;:!?])/g
function inline(into, text, o) {
  let at = 0
  for (const m of text.matchAll(INLINE)) {
    if (m.index < at) continue
    into.append(text.slice(at, m.index)); at = m.index + m[0].length
    if (m[2] !== undefined) into.append(el('code', '', m[2].trim()))
    else if (m[4] !== undefined) { const src = o.pic(m[4]); if (src) { const i = el('img'); i.alt = m[3]; i.src = src; into.append(i) } else into.append(m[3] || 'a picture') }
    else if (m[6] !== undefined) link(into, m[6], o, (a) => inline(a, m[5], o))
    else if (m[7] !== undefined) inline(into.appendChild(el('b')), m[7], o)
    else if (m[8] !== undefined) inline(into.appendChild(el('em')), m[8], o)
    else link(into, m[9], o, (a) => a.append(m[9]))
  }
  into.append(text.slice(at))
  return into
}
function link(into, to, o, fill) {
  const out = /^https?:\/\//i.test(to), at = out ? to : o.to(to)
  const a = el(at ? 'a' : 'span')
  if (at) { a.href = at; if (out) { a.target = '_blank'; a.rel = 'noopener noreferrer' } }
  fill(a); into.append(a)
}
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/
export function note(text, o) {
  const box = el('div', 'fmd sf'), lines = text.slice(0, 400_000).replace(/\r/g, '').split('\n')
  const ends = (l) => !l.trim() || /^(#{1,6}\s|```|~~~|>|\s*([-*_]\s*){3,}$)/.test(l) || ITEM.test(l)
  for (let i = 0; i < lines.length;) {
    const l = lines[i], h = /^(#{1,6})\s+(.*?)\s*#*$/.exec(l), f = /^\s*(```|~~~)/.exec(l)
    if (!l.trim()) { i++; continue }
    if (h) { inline(box.appendChild(el(h[1].length === 1 ? 'h2' : h[1].length === 2 ? 'h3' : 'h4')), h[2], o); i++; continue }
    if (f) { const s = []; for (i++; i < lines.length && !lines[i].trim().startsWith(f[1]); i++) s.push(lines[i]); i++; box.append(el('pre', '', s.join('\n'))); continue }
    if (/^\s*([-*_]\s*){3,}$/.test(l)) { box.append(el('hr')); i++; continue }
    if (l.startsWith('>')) { const s = []; for (; i < lines.length && lines[i].startsWith('>'); i++) s.push(lines[i].replace(/^>\s?/, '')); inline(box.appendChild(el('blockquote')), s.join(' '), o); continue }
    if (l.trim().startsWith('|') && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1] ?? '')) { const s = []; for (; i < lines.length && lines[i].trim().startsWith('|'); i++) s.push(lines[i]); box.append(el('pre', '', s.join('\n'))); continue }
    if (ITEM.test(l)) {
      const open = [{ in: -1, list: null }]
      for (let last = null; i < lines.length; i++) {
        const m = ITEM.exec(lines[i])
        if (!m) { if (last && /^\s+\S/.test(lines[i])) { inline(last, ` ${lines[i].trim()}`, o); continue } break }
        while (open.length > 1 && open.at(-1).in > m[1].length) open.pop()
        if (open.at(-1).in < m[1].length) { const list = el(/\d/.test(m[2]) ? 'ol' : 'ul'); (open.length > 1 && last ? last : box).append(list); open.push({ in: m[1].length, list }) }
        inline(last = open.at(-1).list.appendChild(el('li')), m[3].replace(/^\[ \]\s/, '☐ ').replace(/^\[x\]\s/i, '☑ '), o)
      }
      continue
    }
    const s = [l]
    for (i++; i < lines.length && !ends(lines[i]); i++) s.push(lines[i])
    inline(box.appendChild(el('p')), s.join(' '), o)
  }
  return box
}

/** Two versions, line by line. part: only the words that were changed are known, not where they stand. */
export function changes(change) {
  const out = document.createDocumentFragment()
  let was = 1, is = 1
  for (const l of change.lines.slice(0, MOST)) {
    if (l.same) { out.append(el('p', 'fsk', l.same === 1 ? 'One line that is the same' : `${l.same} lines that are the same`)); was += l.same; is += l.same; continue }
    const row = el('div', `fln c${l.sign === '+' ? ' a' : l.sign === '-' ? ' r' : ''}`, el('i', '', change.part ? '' : String(l.sign === '-' ? was : is)), el('b', '', l.sign === '-' ? '−' : l.sign === '+' ? '+' : ' '), el('span', '', l.text))
    if (l.sign !== '+') was++
    if (l.sign !== '-') is++
    out.append(row)
  }
  if (change.cut || change.lines.length > MOST) out.append(el('p', 'fsk', 'There is more than fits here.'))
  return out
}
