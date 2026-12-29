import type { Chat } from './chat.ts'
import type { AnyCommand } from './helper-client.ts'
import type { Result } from './helper.ts'

/** What stands between the lab, which knows whose work is which, and Talk, where the person chooses. */

export const ANSWERS = ['A is better', 'B is better', 'Both the same', 'Neither is good'] as const
/** Which one an answer means, and the reason that goes along. Words count as well as a press. */
export function readChoice(text: string): { chosen: 'a' | 'b' | 'same' | 'none' | 'words'; why: string } {
  const t = text.trim(), m = /^(?:(?:i (?:like|prefer|choose|take|pick) |the )?(?:film |one |number )?([ab])\b(?!\s+(?:bit|little|lot|few)\b)(?: (?:is|was) (?:much |far |a (?:bit|little|lot) )?better)?|(both(?: (?:are|is))?(?: the)? same|the same|no difference)|(neither|none)(?: (?:is|of them is) good)?)/i.exec(t)
  if (!m) return { chosen: 'words', why: t }
  const why = t.slice(m[0].length).replace(/^[\s,.;:!-]+/, '').replace(/^because\s+/i, '')
  return { chosen: m[1] ? m[1].toLowerCase() as 'a' | 'b' : m[2] ? 'same' : 'none', why }
}
type Ask = (c: AnyCommand) => Promise<Result>
/** Tells the lab what the person chose in Talk since. */
export async function settlePicks(ask: Ask, chat: Pick<Chat, 'whichOf'>, r: Result): Promise<boolean> {
  let any = false
  for (const p of (r.training?.lines ?? []).flatMap((l) => l.versions.flatMap((v) => [...(v.picks ?? []), ...(v.works ?? []).filter((w) => w.state === 'asks')]))) if (!p.chosen) {
    const said = chat.whichOf(p.id)
    if (said === null) continue
    const { chosen, why } = readChoice(said), done = await ask({ do: 'training-picked', id: p.id, chosen, ...(why ? { why: why.slice(0, 1000) } : {}) })
    if (done.ok) any = true
  }
  return any
}
const EXT = { film: 'mp4', picture: 'png', sound: 'mp3' }
/** Shows the person what the lab made: as A and B, in the room with whoever trains the draft. Nothing here knows whose is whose. */
export async function askPairs(ask: Ask, chat: Pick<Chat, 'askPair' | 'asksPair'>, r: Result): Promise<void> {
  for (const l of r.training?.lines ?? []) if (l.work) for (const v of l.versions) for (const [i, w] of (v.works ?? []).entries()) if (w.state === 'ready') {
    // it was asked, and this program stopped before the lab knew
    if (!chat.asksPair(w.id)) {
      const files: Result[] = []
      for (const side of ['a', 'b'] as const) files.push(await ask({ do: 'training-file', id: w.id, side }))
      const no = files.find((f) => !f.ok)
      if (no) { console.error('training: two works could not be shown:', no.error); continue }
      const s = l.work, ext = EXT[s.kind]
      chat.askPair(l.by, { text: `Which is better? “${w.brief}”`, answers: [...ANSWERS], files: files.map((f, k) => ({ name: `${'AB'[k]}.${ext}`, data: Buffer.from(f.training!.file!.data, 'base64') })), brief: { about: `Training ${l.name}`.slice(0, 60), which: w.id, pair: { n: i + 1, of: v.want ?? s.pairs, minutes: s.minutes, programs: ['ffmpeg', ...s.programs.map((p) => p.split('/').at(-1)!)], ...(w.off ? { off: w.off } : {}) } } })
    }
    await ask({ do: 'training-asked', id: w.id })
  }
}
/** Every few seconds, on the side that keeps the conversations: what was chosen goes to the lab, and what the lab found goes to whoever trains. */
export async function trainingNews(ask: Ask, chat: Pick<Chat, 'whichOf' | 'tellAnswer' | 'askPair' | 'asksPair'>): Promise<void> {
  const r = await ask({ do: 'training-list' })
  if (!r.ok || !r.training?.lines?.length) return
  await settlePicks(ask, chat, r)
  await askPairs(ask, chat, r)
  for (const n of (await ask({ do: 'training-news' })).training?.news ?? []) try { chat.tellAnswer(n.creature, n.text, true) } catch (err) { console.error('training: telling its trainer', (err as Error).message) }
}
