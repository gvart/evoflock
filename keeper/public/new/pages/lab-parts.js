// What the pages of the lab share: the column that leads from one to the other, and the glass they draw on.
// A page that uses it has `@import url("lab-parts.css");` first in its own css.
import { href } from '../routes.js'
import { house } from '../lib/house.js'
import { band } from '../lib/parts.js'
import { icon, isPhone } from '../lib/ui.js'
import { html } from '../lib/view.js'

const PARTS = [
  { name: 'lab', title: 'Breed', line: 'Make a better one', pic: 'M4 3c0 7 12 7 12 14M16 3c0 7-12 7-12 14M5.500 6h9M5.500 14h9' },
  { name: 'tests', title: 'Tests', line: 'See who can do what', pic: 'M4 10l4 4 8-9' },
  { name: 'train', title: 'Train', line: 'Get better at one thing', pic: 'M3 15l5-5 3 3 6-7M12 6h5v5' },
  { name: 'experiments', title: 'Experiments', line: 'Try two ways', pic: 'M8 3v5l-4.500 7.500A1.500 1.500 0 0 0 5 17.500h10a1.500 1.500 0 0 0 1.500-2L12 8V3M7 3h6' },
  { name: 'family', title: 'Family', line: 'Who comes from whom', pic: 'M10 4v5M5 16v-3.500h10V16M10 9v3.500' },
]
const waits = (p) => (p.name === 'train' && house.labWaits ? html`<span class="lwt">${house.labWaits} to decide</span>` : '')

/** A page of the lab: labPage(cx, 'family', content, side). `now` is the entry that is marked: lab, tests, train, experiments
 *  or family. The page's h1 is here; what the content begins with is an h2. `side`: a column of its own at the right, under
 *  the content on a phone. */
export function labPage(cx, now, content, side = null) {
  const at = PARTS.find((p) => p.name === now), title = html`The lab<span class="vh">: ${at.title}</span>`
  if (isPhone()) return html`${band({ title, line: at.line })}<div class="mainx"><nav aria-label="The lab" class="lnm">${PARTS.map((p) => html`<a href=${href(p.name)} aria-current=${p === at ? 'page' : null}>${icon(p.pic, 21)}<span>${p.title}</span>${waits(p)}</a>`)}</nav>${content}${side ?? ''}</div>`
  return html`<div class=${`lpg${side ? ' lsd' : ''}`}><div class="lcl"><h1>${title}</h1><nav aria-label="The lab">${PARTS.map((p) => html`<a class="lnv" href=${href(p.name)} aria-current=${p === at ? 'page' : null}>${icon(p.pic, 21)}<span><b>${p.title}</b><span class="sm">${p.line}</span>${waits(p)}</span></a>`)}</nav><a class="tx lhw" href=${href('guide')}>${icon('ask', 18)}Show me how it works</a></div><div class="lct">${content}</div>${side ? html`<div class="lct lsc">${side}</div>` : ''}</div>`
}

/** The glass that things are looked at on, with its corners. */
export const glass = (inside, { height, label } = {}) => html`<div class="lgl" style=${height ? `height:${height}px` : ''} role=${label ? 'group' : null} aria-label=${label ?? null}><i class="lgd" aria-hidden="true"></i><i class="lcr" aria-hidden="true"></i><i class="lcr b" aria-hidden="true"></i>${inside}</div>`
