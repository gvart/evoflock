import type { IncomingMessage, ServerResponse } from 'node:http'
import { CLAUDE } from './models.ts'
import { FAMILIES } from './roles.ts'
import { ACTIONS, decide, type Decision, type Service } from './access-rules.ts'
import type { AccessCommand } from './access.ts'
import type { ConnectionCommand } from './connections.ts'
import type { ModelCommand, Result } from './helper.ts'
import { grantText } from './permits.ts'
import type { House } from './web-roles.ts'

/** The addresses of the Access page: who may reach what. The helper keeps the policies and decides; here the boards, rooms,
 *  connections and agents get their names, and what the rules come to for one agent is laid out. */
type Needs = {
  ask(c: AccessCommand | ConnectionCommand | ModelCommand): Promise<Result>
  json(res: ServerResponse, status: number, v: unknown): void
  readBody(req: IncomingMessage): Promise<unknown>
  log(payload: Record<string, unknown>): void
  /** closes the questions that need no answer any more */ settle(): Promise<void>
  house: Pick<House, 'people' | 'chat' | 'boards' | 'whiteboards'>
}
type Thing = { thing: string; name: string }
/** One thing and what may be done with it. */
type Row = Thing & { acts: ({ act: string } & Decision & { yes?: true })[] }
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

export function accessPages({ ask, json, readBody, log, house, settle }: Needs) {
  const named = (id: number) => ({ id, name: house.people.name(id) })
  const failed = (res: ServerResponse, r: Result) => json(res, r.status ?? 502, { ok: false, error: r.error ?? 'the helper failed' })
  const boards = (): { id: number; name: string; on: number[] }[] => house.boards((b) => b.boards().map((x) => ({ id: x.id, name: x.name, on: b.membersOf(x.id) }))) ?? []
  const rooms = () => (house.chat()?.rooms() ?? []).filter((r) => r.kind === 'room' && !r.closed).map((r) => ({ id: r.id, name: r.name ?? '', in: r.members.map((m) => m.creature) }))
  async function connections(): Promise<{ id: string; name: string; who: number[] }[]> {
    const r = await ask({ do: 'connection-list' })
    return (r.connect?.connections ?? []).map((c) => ({ id: c.id, name: c.name, who: c.who }))
  }

  /** The models an agent can choose among, with Claude's own ones one by one. */
  async function models(): Promise<{ id: string; name: string }[]> {
    const r = await ask({ do: 'model-list' })
    return (r.models ?? []).filter((m) => !m.broken).flatMap((m) => (m.id === CLAUDE ? FAMILIES : [{ id: m.id, name: m.name }]))
  }

  const withText = <G extends { creature: number; act: string; on: string[]; times: number | null; named: string }>(g: G) => ({ ...g, creature: named(g.creature), text: grantText(g, house.people.name) })
  /** Those whom a square about other agents is for hear of the change at once, also in the middle of a wake; it wakes nobody. */
  async function tellChange(to: unknown): Promise<void> {
    const t = obj(to), chat = house.chat()
    if (!chat) return
    const who = typeof t.creature === 'number' ? [t.creature] : (await ask({ do: 'access-grid' })).access?.grid?.groups.find((g) => g.id === t.group)?.members ?? []
    for (const id of who) try { chat.tellAnswer(id, 'Your person changed what you may do for other agents. It holds from now on; my_permissions shows it.', false) } catch (err) { console.error('web: telling a change', err) }
  }

  /** What the rules come to for one agent, with every thing it is on, in or was given. */
  async function one(res: ServerResponse, id: number): Promise<void> {
    const r = await ask({ do: 'access-rules', creature: id })
    if (!r.ok || !r.access?.all) return failed(res, r)
    const { rules, yes, names } = r.access.all
    const row = (service: Service, t: Thing, acts: readonly string[], called: string[] = [t.thing]): Row => ({ ...t, acts: acts.map((a) => {
      const act = `${service}:${a}`, d = decide(rules, act, called)
      return { act, ...d, ...(d.effect === 'ask' && yes.some((y) => y.act === act && called.includes(y.thing)) ? { yes: true as const } : {}) }
    }) })
    const others = Object.keys(names).map(Number).filter((x) => x !== id)
    json(res, 200, {
      creature: named(id), policies: [...new Map(rules.map((x) => [`${x.policy} ${x.group ?? ''}`, { id: x.policy, name: x.name, ...(x.group === undefined ? {} : { group: x.group }) }])).values()],
      parts: [
        { kind: 'board', rows: [...boards().filter((b) => b.on.includes(id)).map((b) => row('board', { thing: `board:${b.id}`, name: b.name }, ['read', 'post', 'invite', 'change'])), row('board', { thing: 'board:new', name: '' }, ['found', 'join'])] },
        { kind: 'room', rows: rooms().filter((x) => x.in.includes(id)).map((x) => row('chat', { thing: `room:${x.id}`, name: x.name }, ['write'])).concat(row('chat', { thing: 'room:any', name: '' }, ['read', 'files'])) },
        { kind: 'connection', rows: (await connections()).filter((c) => c.who.includes(id)).map((c) => row('connection', { thing: `connection:${c.id}`, name: c.name }, ACTIONS.connection)) },
        { kind: 'model', rows: (await models()).map((m) => row('self', { thing: `model:${m.id}`, name: m.name }, ACTIONS.self)) },
        { kind: 'agent', rows: [...others.map((x) => row('agent', { thing: `agent:${x}`, name: house.people.name(x) ?? '' }, ACTIONS.agent.filter((t) => !['computer', 'board', 'born'].includes(t)), names[x])), row('agent', { thing: 'agent:*', name: '' }, ['computer', 'board', 'born'], ['agent:*'])] },
      ],
    })
  }

  async function route(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
    if (path !== '/api/access' && !path.startsWith('/api/access/')) return false
    const method = req.method ?? 'GET'
    if (method === 'GET' && path === '/api/access') {
      const r = await ask({ do: 'access-list' })
      if (!r.ok || !r.access?.view) { failed(res, r); return true }
      const v = r.access.view
      json(res, 200, {
        policies: v.policies.map((p) => ({ ...p, given: { creatures: p.given.creatures.map(named), groups: p.given.groups } })), groups: v.groups.map((g) => ({ ...g, members: g.members.map(named) })),
        agents: v.agents.map((a) => ({ creature: named(a.creature), policies: a.policies })), actions: v.actions,
        things: { boards: boards().map(({ id, name }) => ({ thing: `board:${id}`, name })), rooms: rooms().map(({ id, name }) => ({ thing: `room:${id}`, name })), connections: (await connections()).map(({ id, name }) => ({ thing: `connection:${id}`, name })) },
      })
      return true
    }
    if (method === 'GET' && path === '/api/access/grid') {
      const r = await ask({ do: 'access-grid' })
      if (!r.ok || !r.access?.grid) { failed(res, r); return true }
      const g = r.access.grid
      json(res, 200, {
        rows: g.rows.map((x) => ('creature' in x.to ? { ...x, creature: named(x.to.creature) } : x)), groups: g.groups.map((x) => ({ id: x.id, name: x.name, members: x.members.map(named) })), policies: g.policies, levels: g.levels, wb: g.wb, grants: g.grants.map(withText),
        things: { boards: boards().map(({ id, name }) => ({ id: String(id), name })), talk: rooms().map(({ id, name }) => ({ id: String(id), name })), whiteboards: (house.whiteboards?.() ?? []).map(({ id, name, on, maker, own }) => ({ id: String(id), name, on, maker: maker ?? null, own: own === true })), connections: (await connections()).map(({ id, name }) => ({ id, name })), model: await models() },
      })
      return true
    }
    const agent = /^\/api\/access\/agents\/(\d{1,9})$/.exec(path)?.[1]
    if (method === 'GET' && agent) { await one(res, Number(agent)); return true }
    const id = /^\/api\/access\/policies\/(p[0-9a-f]{8})$/.exec(path)?.[1]
    const grant = /^\/api\/access\/grants\/(ag[0-9a-f]{12}|ar\d{1,12})$/.exec(path)?.[1]
    const level = /^\/api\/access\/levels\/(l[0-9a-f]{8})$/.exec(path)?.[1]
    const commandOf = (b: Record<string, unknown>): AccessCommand | null =>
      path === '/api/access/levels' ? (method === 'POST' ? { do: 'access-level-set', set: b } : null)
        : level ? (method === 'PATCH' ? { do: 'access-level-set', id: level, set: b } : method === 'DELETE' ? { do: 'access-level-remove', id: level } : null)
        : grant ? (method === 'DELETE' ? { do: 'access-right-drop', id: grant } : null)
        : path === '/api/access/policies' ? (method === 'POST' ? { do: 'access-policy-add', set: b } : null)
        : id ? (method === 'PATCH' ? { do: 'access-policy-change', id, set: b } : method === 'DELETE' ? { do: 'access-policy-remove', id } : null)
          : path === '/api/access/grid' && method === 'PUT' ? { do: 'access-grid-set', to: b.to, col: b.col, set: b.set === undefined ? null : b.set }
          : path === '/api/access/give' && method === 'POST' ? { do: 'access-give', policy: String(b.policy), to: b.to, give: b.give }
            : path === '/api/access/check' && method === 'POST' ? { do: 'access-check', creature: b.creature as number, act: b.act, thing: b.thing } : null
    if (!commandOf({})) return false
    if (req.headers.origin === undefined) { json(res, 403, { ok: false, error: 'cross-origin request refused' }); return true }
    let b: Record<string, unknown> = {}
    if (method !== 'DELETE') try { b = obj(await readBody(req)) } catch (err) { json(res, 400, { ok: false, error: (err as Error).message }); return true }
    const c = commandOf(b)!, r = await ask(c)
    if (c.do !== 'access-check') log({ do: c.do, ok: r.ok, ...('id' in c ? { id: c.id } : r.access?.id ? { id: r.access.id } : {}), ...(c.do === 'access-give' ? { give: c.give === true, to: c.to } : {}), ...(c.do === 'access-grid-set' ? { to: c.to, col: c.col } : {}), ...(r.error ? { error: r.error } : {}) })
    if (r.ok && c.do === 'access-grid-set' && c.col === 'agents') await tellChange(c.to)
    if (r.ok && c.do !== 'access-check' && c.do !== 'access-right-drop') await settle()
    const gone = r.access?.grant
    // also one that was gone already: the line about it in the conversation still had its button
    if (grant && (r.ok || r.status === 404)) try { house.chat()?.grantGone(grant) } catch (err) { console.error('web: a permission that was taken back', err) }
    if (r.ok && gone) try { house.chat()?.tellAnswer(gone.creature, `Your person took back that you may ${grantText(gone, house.people.name)}. Stop doing it.`, false) } catch (err) { console.error('web: telling what was taken back', err) }
    if (!r.ok) failed(res, r)
    else json(res, 200, { ok: true, ...(r.access?.id ? { id: r.access.id } : {}), ...(r.access?.decision ? { decision: r.access.decision } : {}) })
    return true
  }
  return { route }
}
