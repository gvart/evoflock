import type { People } from './chat.ts'

/** What an agent hears after the yes to a team it proposed: who is there, and who is only a file yet or still on evoflock.com.
 *  Without that it begins as if all were there, and waits for somebody that nobody woke. */

/** The words of the yes, as the tool propose_team asks for it. */
export const TEAM_YES = 'Go on with this team'
export const TEAM_ABOUT = 'The team'
/** One that a yes was said to: the question, who asked it, and its file. `told`: whether that one heard already that some are missing. */
export type TeamYes = { id: number; creature: number; file: string; told: boolean }
export type Teams = {
  /** Those whose team is not known to be complete. */ teams(): TeamYes[]
  /** The words of a file. */ teamText(file: string): string | null
  /** `done`: there is nothing more to tell about it. */ teamTold(id: number, done: boolean): void
  tellAnswer(creature: number, text: string, wakes: boolean): void
}
type Member = { name: string; from: string }
const clean = (s: string) => s.replace(/\p{C}+/gu, ' ').replace(/\s+/g, ' ').trim()
/** As it was written by an agent; null when it is something else. */
export function membersOf(t: string | null): Member[] | null {
  try {
    const v = JSON.parse(t ?? '') as { format?: unknown; members?: unknown }
    if (v?.format !== 'evoflock-team' || !Array.isArray(v.members)) return null
    return v.members.slice(0, 12).flatMap((m: { name?: unknown; from?: unknown } | null) => { const name = typeof m?.name === 'string' ? clean(m.name).slice(0, 60) : ''; return name ? [{ name, from: String(m!.from) }] : [] })
  } catch { return null }
}
const and = (l: string[]) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`)
const HOW: Record<string, string> = { draft: 'a draft, not awake yet', site: 'on evoflock.com, not brought in yet' }

export function teamNews(chat: Teams, people: Pick<People, 'ids' | 'name' | 'life' | 'bornAs'>): void {
  const open = chat.teams()
  if (!open.length) return
  const low = (s: string | null | undefined) => clean(s ?? '').toLowerCase(), alive = people.ids().filter((id) => people.life(id))
  const here = new Set(alive.map((id) => low(people.name(id))))
  // whoever woke a draft may have given it another name: then it is here all the same, and is told of by the name it has now
  const as = new Map(alive.flatMap((id) => { const was = low(people.bornAs?.(id)), is = clean(people.name(id) ?? ''); return was && is && was !== is.toLowerCase() ? [[was, is] as const] : [] }))
  for (const t of open) {
    const all = membersOf(chat.teamText(t.file))
    if (!all?.length) { chat.teamTold(t.id, true); continue }
    const there = all.filter((m) => here.has(low(m.name)) || as.has(low(m.name))), missing = all.filter((m) => !there.includes(m)), names = (l: Member[]) => and(l.map((m) => (here.has(low(m.name)) || !as.has(low(m.name)) ? m.name : `${m.name} (now called ${as.get(low(m.name))})`)))
    if (!missing.length) {
      if (t.told) chat.tellAnswer(t.creature, `Now everyone of the team that your person said yes to is here: ${names(all)}. What waited for them can begin.`, true)
      chat.teamTold(t.id, true)
    } else if (!t.told) {
      chat.tellAnswer(t.creature, `Your person said yes to the team, but not everyone is here. Here: ${there.length ? names(there) : 'nobody'}. Missing: ${and(missing.map((m) => `${m.name} (${HOW[m.from] ?? 'nobody of that name lives here'})`))}. ${missing.some((m) => HOW[m.from]) ? `Only your person can bring them: the card of the team in Talk has a button for it. Tell them once, in one sentence, that this press is missing. ` : ''}Begin with what the others can do; what needs ${names(missing)} waits. You are told when all are here.`, false)
      chat.teamTold(t.id, false)
    }
  }
}
