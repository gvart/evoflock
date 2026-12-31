// How the last nights of the nightly backup went, counted from the copies that are there.
import { DAY, HOUR, midnight } from '../lib/time.js'

/** The last seven nights, the oldest first: 'ok' (a copy is there), 'no' (none), 'go' (it is being saved). Older copies are thinned
 *  out to one a week, so nothing is said of the nights before. A night lasts from its hour to the same hour of the next day. */
export function nights(n, now = Date.now()) {
  if (!n.copies.length) return n.running ? ['go'] : []
  const tonight = midnight(now) + n.hour * HOUR, last = tonight > now ? tonight - DAY : tonight, first = Math.min(...n.copies.map((c) => c.at))
  return Array.from({ length: 7 }, (_, i) => last - (6 - i) * DAY).filter((t) => t + DAY > first).map((t) => {
    if (n.copies.some((c) => c.at >= t && c.at < t + DAY)) return 'ok'
    // the last one may still be on its way
    return t === last && n.running ? 'go' : t === last && !n.failed ? '' : 'no'
  })
}
/** The same in words: "7 nights in a row", "5 of the last 7 nights". */
export function nightWords(l) {
  const seen = l.filter((s) => s === 'ok' || s === 'no'), ok = seen.filter((s) => s === 'ok').length
  return !seen.length ? 'Not saved yet' : ok === seen.length ? (ok === 1 ? 'The first copy is there' : `${ok} nights in a row`) : `${ok} of the last ${seen.length} nights`
}
