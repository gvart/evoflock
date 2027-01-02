// The parts of the box where words are written, the same on the page Talk and in the small chat: what comes along, how the
// words look, and the row of buttons under them.
import { bringAgain, draftOf, fileUrl, keepDrafts, pasted, pickFiles, takeAllOut, typed } from './chat.js'
import { isText, openText } from './artifact.js'
import { lost, seenOf, sort, srcOf, weight } from './media.js'
import { rich } from './rich.js'
import { byId, house, living, nameOf } from './house.js'
import { colourOf } from './creature.js'
import { strand } from './strand.js'
import { put, suggestAt, suggestKey } from './suggest.js'
import { byFinger } from './keyboard.js'
import { icon } from './ui.js'
import { html } from './view.js'
import { micButton } from './voice.js'

export const PIC = 'M3 4.500h14v11H3zM3 13l4-4 3.500 3.500L13 10l4 4M12.500 7.500h.1', FILM = 'M3 5.500h9.500v9H3zM12.500 9l4.500-2.500v7L12.500 11', CLIP = 'M15 9.500l-5.300 5.300a3.300 3.300 0 0 1-4.700-4.700L10.700 4.400a2.200 2.200 0 0 1 3.100 3.100l-5.500 5.500a1.100 1.100 0 0 1-1.600-1.600L11.500 6.600'
/** What comes along with the next message: to look at, and to take out. */
export function tray(room, draw) {
  const d = draftOf(room)
  const all = d.files.length + d.going.length + d.failed.length, few = all < 4
  if (!all) return ''
  const see = (f) => (sort(f) === 'pic' && !seenOf(f).bad ? html`<span class="tyi"><img src=${srcOf(f)} alt=${f.name} onerror=${() => void lost(f)}></span>` : sort(f) === 'film' ? html`<span class="tyi"><video src=${fileUrl(f.id)} preload="metadata" muted aria-label=${f.name}></video>${icon('play', 20, 2)}</span>`
    : f.head ? html`<button type="button" class="tyh" aria-label=${`Open ${f.name}`} onclick=${() => openText({ name: f.name, url: fileUrl(f.id) })}><span>${f.head}</span><b>Pasted</b></button>`
      : html`<span class="tyf"><b class="el">${f.name}</b><small>${sort(f) === 'snd' ? 'Sound' : sort(f) === 'pic' ? 'Picture' : isText(f.name) ? 'Text' : 'File'}, ${weight(f.size)}</small></span>`)
  return html`<ul class="tyr" key="tray" aria-label="What comes along">${d.files.map((f, i) => html`<li key=${f.id} data-tip=${f.name}>${see(f)}<button type="button" class="tyx" aria-label=${`Take out ${f.name}`} onclick=${() => { d.files.splice(i, 1); keepDrafts(); draw() }}>${icon('close', 12, 2.6)}</button></li>`)}${d.going.map((f, i) => html`<li key=${`g${i}`}><span class="tyf"><b class="el">${f.name}</b><small>${f.part ? `${Math.round(f.part * 100)}%` : 'On its way'}</small><i style=${`width:${Math.round(f.part * 100)}%`}></i></span><button type="button" class="tyx" aria-label=${`Stop ${f.name}`} onclick=${() => f.drop?.()}>${icon('close', 12, 2.6)}</button></li>`)}${d.failed.map((f, i) => html`<li key=${`b${i}`}><button type="button" class="tyf tyb" aria-label=${`${f.name} failed. Try again`} onclick=${() => void bringAgain(room)}><b class="el">${f.name}</b><small>Failed. <u>Try again</u></small></button><button type="button" class="tyx" aria-label=${`Take out ${f.name}`} onclick=${() => { d.failed.splice(i, 1); draw() }}>${icon('close', 12, 2.6)}</button></li>`)}</ul><div class=${few ? '' : 'tya'}><p class=${d.soon || !few ? 'tys' : 'vh'} role="status">${d.soon ? 'It goes out when the files are here' : d.coming ? `${d.coming} on the way` : d.files.length === 1 ? d.files[0].name : `${d.files.length} files${few ? '' : `, ${weight(d.files.reduce((n, f) => n + (f.size ?? 0), 0))}`}`}</p>${few ? '' : html`<button type="button" class="tx" onclick=${() => takeAllOut(room)}>Take all out</button>`}</div>`
}

// ---- form. It is typed as marks (**bold**), so agents and the person see the same; the buttons only put the marks there
const FORMS = [
  { name: 'Bold', key: 'b', mark: '**', show: html`<b>B</b>` }, { name: 'Italic', key: 'i', mark: '*', show: html`<em>I</em>` }, { name: 'Struck out', mark: '~~', show: html`<s>S</s>` }, { name: 'Code', key: 'e', mark: '`', show: html`<code>&lt;/&gt;</code>` },
  { name: 'List', line: '- ', show: icon('M8 5h9M8 10h9M8 15h9M3.500 5h.1M3.500 10h.1M3.500 15h.1', 19) }, { name: 'Numbers', line: '1. ', show: html`<b>1.</b>` }, { name: 'Quote', line: '> ', show: icon('M4 4v12M8 6h9M8 10h9M8 14h6', 19) }, { name: 'Link', key: 'u', link: true, show: icon('M8.500 11.500l3-3M9 6l1.500-1.500a3.200 3.200 0 0 1 4.500 4.500L13.500 10.500M11 14l-1.500 1.500A3.200 3.200 0 0 1 5 11l1.500-1.500', 19) },
]
function form(t, f) {
  const a = t.selectionStart, b = t.selectionEnd, v = t.value, marked = v.slice(a, b)
  if (f.link) { const at = /^https?:\/\/\S+$/.test(marked), text = at ? `[](${marked})` : `[${marked}](https://)`; return put(t, text, a + (at ? 1 : marked.length + 3), a + (at ? 1 : text.length - 1)) }
  if (f.line) {
    const from = v.lastIndexOf('\n', a - 1) + 1, end = v.indexOf('\n', b) < 0 ? v.length : v.indexOf('\n', b), l = v.slice(from, end).split('\n'), had = l.every((x) => /^(?:[-*] |\d+\. |> )/.test(x) && (f.line === '1. ' ? /^\d/.test(x) : x.startsWith(f.line)))
    const text = l.map((x, i) => (had ? '' : f.line === '1. ' ? `${i + 1}. ` : f.line) + x.replace(/^(?:[-*] |\d+\. |> )/, '')).join('\n')
    t.setSelectionRange(from, end)
    return put(t, text, l.length > 1 ? from : from + text.length, from + text.length)
  }
  const block = f.mark === '`' && marked.includes('\n'), m = f.mark, n = m.length
  if (block) return put(t, `\`\`\`\n${marked}\n\`\`\``, a + 4, a + 4 + marked.length)
  // pressed again, the marks go
  if (v.slice(a - n, a) === m && v.slice(b, b + n) === m && (n > 1 || v[a - 2] !== m)) { t.setSelectionRange(a - n, b + n); return put(t, marked, a - n, b - n) }
  put(t, m + marked + m, a + n, b + n)
}
/** The next line of a list begins like the one before; an empty one ends the list. */
function nextLine(e, t) {
  const a = t.selectionStart, from = t.value.lastIndexOf('\n', a - 1) + 1, m = /^(\s*)(?:([-*])|(\d{1,4})\.) (.*)$/.exec(t.value.slice(from, a))
  if (!m || a !== t.selectionEnd) return
  e.preventDefault()
  if (!m[4]) { t.setSelectionRange(from, a); return document.execCommand('delete') }
  const text = `\n${m[1]}${m[2] ?? `${Number(m[3]) + 1}.`} `
  put(t, text, a + text.length, a + text.length)
}

/** The words once more, unseen behind the box, only so that the names of agents and drafts in them stand out. */
function marks(text) {
  const names = [...new Set([...living().map(nameOf), ...house.drafts.map((d) => d.name)])].filter((n) => n.length > 2 && text.includes(n)).sort((a, b) => b.length - a.length)
  if (!names.length) return ''
  const some = new RegExp(`(?<![\\p{L}\\p{N}])(${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}\\p{N}])`, 'u')
  return html`<div class="cmk" key="marks" aria-hidden="true"><div>${text.split(some).map((t, i) => (i % 2 ? html`<mark>${t}</mark>` : t))}${'\n'}</div></div>`
}
const along = (t) => { const m = t.previousElementSibling?.firstElementChild; if (m) m.style.transform = `translateY(${-t.scrollTop}px)` }
/** A name short enough to stand whole in an empty box, which cuts off what is longer without a sign. */
export const briefly = (s, n = 34) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)
/** The box itself. `S.form`: its row of forms is open, `S.seen`: how it will look is shown instead. */
export function field({ S, id, room, label, holds, draw, /** after a letter: nothing but the box has changed */ light = draw, key, send }) {
  const d = draftOf(room)
  const bar = S.form ? html`<div class="fmb" key="form" role="toolbar" aria-label="How it looks">${FORMS.map((f) => html`<button type="button" aria-label=${f.name} data-tip=${f.key ? `${f.name}, Ctrl ${f.key.toUpperCase()}` : f.name} ?disabled=${!!S.seen} onpointerdown=${(e) => e.preventDefault()} onclick=${(e, b) => { const t = b.closest('form').querySelector('textarea'); if (t) form(t, f) }}>${f.show}</button>`)}<button type="button" class="fms" aria-pressed=${String(!!S.seen)} ?disabled=${!S.seen && !d.text.trim()} onclick=${() => { S.seen = !S.seen; draw() }}>${icon('eye', 18)}${S.seen ? 'Write on' : 'See it'}</button></div>` : ''
  return html`${bar}${S.form && S.seen ? html`<div class="fmv" key="seen" tabindex="0" aria-label="How it will look">${rich(d.text)}</div>` : html`<label class="vh" for=${id} key="label">${label}</label><div class="cmb" key="box">${marks(d.text)}<textarea id=${id} key="words" rows="1" maxlength="4000" placeholder=${holds} value=${d.text} onscroll=${(_e, t) => along(t)} onclick=${(_e, t) => suggestAt(room, t, draw)} onkeyup=${(_e, t) => suggestAt(room, t, draw)} oninput=${(e, t) => { typed(room, t.value); d.pick = null; suggestAt(room, t); light(); along(t) }} onpaste=${(e, t) => pasted(room, e, t)} onkeydown=${(e, t) => {
    if (suggestKey(room, e, t, draw)) return
    const f = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && FORMS.find((x) => x.key === e.key.toLowerCase())
    if (f) { e.preventDefault(); return form(t, f) }
    if (e.key === 'Enter' && !e.isComposing) { if (e.shiftKey || byFinger()) return nextLine(e, t); e.preventDefault(); return send() }
    key?.(e)
  }}></textarea></div>`}`
}
/** The strands under the words, for a room as roomOf() gives it. */
export function strands(S, r) {
  const who = r.kind === 'one' ? [byId(r.creature) ?? { id: r.creature }] : r.members.map((m) => byId(m.creature) ?? { id: m.creature }), at = who.find((c) => c.awake)
  return strand({ colour: colourOf(at ?? who[0]), works: !!at, voice: S.voice && !S.voice.file ? S.voice.bars : null })
}
/** The buttons beside it. `before`: what the page adds at the left; `few`: files are brought by that. */
export function tools({ S, room, draw, before = '', few = false }) {
  const d = draftOf(room), off = !!d.edit, b = (name, pic, kind, cls = '') => html`<button type="button" class=${`rnd${cls}`} key=${name} aria-label=${name} data-tip=${name} ?disabled=${off} onclick=${() => pickFiles(room, kind)}>${icon(pic, 20)}</button>`
  return html`<div class="tls" key="tools">${before}${few ? '' : html`${b('Add pictures', PIC, 'picture')}${b('Add videos', FILM, 'film', ' wdo')}${b('Add files', CLIP, '')}`}<button type="button" class="rnd aa" key="form" aria-label="Form of the words" data-tip="Bold, lists, code" aria-expanded=${String(!!S.form)} onclick=${() => { S.form = !S.form; S.seen = false; draw() }}>Aa</button><span class="gap"></span>${off ? '' : micButton(S, room)}<button type="submit" class="rnd snb" key="send" aria-label="Send" data-tip="Send, Enter" ?disabled=${d.sending || !!d.soon || !(d.text.trim() || d.files.length || d.coming)}>${icon('up', 20, 2)}</button></div>`
}
