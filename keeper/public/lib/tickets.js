// Tickets of projects, where somebody names them: "TIDE-14" in what was written, and "#" while one writes. Plain values in
// and out (the projects as the home gives them), so it can be tried without a browser.

const KEY = /(?<![\w/#-])([A-Z][A-Z0-9]{0,5})-(\d{1,6})(?![\w-])/g
const MAX = 3, OFFERED = 6
/** The tickets that a text names, each once, in their order: [{ project, step }]. At most three. */
export function ticketsIn(text, projects) {
  const out = [], seen = new Set()
  for (const m of String(text ?? '').matchAll(KEY)) {
    const p = (projects ?? []).find((x) => x.code === m[1]), s = p?.steps.find((x) => x.n === Number(m[2]) && x.state !== 'dropped')
    if (!s || seen.has(s.key)) continue
    seen.add(s.key); out.push({ project: p, step: s })
    if (out.length === MAX) break
  }
  return out
}
/** What is typed after a "#" at the end of a text, or null when there is none. */
export const hashIn = (text) => /(?:^|\s)#([\w-]*)$/.exec(String(text ?? ''))?.[1] ?? null
/** The tickets to offer for what is typed after "#": those of the project of this room first, open ones before done ones,
 *  found by their key or by words of their title. */
export function ticketsLike(text, room, projects) {
  const q = hashIn(text)
  if (q === null) return []
  const w = q.toLowerCase(), l = []
  for (const p of projects ?? []) for (const s of p.steps) if (s.state !== 'dropped' && (!w || s.key.toLowerCase().startsWith(w) || s.title.toLowerCase().includes(w))) l.push({ project: p, step: s })
  const rank = (x) => (String(x.project.room) === String(room) ? 0 : 2) + (x.step.state === 'done' ? 1 : 0)
  return l.sort((a, b) => rank(a) - rank(b) || b.step.since - a.step.since).slice(0, OFFERED)
}
/** The text with what was typed after "#" replaced by the key of a ticket. */
export const withTicket = (text, key) => `${String(text).replace(/#[\w-]*$/, '')}${key} `
/** How a ticket stands, in a word, and whether that needs its person. */
export function standsAs(p, s) {
  const col = p.columns?.find((c) => c.id === s.column)?.name ?? ''
  if (s.state === 'asks') return { words: 'Asks you', need: true, column: col }
  if (s.state === 'shown') return { words: 'Shows you', need: true, column: col }
  // whoever is in charge sees to one that is stuck; the person only where nobody else is
  if (s.state === 'stuck') return !s.up && p.lead ? { words: `Is stuck, ${p.lead.name ?? 'whoever is in charge'} sees to it`, need: false, column: col } : { words: 'Is stuck', need: true, column: col }
  if (s.state !== 'done' && s.aside) return { words: 'Put aside', need: false, column: col }
  if (s.state !== 'done' && s.lab) return { words: 'Waits for the Lab', need: false, column: col }
  if (s.rounds > 0 && !s.station && ['ready', 'working'].includes(s.state)) return { words: s.rounds === 1 ? 'Sent back' : `Sent back ${s.rounds} times`, need: false, live: s.state === 'working' && p.state === 'running', column: col }
  if (s.state === 'ready' && !s.who && !s.station) return { words: 'Your turn', need: true, column: col }
  return { words: col, need: false, live: s.state === 'working' && p.state === 'running', column: col }
}
