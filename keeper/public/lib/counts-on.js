// What would stop if an agent were gone, in a sentence for the question before that.

const OVER = ['done', 'ended']
/** What it is at and what counts on it, before its life ends: that waits for somebody else then. Empty when there is nothing. */
export function countsOnIt(c, name, { jobs = [], projects = [], starts = [] } = {}) {
  const same = (x) => String(x) === String(c.id), its = jobs.filter((j) => same((j.run?.who ?? j.who)?.id)), many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`
  const open = its.filter((j) => !j.repeat && ['later', 'given', 'working', 'asks', 'cannot'].includes(j.state)).length, again = its.filter((j) => j.repeat && j.series === 'on').length
  const on = projects.filter((p) => !OVER.includes(p.state)), led = on.filter((p) => same(p.lead?.id)), team = on.filter((p) => !led.includes(p) && p.team?.some((t) => same(t.id)))
  const named = (l) => (l.length > 2 ? many(l.length, 'project') : l.map((p) => `“${p.name}”`).join(' and '))
  const has = [open ? many(open, 'open job') : '', again ? many(again, 'job') + (again === 1 ? ' that repeats' : ' that repeat') : '', starts.some((s) => same(s.who) && s.on && !s.gone) ? many(starts.filter((s) => same(s.who) && s.on && !s.gone).length, 'automatic job') : ''].filter(Boolean)
  const list = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`)
  const says = [c.awake ? 'is at work right now' : '', has.length ? `has ${list(has)}` : '', led.length ? `is in charge of ${named(led)}` : '', team.length ? `works on ${named(team)}` : ''].filter(Boolean)
  return says.length ? `${name} ${list(says)}. ${has.length || led.length || team.length ? 'That waits for somebody else then. ' : ''}` : ''
}
