// Words with their form: **bold**, lists, quotes, tables, code. Written by a person or an agent, so all of it goes in as text;
// only the tags below are ever made of it.
import { openText } from './artifact.js'
import { icon } from './ui.js'
import { html } from './view.js'

const LINK = String.raw`https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]’”*_~]`
/** A whiteboard, or one thing on it, that somebody shows in a message: written as [whiteboard 12: its title] or [whiteboard 12/45: the thing]. */
const SHOWN = String.raw`\[whiteboard (?<board>\d{1,12})(?:\/(?<thing>\d{1,12}))?: (?<name>[^\]\n]{1,80})\]`
const INLINE = new RegExp([
  SHOWN, '(?<tick>`+)(?<code>[^`]|[^`][^]*?[^`])\\k<tick>(?!`)', String.raw`\[(?<label>[^\]\n]+)\]\((?<to>https?:\/\/[^()\s]+(?:\([^()\s]*\)[^()\s]*)*)\)`, `(?<url>${LINK})`,
  String.raw`\*\*(?<bold>[^\s*](?:[^]*?[^\s])?)\*\*`, String.raw`~~(?<gone>[^\s~](?:[^\n]*?[^\s])?)~~`, String.raw`(?<![\w*\\])\*(?<it>[^\s*](?:[^*\n]*?[^\s*])?)\*(?![\w*])`, String.raw`(?<![\w\\])_(?<it2>[^\s_](?:[^_\n]*?[^\s_])?)_(?!\w)`,
].join('|'), 'g')
const out = (to, what) => html`<a href=${to} target="_blank" rel="noopener noreferrer">${what}</a>`
/** One run of words, without paragraphs or lists. `links` false: a link is only its words, where a press means something else. */
export function inline(text, links = true) {
  const l = []
  let at = 0
  for (const m of text.matchAll(INLINE)) {
    const g = m.groups
    l.push(text.slice(at, m.index)); at = m.index + m[0].length
    if (!links && (g.board || g.to || g.url)) l.push(g.name ?? (g.to ? inline(g.label, false) : g.url))
    else if (g.board) l.push(html`<a class="wbshown" href=${`#/whiteboards/${g.board}${g.thing ? `/t/${g.thing}` : ''}`}><span aria-hidden="true">${icon('pen', 22)}</span><span><b>${g.name}</b><small>${g.thing ? 'On a whiteboard' : 'Whiteboard'}, open it</small></span></a>`)
    else if (g.code !== undefined) l.push(html`<code>${g.code.trim() || g.code}</code>`)
    else if (g.to) l.push(out(g.to, inline(g.label)))
    else if (g.url) l.push(out(g.url, g.url))
    else if (g.bold) l.push(html`<strong>${inline(g.bold, links)}</strong>`)
    else if (g.gone) l.push(html`<s>${inline(g.gone, links)}</s>`)
    else l.push(html`<em>${inline(g.it ?? g.it2, links)}</em>`)
  }
  l.push(text.slice(at))
  return l
}

const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/, FENCE = /^\s*(```+|~~~+)\s*([\w+#.-]*)/, RULE = /^\s*([-*_]\s*){3,}$/, ROW = /^\s*\|.*\|\s*$/, SPLIT = /^\s*\|?(\s*:?-+:?\s*\|)+\s*(:?-+:?)?\s*$/
const cells = (l) => l.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'))
/** More lines than this are a card to open beside the chat. */
const LONG = 18
const ENDS = { javascript: 'js', typescript: 'ts', kotlin: 'kt', python: 'py', bash: 'sh', shell: 'sh', markdown: 'md', yaml: 'yml', rust: 'rs', ruby: 'rb', golang: 'go', csharp: 'cs', 'c++': 'cpp', text: 'txt', dockerfile: 'txt' }
function code(lines, lang) {
  const text = lines.join('\n'), name = `code.${ENDS[lang.toLowerCase()] ?? (/^\w{1,8}$/.test(lang) ? lang.toLowerCase() : 'txt')}`
  return lines.length > LONG ? textCard({ name, text }) : html`<pre tabindex="0"><code>${text}</code></pre>`
}
const NAMES = { py: 'Python', js: 'JavaScript', ts: 'TypeScript', kt: 'Kotlin', java: 'Java', go: 'Go', rs: 'Rust', rb: 'Ruby', sh: 'Shell script', yml: 'YAML', md: 'Document', txt: 'Text', csv: 'Table', tsv: 'Table', log: 'Log', html: 'Web page', htm: 'Web page' }
const kindOf = (name) => { const e = /\.(\w+)$/.exec(name)?.[1]?.toLowerCase(); return NAMES[e] ?? e?.toUpperCase() ?? 'Text' }
/** Something long that opens beside the chat. `text`: what is in it, else `url` to ask for it. */
export const textCard = ({ name, text, url, line = '', title = name, live = null }) => html`<button type="button" class="mcd" aria-label=${`Open ${title}`} onclick=${() => openText({ name, text, url, live })}><span class="mci" aria-hidden="true">${icon(live ? 'page' : 'file', 22)}</span><span><b class="el">${title}</b><small>${kindOf(name)}${line ? `, ${line}` : text === undefined ? '' : `, ${text.split('\n').length} lines`}${live ? ', open it' : ''}</small></span></button>`

const numbered = (x) => /\d/.test(x.mark)
/** The items of a list, and the lists in them. Points under a numbered line belong to it, also when they are not indented. */
function list(items) {
  const first = items[0], ol = numbered(first), l = []
  for (const [i, it] of items.entries()) {
    if (l.length && (it.in > first.in || (ol && !numbered(it)))) l.at(-1).kids.push(it)
    else if (!ol && numbered(it)) return [list(items.slice(0, i)), list(items.slice(i))]
    else l.push({ ...it, kids: [] })
  }
  // The numbers are the ones that were written. The same one on every line means: count for me.
  const nr = (x) => parseInt(x.mark, 10), count = !ol || l.every((x) => nr(x) === nr(first))
  const rows = l.map((x) => { const box = /^\[([ xX])\]\s+/.exec(x.text); return html`<li class=${box ? 'bxd' : null} value=${count ? null : nr(x)}>${box ? html`<span role="img" aria-label=${box[1] === ' ' ? 'to do' : 'done'}>${box[1] === ' ' ? '☐' : '☑'}</span> ` : ''}${inline(box ? x.text.slice(box[0].length) : x.text)}${x.kids.length ? list(x.kids) : ''}</li>` })
  return ol ? html`<ol start=${nr(first)}>${rows}</ol>` : html`<ul>${rows}</ul>`
}
/** All of what somebody wrote. A line of its own stays one, as it was typed. */
export function rich(text) {
  const lines = text.replace(/\r/g, '').split('\n'), l = []
  const ends = (i) => !lines[i].trim() || /^#{1,6}\s/.test(lines[i]) || FENCE.test(lines[i]) || /^>/.test(lines[i]) || RULE.test(lines[i]) || ITEM.test(lines[i]) || (ROW.test(lines[i]) && SPLIT.test(lines[i + 1] ?? ''))
  for (let i = 0; i < lines.length;) {
    const x = lines[i], h = /^(#{1,6})\s+(.*?)\s*#*$/.exec(x), f = FENCE.exec(x)
    if (!x.trim()) { i++; continue }
    if (h) { l.push(html`<p class=${`rh r${Math.min(3, h[1].length)}`} role="heading" aria-level=${Math.min(6, h[1].length + 2)}>${inline(h[2])}</p>`); i++; continue }
    if (f) { const s = []; for (i++; i < lines.length && !lines[i].trim().startsWith(f[1]); i++) s.push(lines[i]); i++; l.push(code(s, f[2])); continue }
    if (RULE.test(x)) { l.push(html`<hr>`); i++; continue }
    if (x.startsWith('>')) { const s = []; for (; i < lines.length && lines[i].startsWith('>'); i++) s.push(lines[i].replace(/^>\s?/, '')); l.push(html`<blockquote>${rich(s.join('\n'))}</blockquote>`); continue }
    if (ROW.test(x) && SPLIT.test(lines[i + 1] ?? '')) { const head = cells(x), s = []; for (i += 2; i < lines.length && ROW.test(lines[i]); i++) s.push(cells(lines[i])); l.push(table(head.map((c) => inline(c)), s.map((r) => r.map((c) => inline(c))))); continue }
    if (ITEM.test(x)) {
      const s = []
      for (; i < lines.length; i++) {
        const m = ITEM.exec(lines[i])
        if (m) s.push({ in: m[1].length, mark: m[2], text: m[3] }); else if (/^\s+\S/.test(lines[i])) s.at(-1).text += `\n${lines[i].trim()}`; else break
      }
      l.push(list(s)); continue
    }
    const s = [x]
    for (i++; i < lines.length && !ends(i); i++) s.push(lines[i])
    l.push(html`<p>${inline(s.join('\n'))}</p>`)
  }
  return html`<div class="rch">${l}</div>`
}
/** A question as it is best read: [the question itself, what explains it]. Only a short one stands out; a long text is never bold. */
export function askedIn(text) {
  const t = text.trim(), even = (x) => x.split('**').length % 2 === 1 && x.split('`').length % 2 === 1
  if (/^([-*+]\s|\d{1,9}[.)]\s|[#>|]|```|~~~)/.test(t)) return ['', t]
  if (t.length <= 140 && !t.includes('\n')) return [t, '']
  const m = /^[^\n]{1,180}?\?["”’')*_]*(?=\s|$)/.exec(t)
  return m && even(m[0]) ? [m[0], t.slice(m[0].length).trim()] : ['', t]
}
/** The same, drawn. `head` makes the title of what stands out. */
export function question(text, head = (x) => html`<p class="nct">${x}</p>`) {
  const [q, rest] = askedIn(text)
  return html`${q ? head(inline(q.replace(/^\*\*(.*)\*\*$/s, '$1'))) : ''}${rest ? rich(rest) : ''}`
}
export const table = (head, rows) => html`<div class="rtb" tabindex="0"><table><thead><tr>${head.map((c) => html`<th>${c}</th>`)}</tr></thead><tbody>${rows.map((r) => html`<tr>${head.map((_, i) => html`<td>${r[i] ?? ''}</td>`)}</tr>`)}</tbody></table></div>`
/** The same without its marks, for a line that only tells of it. */
export const bare = (text) => text.replace(/```\w*|\*\*|~~|`/g, '').replace(/(?<![\w*\\])\*([^\s*](?:[^*\n]*[^\s*])?)\*(?![\w*])/g, '$1').replace(/^\s*(#{1,6}|>|[-*+])\s+/gm, '').replace(/\[([^\]\n]+)\]\(https?:[^)\s]+\)/g, '$1')
/** The same in one line, for a list: the cells of a table one after the other. */
export function flat(text) {
  const t = bare(text), cells = t.replace(/\|(?:[ :]{0,5}-{2,}[ :]{0,5}\|)+/g, '|')
  return (cells === t ? t : cells.replace(/[\s|]+/g, (x) => (x.includes('|') ? ', ' : ' ')).replace(/([:.!?]),/g, '$1')).replace(/\s+/g, ' ').replace(/^[\s,]+|[\s,]+$/g, '')
}
