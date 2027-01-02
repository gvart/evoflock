// Who answers what the person writes in a room with several agents: one of them, and never all by themselves. The home decides it by
// this (keeper/src/chat.ts), and the box to write in says it beforehand (lib/whom.js). No model has a part in it.
// Without types for the page; who-answers.d.ts has the shapes.

/** So long after an agent spoke last, the next words go on with that one. */
export const GOES_ON = 10 * 60_000

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const NOT_IN = '(?<![\\p{L}\\p{N}_])', NOT_ON = '(?![\\p{L}\\p{N}_])'
const HI = '(?:(?:hi|hey|hello|ok|okay|so|and|please|dear)[\\s,]+)*'
const EACH = '(?:everyone|everybody|all|both|team|folks|guys|you two|you all)'
const ALL = [
  new RegExp(`${NOT_IN}@(?:all|everyone|everybody)${NOT_ON}`, 'iu'),
  new RegExp(`${NOT_IN}(?:all|each|both) of you${NOT_ON}`, 'iu'),
  // called at the beginning or at the end, and not only spoken of: "everyone: ...", "hi all", "what do you think, everyone?"
  new RegExp(`^\\s*${EACH}\\s*(?:[,:!?]|$)`, 'iu'),
  new RegExp(`^\\s*(?:hi|hey|hello|good (?:morning|afternoon|evening))[\\s,]+${EACH}${NOT_ON}`, 'iu'),
  new RegExp(`,\\s*${EACH}\\s*[?!.]*\\s*$`, 'iu'),
]

/** Whom the words name: with @, or called at the beginning, or the only one that is named at all. Two that are only spoken of are
 *  nobody's turn: then the one who leads answers, and asks them. */
function named(text, members) {
  const l = members.filter((m) => m.name).sort((a, b) => b.name.length - a.name.length)
  // a longer name is not also the shorter one in it: "Moss Two" is not "Moss"
  const found = (before) => { let t = text; const out = []; for (const m of l) { const re = new RegExp(`${before}${esc(m.name)}${NOT_ON}`, 'giu'), cut = t.replace(re, ' \u0000 '); if (cut !== t) { out.push(m.id); t = cut } } return out }
  const at = found(`${NOT_IN}@`)
  if (at.length) return at
  if (!l.length) return []
  const one = `(?:${l.map((m) => esc(m.name)).join('|')})${NOT_ON}`
  const head = new RegExp(`^\\s*${HI}(${one}(?:\\s*(?:,|and|&|\\+)\\s*${one})*)\\s*(?:[,:!?]|$)`, 'iu').exec(text)?.[1]
  if (head) return l.filter((m) => new RegExp(`${NOT_IN}${esc(m.name)}${NOT_ON}`, 'iu').test(l.filter((o) => o !== m && o.name.length > m.name.length).reduce((t, o) => t.replace(new RegExp(`${NOT_IN}${esc(o.name)}${NOT_ON}`, 'giu'), ' '), head))).map((m) => m.id)
  const some = found(NOT_IN)
  return some.length === 1 ? some : []
}

/** {ids, why}; why: 'all' (they were all asked), 'answers' (to words of that one), 'named', 'goes on' (with the one who spoke last), 'lead', 'for' (for the one who leads, who can't). `off`: those who
 *  begin nothing now, as they are on pause or their program does not run: nobody's turn falls to them while another one is there. */
export function whoAnswers({ text, members, lead, last = null, answers = null, poll = false, off = [], now }) {
  const all = members.map((m) => m.id), here = (l) => all.filter((id) => l.some((x) => String(x) === String(id)))
  if (poll || all.length < 2 || ALL.some((re) => re.test(text))) return { ids: all, why: 'all' }
  const up = (l) => l.filter((id) => !off.some((x) => String(x) === String(id)))
  const by = here(named(text, members))
  if (by.length) return { ids: by, why: 'named' }
  // an answer to an agent is for that one, and one to words of the person for those who had these
  const to = answers && here(answers.creature === null ? answers.to ?? [] : [answers.creature])
  if (to?.length) return { ids: to, why: 'answers' }
  // what an agent said to another one is no talk with the person
  const on = last && last.creature !== null && !last.to && now - last.at < GOES_ON ? up(here([last.creature])) : []
  if (on.length) return { ids: on, why: 'goes on' }
  const one = here([lead])
  const turn = one.length ? one : all.slice(0, 1), rest = up(turn).length ? [] : up(all).slice(0, 1)
  return rest.length ? { ids: rest, why: 'for' } : { ids: turn, why: 'lead' }
}
