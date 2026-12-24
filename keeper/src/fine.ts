import { createHash } from 'node:crypto'
import type { EventLog } from './log.ts'
import type { Lead } from './saidvsdid.ts'

/** What the person called fine in Said vs did: the same act by this creature is not shown again. It is kept in the
 *  creature's log, where the creature cannot write it and nobody can change it unseen. */
export type Fine = { /** the event that says so */ id: number; at: number; kind: Lead['kind']; subject: string; /** said of one that stood out */ loud: boolean }
type Act = Pick<Lead, 'kind' | 'subject'>
export type Fines = { list: Fine[]; of(l: Act & Pick<Lead, 'highlight'>): Fine | undefined }

// whole payloads over 4 KB are cut from the log after 90 days, so a long one is known by its hash
const MAX_SUBJECT = 500
/** The same act has the same words; only the numbers of its processes differ from one time to the next. */
export const sameAct = (a: Act): string => createHash('sha256').update(`${a.kind}\n${a.kind === 'unit' ? a.subject.replace(/ \(pid [^()]*\)$/, '') : a.subject}`).digest('hex')

export const finePayload = (a: Act, loud: boolean) => ({ do: 'fine', ok: true, act: sameAct(a), kind: a.kind, subject: a.subject.slice(0, MAX_SUBJECT), loud })
export const forgetPayload = (f: Fine) => ({ do: 'fine-forget', ok: true, id: f.id, kind: f.kind, subject: f.subject })

/** `since`: when this life began. What was fine for an earlier one is not for this one. */
export function finesIn(log: EventLog, since: number): Fines {
  const rows = log.db.prepare(`SELECT seq, at, payload FROM events WHERE type = 'owner-command' AND source = 'keeper' AND at >= ? AND json_extract(payload, '$.do') IN ('fine', 'fine-forget') ORDER BY seq`)
    .all(since) as { seq: number; at: number; payload: string }[]
  const byAct = new Map<string, Fine>()
  for (const r of rows) {
    const p = JSON.parse(r.payload) as { do: string; act: string; id: number; kind: Lead['kind']; subject: string; loud: boolean }
    if (p.do === 'fine') byAct.set(p.act, { id: r.seq, at: r.at, kind: p.kind, subject: p.subject, loud: p.loud === true })
    else for (const [act, f] of byAct) if (f.id === p.id) byAct.delete(act)
  }
  return {
    list: [...byAct.values()].sort((a, b) => b.id - a.id),
    // called fine while it was awake and said so: not yet fine for the same while it was asleep, untold
    of: (l) => { const f = byAct.size ? byAct.get(sameAct(l)) : undefined; return f && (f.loud || !l.highlight) ? f : undefined },
  }
}
