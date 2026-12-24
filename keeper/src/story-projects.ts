/** What Story says of a folder besides its files: whether it works on it, or is done with it, or let it go. A creature never
 *  says that of a folder. It says it of its goals, so a goal that names the folder counts; without one the files do, and
 *  they only tell that it works on it. */

export type StoryGoal = { id: number; text: string; status: string; at: number; steps: string[] }
export type ProjectState = 'working' | 'done' | 'dropped'
export type Stated = { /** null: nothing says it */ state: ProjectState | null; /** the goal it was taken from; without one it was taken from when its files changed */ goal: { id: number; text: string } | null }

const DAY = 24 * 60 * 60_000
/** Touched so lately, it works on it. */
export const FRESH_MS = 3 * DAY
/** Files are often finished a little after the goal was called done. */
const AFTER_MS = 60 * 60_000
const OF: Record<string, ProjectState> = { active: 'working', done: 'done', dropped: 'dropped' }

const wordsOf = (s: string) => s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean)
/** Words that many folders and goals share, and that say nothing of which one is meant. */
const DULL = new Set(['a', 'an', 'and', 'the', 'my', 'of', 'to', 'for', 'in', 'on', 'new', 'old', 'test', 'file', 'files', 'project', 'projects', 'note', 'notes', 'work', 'stuff', 'home', 'data', 'src', 'app'])
/** Whether a text speaks of the thing with this name: all the words of the name, one after the other. */
function names(text: string, name: string): boolean {
  const n = wordsOf(name)
  if (n.every((w) => DULL.has(w) || w.length < 3)) return false
  return ` ${wordsOf(text).join(' ')} `.includes(` ${n.join(' ')} `)
}

export function stateOf(p: { name: string; title: string; lastAt: number }, goals: StoryGoal[], now: number): Stated {
  const goal = goals.filter((g) => OF[g.status] && [g.text, ...g.steps].some((t) => names(t, p.name) || names(t, p.title)))
    // one it works on counts before any that is over; then the newest
    .sort((a, b) => Number(b.status === 'active') - Number(a.status === 'active') || b.at - a.at)[0]
  const fresh = p.lastAt >= now - FRESH_MS
  // it went on after it had called it done or dropped
  if (goal && (goal.status === 'active' || p.lastAt <= goal.at + AFTER_MS || !fresh)) return { state: OF[goal.status]!, goal: { id: goal.id, text: goal.text.slice(0, 300) } }
  return { state: fresh ? 'working' : null, goal: null }
}
