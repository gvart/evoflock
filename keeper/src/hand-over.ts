import type { IncomingMessage, ServerResponse } from 'node:http'
import { type Chat, type Life, type People } from './chat.ts'
import type { AnyCommand } from './helper-client.ts'
import type { Result } from './helper.ts'
import { HANDED } from './lifecycle.ts'
import { CLAUDE } from './models.ts'
import type { Projects, ProjectView } from './projects.ts'
import type { Whiteboards } from './whiteboards.ts'

/** One agent hands over to a new one: that is born with a clean mind, a note of what it has to know and, if its person wants
 *  that, the files. Once it lives the other one is paused, and its projects and whiteboards are the new one's. */

type Ask = (c: AnyCommand, creature?: number) => Promise<Result>
export type Goal = { text: string; steps: string[] }
const DAY = 86_400_000
/** Of the conversation: how much of it, and of one message. */
const TALK = 60_000, ONE = 4000

const short = (s: string, most: number) => (s.length > most ? `${s.slice(0, most)} …` : s)

/** What it has to know, for a file in its home. */
export function noteFor(d: { name: string; goals: Goal[]; projects: ProjectView[]; boards: string[]; talk: { mine: boolean; text: string; at: number }[]; files: boolean }): string {
  const said: string[] = []
  let left = TALK
  for (const w of [...d.talk].reverse()) {
    const row = `**${w.mine ? 'Your person' : d.name}, ${new Date(w.at).toISOString().slice(0, 16).replace('T', ' ')} UTC**\n\n${short(w.text, ONE)}\n`
    if ((left -= row.length) < 0) break
    said.unshift(row)
  }
  const list = (title: string, rows: string[]) => (rows.length ? [`## ${title}`, '', ...rows, ''] : [])
  return [`# What ${d.name} hands over to you`, '',
    d.files ? `The files of ${d.name} are in this folder. Whatever looked like a password, a key or a sign-in stayed behind, and so did installed packages: ask your person for a sign-in, and install packages again.` : `Its files were not handed over.`, '',
    ...list('Goals it had not reached', d.goals.flatMap((g) => [`- ${g.text}`, ...g.steps.map((s) => `  - still to do: ${s}`)])),
    ...list('Projects that are yours now', d.projects.map((p) => `- ${p.name}: ${p.steps.filter((s) => s.state === 'done').length} of ${p.steps.filter((s) => s.state !== 'dropped').length} steps are done. You hear of the open ones as they come up; don’t start the project again.`)),
    ...list('Whiteboards you are on now', d.boards.map((b) => `- ${b}`)),
    ...list('What was said between your person and it, the newest last', said)].join('\n')
}

export type HandOverContext = {
  send: Ask; people: People; chat: () => Chat; projects: () => Projects; whiteboards: () => Whiteboards
  /** its goals that are not reached; null when its brain can't be read */ goals: (id: number) => Goal[] | null
  json: (res: ServerResponse, status: number, body: unknown) => void; readBody: (req: IncomingMessage) => Promise<unknown>; log: (payload: Record<string, unknown>) => void
}
/** POST /api/hand-over {creature, name?, files}: gives the number of the new one, which is being born. */
export function handOverRoute(c: HandOverContext) {
  return async (req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> => {
    if (path !== '/api/hand-over' || req.method !== 'POST') return false
    if (req.headers.origin === undefined) { c.json(res, 403, { ok: false, error: 'cross-origin request refused' }); return true }
    const no = (status: number, error: string) => { c.json(res, status, { ok: false, error }); return true }
    let b: Record<string, unknown>
    try { b = (await c.readBody(req) ?? {}) as Record<string, unknown> } catch (err) { return no(400, (err as Error).message) }
    const id = b.creature
    if (typeof id !== 'number' || typeof b.files !== 'boolean' || (b.name !== undefined && typeof b.name !== 'string')) return no(400, 'say who hands over, and whether the files go along')
    const life = c.people.ids().includes(id) ? c.people.life(id) : null
    if (!life) return no(404, 'nobody lives there')
    if (life.alone || life.copy) return no(409, life.copy ? 'a copy hands nothing over' : 'it lives on its own: nothing was said between you that could be handed over')
    const me: Life = { creature: id, life: life.id }, all = c.projects()
    if (all.handOvers().some((h) => h.doneAt === null && h.of.creature === id && h.of.life === life.id)) return no(409, 'it is handing over already')
    const goals = c.goals(id)
    if (!goals) return no(409, 'its mind can’t be read now; try again in a moment')
    const mind = await c.send({ do: 'creature-model-get' }, id)
    if (!mind.ok || !mind.mind) return no(409, mind.error ?? 'what it thinks with is not known now')
    const name = c.people.name(id) ?? 'the one before you', { model, limit } = mind.mind
    const mine = all.list().filter((p) => p.team.some((w) => w.id === id) && !['done', 'ended'].includes(p.state))
    const boards = c.whiteboards().list(null).filter((x) => x.members.some((m) => m.creature === id)).map((x) => x.title)
    const talk = c.chat().words(c.chat().roomWith(id), { limit: 200 }).filter((w) => w.kind === 'said' && !w.gone && w.text).map((w) => ({ mine: w.creature === 0, text: w.text, at: w.at }))
    const r = await c.send({
      // first: the helper takes a long one only of what it knows by its first words
      do: 'creature-new', heir: { of: id, files: b.files, note: noteFor({ name, goals, projects: mine, boards, talk, files: b.files }) },
      runtime: 'container', mode: 'with', lifespanDays: null, ...(b.name?.trim() ? { name: b.name.trim() } : {}),
      ...(model && model.id !== CLAUDE ? { model: model.id, limit } : {}),
      firstMessage: `You take over from ${name}, who is on pause from now on. Read ${HANDED} in your home folder first: it says what ${name} was doing, what is still open and what the two of us said. Then tell me in a few sentences what you will go on with, and go on.`,
    } as AnyCommand)
    c.log({ do: 'hand-over', creature: id, ok: r.ok, ...(r.error ? { error: r.error } : {}) })
    if (!r.ok || !r.creatureId || !r.lifeId) return no(r.status ?? 409, r.error ?? 'a new one could not be woken')
    all.handOverLater(me, { creature: r.creatureId, life: r.lifeId })
    c.json(res, 200, { ok: true, creatureId: r.creatureId })
    return true
  }
}

/** Looked at every few seconds: whoever is born by now gets what it was to take over. */
export async function finishHandOvers(o: { projects: Projects; whiteboards: Whiteboards; people: People; ask: Ask; now: () => number; /** what one may do has changed */ forget?: (creature: number) => void }): Promise<void> {
  for (const h of o.projects.handOvers()) if (h.doneAt === null) {
    const lives = (l: Life) => o.people.life(l.creature)?.id === l.life
    // it was never born, or is not here any more
    if (!lives(h.heir)) { if (o.now() - h.at > DAY) o.projects.dropHandOver(h.id); continue }
    const trouble: string[] = []
    const part = async (what: string, fn: () => unknown) => { try { await fn() } catch (err) { console.error(`handing over, ${what}:`, (err as Error).message); trouble.push(what) } }
    if (lives(h.of)) await part('the pause', () => must(o.ask({ do: 'pause' }, h.of.creature)))
    await part('its projects', () => o.projects.handOver(h.of, h.heir))
    await part('its whiteboards', async () => {
      const set = async (creature: number, board: number, level: number) => { await must(o.ask({ do: 'access-wb-set', creature, board, level } as AnyCommand)); o.forget?.(creature) }
      for (const { id: board, own } of o.whiteboards.handOver(h.of, h.heir)) {
        // on its own one it could do everything, and nothing was kept of that
        if (own) { if (lives(h.of)) await set(h.of.creature, board, 3); await set(h.heir.creature, board, 3); continue }
        const level = (await must(o.ask({ do: 'access-wb-on', board, creatures: [h.of.creature] } as AnyCommand))).access?.on?.[0]?.level
        if (typeof level === 'number') await set(h.heir.creature, board, level)
      }
    })
    o.projects.handedOver(h.id, trouble.length ? trouble.join(', ') : null)
  }
}
async function must(r: Promise<Result>): Promise<Result> { const x = await r; if (!x.ok) throw new Error(x.error ?? 'the helper failed'); return x }
