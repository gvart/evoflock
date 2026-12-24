import type { Creature, Need, Seen } from './observatory.ts'

const NUMBERS = ['Nobody', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten']
const many = (n: number) => NUMBERS[n] ?? String(n)
export type Look = Seen | { status: 'none' } | { status: 'looking' }

export const creaturesOf = (l: Look): Creature[] => (l.status === 'ok' ? l.creatures : [])
export const allPaused = (cs: Creature[]): boolean => { const c = cs.filter((x) => x.reachable); return c.length > 0 && c.every((x) => x.paused) }

/** The line on top of the panel, and what the picture in the bar is called. */
export function heading(l: Look): string {
  if (l.status === 'none') return 'No observatory yet'
  if (l.status === 'looking') return 'Looking for your observatory'
  if (l.status === 'offline') return 'Can’t reach the observatory'
  if (l.status === 'login') return 'You are not logged in'
  if (!l.creatures.length) return 'Nobody lives here yet'
  if (allPaused(l.creatures)) return l.creatures.length === 1 ? `${l.creatures[0]!.name} is paused` : 'Everybody is paused'
  const n = l.creatures.filter((c) => c.awake).length
  return `${many(n)} ${n > 1 ? 'are' : 'is'} awake`
}

export const needKey = (id: string, n: Need): string => `${id} ${n.kind} ${n.text}`
export type Waiting = { id: string; name: string; text: string; key: string; canPutAway: boolean }
/** What waits for the person. Something put away stays away until its words change; a security alert can't be put away. */
export function waiting(cs: Creature[], away: string[]): Waiting[] {
  return cs.flatMap((c) => c.needs.map((n) => ({ id: c.id, name: c.name, text: n.text, key: needKey(c.id, n), canPutAway: !n.security })))
    .filter((w) => !w.canPutAway || !away.includes(w.key))
}

export type Notice = { kind: 'wrote' | 'needs'; id: string; title: string; body: string }
/** What is new since the last look. The first look tells nothing: what was there before the app is not news. */
export function news(before: Look, after: Look): Notice[] {
  if (before.status !== 'ok' || after.status !== 'ok') return []
  const was = new Map(before.creatures.map((c) => [c.id, c]))
  return after.creatures.flatMap((c) => {
    const old = was.get(c.id)
    // one that could not be read last time has no "before" to compare with
    if (!old?.reachable) return []
    const known = new Set(old.needs.map((n) => needKey(c.id, n)))
    return [
      ...(c.wrote && c.wrote.at > (old.wrote?.at ?? 0) ? [{ kind: 'wrote' as const, id: c.id, title: `${c.name} wrote to you`, body: c.wrote.text }] : []),
      ...c.needs.filter((n) => !known.has(needKey(c.id, n))).map((n) => ({ kind: 'needs' as const, id: c.id, title: `${c.name} needs you`, body: n.text })),
    ]
  })
}

/** The heads on the edge of the screen: those that wrote first, then the awake ones. At most five, six when that is everybody. */
export function heads(cs: Creature[], open: string | null): { shown: Creature[]; more: number } {
  const rank = (c: Creature) => (c.id === open ? 0 : c.unread ? 1 : c.awake ? 2 : 3)
  const sorted = [...cs].sort((a, b) => rank(a) - rank(b))
  const shown = sorted.length <= 6 ? sorted : sorted.slice(0, 5)
  // each keeps its place in the row: only who is in it changes
  return { shown: cs.filter((c) => shown.includes(c)), more: cs.length - shown.length }
}
