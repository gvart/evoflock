// What happened in a project since its person last looked, in one short line: for Work's cards and Home's tile.
import { when } from './time.js'

const OVER = ['done', 'ended']
/** What happened in a project since its person last looked, as one short line; '' when there is nothing to tell. */
export function sinceSays(p) {
  const v = p.since, l = p.lost
  if (!v || OVER.includes(p.state)) return ''
  const gone = l ? [l.lead, l.checker].filter((x, i, a) => x && a.indexOf(x) === i) : []
  const parts = [v.done.length ? `${v.done.length} done` : '', v.unchecked.length ? `${v.unchecked.length} not checked by anyone else` : '', v.stuck.length ? `${v.stuck.length} stuck` : '', v.sentBack.length ? `${v.sentBack.length} sent back` : '', gone.length ? `${gone.join(' and ')} ${gone.length > 1 ? 'are' : 'is'} gone` : ''].filter(Boolean)
  return parts.length ? `Since ${when(v.from)}: ${parts.join(', ')}` : ''
}
