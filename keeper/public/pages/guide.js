// How it works, in ten small toys: a job, a team, then genomes, versions, mixing and breeding, and at last how one lives.
// Nothing here touches a creature that lives. #/guide/mixing opens one chapter.
import { unset } from '../lib/house.js'
import { icon, isPhone } from '../lib/ui.js'
import { sky } from '../lib/parts.js'
import { html } from '../lib/view.js'
import { breeding, day, growing, memory, mixing, same, versions } from './guide-lives.js'
import { genome, job, team } from './guide-work.js'

export const CHAPTERS = [job, team, genome, versions, mixing, breeding, memory, day, growing, same]
// kept until the page is loaded again: whoever looks something up in the app comes back to where they were
const played = new Map(CHAPTERS.map((c) => [c.id, c.start()])), tried = new Set()
let last = CHAPTERS[0].id, fresh = false

const at = (cx) => CHAPTERS.find((c) => c.id === cx.sub[0]) ?? CHAPTERS.find((c) => c.id === last)
function toy(cx, c) {
  const put = (o) => { const s = played.get(c.id); played.set(c.id, { ...s, ...(typeof o === 'function' ? o(s) : o) }); cx.draw() }
  return { s: played.get(c.id), small: isPhone() || innerWidth < 1240, set: (o) => { tried.add(c.id); put(o) }, later: (ms, o) => setTimeout(() => put(o), ms) }
}

export default {
  css: true,
  turn() { fresh = true },
  drawn(cx) { if (!fresh) return; fresh = false; cx.el.scrollTop = 0; const h = cx.el.querySelector('h1'); h.tabIndex = -1; h.focus({ preventScroll: true }) },
  view(cx) {
    const c = at(cx), i = CHAPTERS.indexOf(c), t = toy(cx, c), did = tried.has(c.id), phone = isPhone(), next = CHAPTERS[i + 1]
    last = c.id
    const to = (x) => cx.href('guide', { sub: x.id })
    const says = html`<p role="status" class=${`gsy ${phone && !did ? 'todo' : ''}`}>${phone && !did ? c.todo : c.says(t)}</p>`
    return html`<div class="gd tall">${sky(phone ? 300 : 520, '')}<header class="gh"><b>How it works</b><nav aria-label="Chapters" class="gdt">${CHAPTERS.map((x) => html`<a href=${to(x)} aria-current=${x === c ? 'step' : null} data-tip=${x.name}><span class="gtk" aria-hidden="true">${tried.has(x.id) ? icon('check', 13, 3.2) : ''}</span><span class="gdn">${x.name}</span>${tried.has(x.id) ? html`<span class="vh">, tried</span>` : ''}</a>`)}</nav><a class="tx" href="#/">Close</a></header>
      <div class="gg"><div class="gl"><div><p class="gno">${i + 1} of ${CHAPTERS.length}</p><h1>${c.title}</h1><p class="sf">${c.line}</p>${phone ? says : html`<p class="todo">${c.todo}</p>`}</div>
        <div class="gnv">${i ? html`<a key="back" class="btn qt bk" href=${to(CHAPTERS[i - 1])}>Back</a>` : ''}<span>${unset() ? '' : html`<a class="tx" href=${cx.href(c.link[0])}>${c.link[1]}</a>`}</span>${next ? html`<a key="next" class="btn pri" href=${to(next)}>Next</a>` : html`<a key="done" class="btn pri end" href="#/">Done</a>`}</div></div>
        <div class=${`gr ${t.small ? 'sl' : ''} ${c.below ? 'below' : ''}`} key=${c.id}>${c.view(t)}${phone ? '' : says}</div></div></div>`
  },
}
