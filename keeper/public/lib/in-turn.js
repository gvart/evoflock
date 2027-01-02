// Saving a part of something that is only kept whole: a day, the members of a group, the parts of a level. What the page shows may
// be a minute old, and another window may have changed it since. So it is read again first, and only what was changed here is put on it.
let last = Promise.resolve()
/** One after the other: a quick second press begins with what the first one left. Gives what `run` gives, or throws what it throws. */
export const inTurn = (run) => { const p = last.then(run); last = p.catch(() => {}); return p }
/** The list as it is `now`, with what was added and taken away between `seen` and `to`. */
export const onto = (now, seen, to) => [...now.filter((x) => to.includes(x) || !seen.includes(x)), ...to.filter((x) => !seen.includes(x) && !now.includes(x))]
