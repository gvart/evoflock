import type { Asked, Creature, Need, Seen, SignedOut } from './observatory.ts'

const NUMBERS = ['Nobody', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten']
const many = (n: number) => NUMBERS[n] ?? String(n)
export type Look = Seen | { status: 'none' } | { status: 'looking' }

export const creaturesOf = (l: Look): Creature[] => (l.status === 'ok' ? l.creatures : [])
export const allPaused = (cs: Creature[]): boolean => { const c = cs.filter((x) => x.reachable); return c.length > 0 && c.every((x) => x.paused) }

/** The line on top of the panel, and what the picture in the bar is called. */
export function heading(l: Look): string {
  if (l.status === 'none') return 'Not connected yet'
  if (l.status === 'looking') return 'Looking for Evoflock'
  if (l.status === 'offline') return 'Can’t reach Evoflock'
  if (l.status === 'login') return 'You are not logged in'
  if (!l.creatures.length) return 'Nobody lives here yet'
  if (allPaused(l.creatures)) return l.creatures.length === 1 ? `${l.creatures[0]!.name} is paused` : 'Everybody is paused'
  const n = l.creatures.filter((c) => c.awake).length
  return `${many(n)} ${n > 1 ? 'are' : 'is'} awake`
}

export const needKey = (id: string, n: Need): string => `${id} ${n.kind} ${n.text}`
export type Waiting = { id: string; name: string; text: string; key: string; canPutAway: boolean }
const askKey = (a: Asked) => `ask ${a.id}`
/** What waits for the person. Something put away stays away until its words change; a security alert can't be put away. */
export const signKey = (id: string) => `sign ${id}`
export function waiting(cs: Creature[], away: string[], asks: Asked[] = [], signedOut: SignedOut[] = []): Waiting[] {
  // a question is over when it is answered, not when it was looked at
  const asked = asks.map((a) => ({ id: a.creature ?? '', name: a.name ?? 'Somebody', text: a.text, key: askKey(a), canPutAway: false }))
  return cs.flatMap((c) => c.needs.map((n) => ({ id: c.id, name: c.name, text: n.text, key: needKey(c.id, n), canPutAway: !n.security })))
    .filter((w) => !w.canPutAway || !away.includes(w.key)).concat(asked)
    // a sign-in that ended stays until somebody signs in again: it can't be put away
    .concat(signedOut.map((s) => ({ id: '', name: s.name, text: 'Its sign-in has ended. Sign in again, so agents can use it.', key: signKey(s.id), canPutAway: false })))
}

export type Notice = { kind: 'wrote' | 'needs' | 'asks' | 'done' | 'drew'; /** whose; '' of nobody */ id: string; job?: number; /** the page it opens, where it is no agent's */ to?: string; title: string; body: string }
/** A notice shows plain letters, so the marks of formatted words go. */
export const plain = (text: string): string => text.replace(/^\s*```.*$\n?/gm, '').replace(/\*\*|`/g, '').replace(/^\s*(?:#{1,6}|>)\s+/gm, '').replace(/\[([^\]\n]+)\]\(https?:[^)\s]+\)/g, '$1').replace(/\n{2,}/g, '\n')
/** What is new since the last look. The first look tells nothing: what was there before the app is not news. */
export function news(before: Look, after: Look): Notice[] {
  if (before.status !== 'ok' || after.status !== 'ok') return []
  const was = new Map(before.creatures.map((c) => [c.id, c]))
  const askedBefore = new Set(before.asks?.map((a) => a.id)), doneBefore = new Set(before.done?.map((d) => d.run))
  return [...after.creatures.flatMap((c): Notice[] => {
    const old = was.get(c.id)
    // one that could not be read last time has no "before" to compare with
    if (!old?.reachable) return []
    const known = new Set(old.needs.map((n) => needKey(c.id, n)))
    return [
      ...(c.wrote && c.wrote.at > (old.wrote?.at ?? 0) ? [{ kind: 'wrote' as const, id: c.id, title: `${c.name} wrote to you`, body: plain(c.wrote.text) }] : []),
      ...c.needs.filter((n) => !known.has(needKey(c.id, n))).map((n) => ({ kind: 'needs' as const, id: c.id, title: `${c.name} needs you`, body: n.text })),
      ...(c.drew !== null && c.drew !== old.drew ? [{ kind: 'drew' as const, id: c.id, title: `${c.name} drew something new`, body: 'It is on its canvas.' }] : []),
    ]
  }),
  // a list that could not be read before has nothing to compare with
  ...(before.asks ? after.asks ?? [] : []).filter((a) => !askedBefore.has(a.id)).map((a): Notice => ({ kind: 'asks', id: a.creature ?? '', title: `${a.name ?? 'Somebody'} asks you`, body: plain(a.text) })),
  ...(before.done ? after.done ?? [] : []).filter((d) => !doneBefore.has(d.run)).map((d): Notice => ({ kind: 'done', id: d.creature, job: d.job, title: `${d.name} is done`, body: plain(d.text) })),
  ...signedOutNews(before.signedOut, after.signedOut)]
}
const listed = (names: string[]) => (names.length > 3 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? '')
/** Sign-ins that ended since the last look: told once, and as one notice when several ended together. A list that could
 *  not be read before has nothing to compare with. */
function signedOutNews(before: SignedOut[] | null | undefined, after: SignedOut[] | null | undefined): Notice[] {
  if (!before || !after) return []
  const known = new Set(before.map((s) => s.id)), fresh = after.filter((s) => !known.has(s.id))
  if (!fresh.length) return []
  return [fresh.length === 1
    ? { kind: 'needs', id: '', to: `#/connections/${fresh[0]!.id}`, title: `${fresh[0]!.name} needs you`, body: 'Its sign-in has ended. Sign in again, so agents can use it.' }
    : { kind: 'needs', id: '', to: '#/connections', title: `${fresh.length} extensions need you`, body: `The sign-ins of ${listed(fresh.map((s) => s.name))} have ended. Sign in again, so agents can use them.` }]
}

/** The heads on the edge of the screen: those that wrote first, then the awake ones. At most five, six when that is everybody. */
export function heads(cs: Creature[], open: string | null): { shown: Creature[]; more: number } {
  const rank = (c: Creature) => (c.id === open ? 0 : c.unread ? 1 : c.awake ? 2 : 3)
  const sorted = [...cs].sort((a, b) => rank(a) - rank(b))
  const shown = sorted.length <= 6 ? sorted : sorted.slice(0, 5)
  // each keeps its place in the row: only who is in it changes
  return { shown: cs.filter((c) => shown.includes(c)), more: cs.length - shown.length }
}
