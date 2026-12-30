// What an agent is for: the categories of evoflock.com with their signs, under the name of every agent and every draft.
import { of, put } from './api.js'
import { askDrafts, nameOf, refresh } from './house.js'
import { did, icon, pick } from './ui.js'
import { html } from './view.js'

/** As src/categories.ts of the site and src/bench-pack.ts here: [its id, its name, the word on its chip, its hue, its sign]. */
const ALL = [
  ['team', 'Leading a team', 'Team', 300, 'M10 7.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM4.500 17a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM15.500 17a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM10 7.500V10M4.500 13c0-2 1.500-3 5.500-3s5.500 1 5.500 3'],
  ['office', 'Office and numbers', 'Office', 255, 'M4 3h12v14H4zM7 7h6M7 10.500h6M7 14h3'],
  ['research', 'Reading and research', 'Research', 205, 'M4 4h5a2 2 0 0 1 1 1 2 2 0 0 1 1-1h5v11h-5a2 2 0 0 0-1 1 2 2 0 0 0-1-1H4zM10 5v11'],
  ['writing', 'Writing', 'Writing', 180, 'M4 16l1-4 8.500-8.500 3 3L8 15z'],
  ['code', 'Code and servers', 'Code', 155, 'M7 6l-4 4 4 4M13 6l4 4-4 4'],
  ['travel', 'Travel', 'Travel', 235, 'M3 9l14-6-5 14-3-5.500zM9 11.500l8-8.500'],
  ['home', 'Home and family', 'Home', 45, 'M3 10l7-6 7 6M5 9v8h10V9'],
  ['learning', 'Learning', 'Learning', 130, 'M10 4l8 4-8 4-8-4zM5 9.800V14c3 2 7 2 10 0V9.800'],
  ['customers', 'Customers', 'Customers', 280, 'M4 4h12v9H9l-4 3.500V13H4z'],
  ['video', 'Pictures and video', 'Video', 20, 'M3 5h9v10H3zM12 9l5-3v8l-5-3'],
  ['music', 'Music and sound', 'Music', 335, 'M7 15a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM17 13a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM7 15V5l10-2v10'],
  ['games', 'Games', 'Games', 110, 'M6 6h8a4 4 0 0 1 4 4v1a3 3 0 0 1-5.500 1.500h-5A3 3 0 0 1 2 11v-1a4 4 0 0 1 4-4zM6.500 8v3M5 9.500h3M13.500 9.500h.01'],
  ['other', 'Other', 'Other', null, 'M4 10a1 1 0 1 0 2 0 1 1 0 1 0-2 0M9 10a1 1 0 1 0 2 0 1 1 0 1 0-2 0M14 10a1 1 0 1 0 2 0 1 1 0 1 0-2 0'],
]
export const CATEGORIES = ALL.map(([value, label]) => ({ value, label }))
/** The same, as tiles to choose from: the short word and the sign. */
export const CATEGORY_TILES = ALL.map(([value, label, word, , sign]) => ({ value, label, word, sign }))

const known = (x) => ALL.find(([k]) => k === x?.category)
const hued = (p) => (p[3] === null ? null : `--hue:${p[3]}`)
/** A small chip in the colour of its kind. Nothing for one that nobody gave a purpose (“Other”), or whose house is older than this app
 *  and does not say it. */
export function purpose(x) {
  const p = known(x)
  return p && p[0] !== 'other' ? html`<span class="ppz pzc" style=${hued(p)} title=${p[1]}><span class="pzi">${icon(p[4], 13, 2)}</span>${p[2]}</span>` : ''
}
/** Only its sign, beside a list that has the name. */
export const signOf = (x) => { const p = known(x); return p ? html`<span class=${`pzc${p[3] === null ? ' no' : ''} pzo`} style=${hued(p)}><span class="pzi">${icon(p[4], 17, 1.8)}</span></span>` : '' }
/** The list to choose another. `done`: called once it is kept. */
const list = (x, name, save, done) => (x?.category === undefined ? '' : pick({ value: x.category, label: `What ${name} is for`, options: CATEGORIES, onchange: async (v) => { if (await did(() => save(v), `${name} is under “${CATEGORIES.find((c) => c.value === v).label}” now.`)) await done() } }))
export const pickOfAgent = (c) => list(c, nameOf(c), (category) => of(c.id).put('/creature/purpose', { category }), refresh)
export const pickOfDraft = (d, again) => list(d, d.name, (category) => put(`/drafts/${d.id}`, { category }), () => Promise.all([askDrafts(), again()]))
