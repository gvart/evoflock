// The braid at the left of Talk: one strand for each voice, in its colour, a bead for each thing it said, and a thread from
// an answer to what it answers. It is measured from the list beside it and drawn into its own layer.
import { html } from '../lib/view.js'
import { who } from './talk-parts.js'

const LEFT = 74
/** Where the strand of a voice is at this height. */
const across = (i, n, y, wide) => LEFT * Math.min(1, wide / 260) + i * Math.min(62, (wide - 128) / Math.max(1, n - 1)) + Math.sin(y / 74 + i * 2.1) * Math.min(13, wide / 20)

/** rows: [{id, voice, y, size, to, focus}], voices: [{id, colour}], `shift`: how far the wave has moved, so that older words do not shake it */
export function braid({ rows, voices, wide, height, shift }) {
  const at = (v, y) => across(Math.max(0, voices.findIndex((x) => x.id === v)), voices.length, y + shift, wide), f = (v) => v.toFixed(1)
  const strand = (v) => { let d = ''; for (let y = -20; y <= height + 20; y += 12) d += `${d ? 'L' : 'M'}${f(at(v.id, y))} ${y}`; return d }
  const thread = (hot) => rows.flatMap((b) => {
    const a = b.to !== null && rows.find((x) => x.id === b.to)
    if (!a || (a.focus || b.focus) !== hot) return []
    const p = at(a.voice, a.y), q = at(b.voice, b.y), k = (b.y - a.y) * 0.55
    return [`M${f(p)} ${f(a.y)}C${f(p)} ${f(a.y + k)} ${f(q)} ${f(b.y - k)} ${f(q)} ${f(b.y)}`]
  }).join('')
  return html`<svg width=${wide} height=${height}>${voices.map((v) => html`<path key=${`v${v.id}`} class="bst" d=${strand(v)} style=${`stroke:${v.colour}`}/>`)}<path key="n" class="tkth" d=${thread(false) || 'M0 0'}/><path key="h" class="tkth hot" d=${thread(true) || 'M0 0'}/></svg>${rows.map((r) => {
    const c = voices.find((v) => v.id === r.voice)?.colour ?? 'var(--t3)', place = `left:${f(at(r.voice, r.y))}px;top:${f(r.y)}px`
    return r.focus ? html`<span class="bfc" key=${r.id} style=${`${place};--k:${c}`}>${who(r.voice, 58)}</span>` : html`<i key=${r.id} class="bbd" style=${`${place};width:${r.size}px;height:${r.size}px;background:${c}`}></i>`
  })}`
}
