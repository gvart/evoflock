import type { Access, AccessAsk } from './access.ts'
import type { AskView } from './connection-asks.ts'
import { Refused } from './minds.ts'
import { readDesk } from './models.ts'
import type { Waiting } from './projects.ts'
import { wantsTo } from './permits.ts'
import type { ActView, Roles, Standing } from './roles.ts'

/** What waits for a person's yes, in one list: calls over a connection, which the relay keeps and makes, and what a role
 *  asks for, which the helper does. */
export type Ask = { id: string; creature: number; at: number; state: AskView['state'] | ActView['state']; answeredAt: number | null; say: string | null } & ({ call: AskView } | { act: ActView; /** what a yes can allow from now on */ always?: Standing } | /** something a policy lets it do after a yes; whoever asked tries again */ { grant: AccessAsk } | /** about a project of a team; web-projects.ts has them */ { work: Waiting })
export type AskAnswer = { asks?: Ask[]; /** the relay does not answer: calls may wait that are not in the list */ away?: true; one?: Ask; /** the service asks for one more yes before it does it: the question that waits for that */ next?: string; body?: string; /** a piece of a file of a call; data in base64 */ piece?: { name: string; size: number; data: string }; /** as RoleAnswer has it */ yours?: true }
export type AskCommand = { do: 'ask-list' } | /** closes what needs no answer any more, as the person allowed it in another way; `asks` has them */ { do: 'ask-met' } | { do: 'ask-answer'; id: string; yes: unknown; why?: unknown; /** where the service itself lets the person choose */ choice?: unknown; /** a no to this one question only */ part?: unknown; /** `always`: a yes that holds until it is taken back; else for a day */ for?: unknown; /** with `always`, of one act: for this one, for all, or the everyday help for all */ scope?: unknown; /** of several that were asked for at once: only these */ acts?: unknown } | { do: 'ask-body'; id: string } | /** a piece of a file, from that byte on */ { do: 'ask-file'; id: string; n: number; from: number }

/** Told to whoever asked, once and when it happens: that its question lapsed, and that something is wrong with what went out after a yes. Otherwise it waits for an answer that never comes, or believes that it is out. */
export function tellLate(asks: Ask[], chat: { tellsOnce(id: string): boolean; tellAnswer(creature: number, text: string, wakes: boolean): void }): void {
  for (const a of asks) {
    if (!('call' in a) || !(a.call.lapsed || a.call.trouble) || !chat.tellsOnce(a.id)) continue
    const { call: c } = a, titled = c.shown?.lines.find((l) => /^(title|text|subject)$/i.test(l.name))?.value.split('\n')[0]!.slice(0, 120), what = `${c.shown?.tool ?? `${c.method} ${c.path.slice(0, 200)}`} with ${c.connection.name}${titled ? `, ${JSON.stringify(titled)}` : ''} (${a.id})`
    chat.tellAnswer(a.creature, c.trouble
      ? `Something you sent out after a yes is not as it should be now: ${what}. ${c.trouble[0]!.toUpperCase()}${c.trouble.slice(1)}. Look at it yourself first. If you sent it out for a step of a project, take that step back with project_check, do take_back, and say what is wrong, so that it is made right. Nothing goes out again by itself: what you send anew waits for a new yes.`
      : `Your question was not answered: ${what}. ${c.say![0]!.toUpperCase()}${c.say!.slice(1)}, so it was not done, and it waits no more. If it is still wanted, ask again; for a step of a project that you send out, do that or send it back.`, true)
  }
}

const LIST_MS = 3000, YES_MS = 60_000
const ofCall = (v: AskView): Ask => ({ id: v.id, creature: v.creature, at: v.at, state: v.state, answeredAt: v.answeredAt, say: v.say, call: v })
const ofGrant = (v: AccessAsk): Ask => ({ id: v.id, creature: v.creature, at: v.at, state: v.state, answeredAt: v.answeredAt, say: v.say, grant: v })
const ofAct = (v: ActView): Ask => ({ id: `r${v.id}`, creature: v.by!, at: v.at, state: v.state, answeredAt: v.answeredAt, say: v.say, act: v })

/** `relay`: where it is reached and where the word for it is kept; null where there are no connections. */
export function makeAsks(relay: { port: number; models: string } | null, roles: () => Roles, access?: () => Access) {
  async function ofRelay(path: string, ms: number, body?: unknown): Promise<Record<string, unknown>> {
    if (!relay) throw new Refused(404, 'no such question')
    let r: Response, v: { error?: { message?: unknown } } & Record<string, unknown>
    try {
      r = await fetch(`http://127.0.0.1:${relay.port}/asks${path}`, { method: body === undefined ? 'GET' : 'POST', redirect: 'error', signal: AbortSignal.timeout(ms), headers: { authorization: `Bearer ${readDesk(relay.models).ask}`, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
      v = await r.json() as typeof v
    } catch (err) {
      console.error('the relay did not answer about what waits for a yes:', (err as Error).message)
      throw new Refused(503, body === undefined ? 'what waits cannot be read right now' : 'the relay did not answer; look at the list before you try again')
    }
    if (!r.ok) throw new Refused(r.status === 401 ? 503 : r.status, typeof v.error?.message === 'string' && r.status !== 401 ? v.error.message : 'what waits cannot be read right now')
    return v
  }
  return {
    async handle(c: Record<string, unknown>): Promise<AskAnswer> {
      const id = typeof c.id === 'string' ? c.id : ''
      const act = /^r(\d{1,12})$/.exec(id)?.[1]
      const call = /^c[0-9a-f]{12}$/.test(id)
      switch (c.do) {
        case 'ask-list': {
          const acts = [...roles().asks().map((v): Ask => { const always = access && roles().standing(v); return { ...ofAct(v), ...(always ? { always } : {}) } as Ask }), ...access?.().asks().map(ofGrant) ?? []].sort((a, b) => Number(b.state === 'waiting') - Number(a.state === 'waiting') || b.at - a.at)
          if (!relay) return { asks: acts }
          let calls: Ask[] = [], away = false
          try { calls = ((await ofRelay('', LIST_MS)).asks as AskView[]).map(ofCall) } catch { away = true }
          return { asks: [...acts, ...calls].sort((a, b) => Number(b.state === 'waiting') - Number(a.state === 'waiting') || b.at - a.at), ...(away ? { away: true as const } : {}) }
        }
        case 'ask-met': return { asks: [...roles().met().map(ofAct), ...access?.().met().map(ofGrant) ?? []] }
        case 'ask-answer': {
          if (typeof c.yes !== 'boolean') throw new Refused(400, 'yes must be true or false')
          if (c.why !== undefined && (typeof c.why !== 'string' || c.why.length > 500)) throw new Refused(400, 'why must be up to 500 characters')
          if (c.for !== undefined && c.for !== 'day' && c.for !== 'always') throw new Refused(400, 'for is day or always')
          if (c.acts !== undefined && !(Array.isArray(c.acts) && c.acts.length <= 40 && c.acts.every((x) => typeof x === 'string'))) throw new Refused(400, 'acts must be some of those that were asked for')
          if (c.for === 'always' && act && access) {
            const v = roles().asks().find((x) => x.id === Number(act) && x.state === 'waiting'), s = v && roles().standing(v), scope = c.scope ?? 'one'
            if (!v) throw new Refused(409, 'this was answered already, or waits no more')
            if (!c.yes || !s || (scope !== 'one' && scope !== 'all' && scope !== 'daily') || (scope === 'daily' && s.daily.length < 2)) throw new Refused(400, 'a yes to this holds only once')
            // first, so that the act finds it; what could not be done was not allowed either
            access().allow(`a${id}`, v.by!, scope === 'daily' ? s.daily : [s.tool], scope === 'one' ? [s.one] : s.all)
            try { const a = await roles().answer(v.id, true, c.why); return { one: { ...ofAct(a.act!), always: s } as Ask, ...(a.yours ? { yours: true as const } : {}) } } catch (err) { access().unallow(`a${id}`); throw err }
          }
          if (c.for === 'always' && !id.startsWith('g')) throw new Refused(400, 'a yes to this holds only once')
          if (act) { const a = await roles().answer(Number(act), c.yes, c.why); return { one: ofAct(a.act!), ...(a.yours ? { yours: true as const } : {}) } }
          if (access && /^g[0-9a-f]{12}$/.test(id)) return { one: ofGrant(access().answer(id, c.yes, c.why, c.part === true, c.for === 'always', c.acts as string[] | undefined)) }
          if (c.choice !== undefined && (typeof c.choice !== 'string' || c.choice.length > 200)) throw new Refused(400, 'choice must be one of those that were offered')
          if (call) {
            const v = await ofRelay(`/${id}`, YES_MS, { yes: c.yes, ...(c.why ? { why: c.why } : {}), ...(c.choice === undefined ? {} : { choice: c.choice }) })
            return { one: ofCall(v.ask as AskView), ...(typeof v.next === 'string' ? { next: v.next } : {}) }
          }
          throw new Refused(404, 'no such question')
        }
        case 'ask-body': {
          if (!call) throw new Refused(404, 'no such question')
          return { body: (await ofRelay(`/${id}/body`, LIST_MS)).body as string }
        }
        case 'ask-file': {
          if (!call || !Number.isSafeInteger(c.n) || !Number.isSafeInteger(c.from)) throw new Refused(404, 'no such file')
          return { piece: await ofRelay(`/${id}/file/${c.n as number}?from=${c.from as number}`, LIST_MS * 3) as { name: string; size: number; data: string } }
        }
        default: throw new Refused(400, 'unknown command')
      }
    },
  }
}

const DOES: Record<AskView['does'], string> = { sends: 'send something', pays: 'pay or order something', deletes: 'delete something', changes: 'change something' }
const ACTS: Record<ActView['tool'], (who: string, a: ActView) => string> = {
  own: (_, a) => `think with ${a.named} from its next wake on`, how: (w) => `look after ${w}`, remind: (w) => `remind ${w} of something`, wake: (w) => `wake ${w} now`, pause: (w, a) => (a.off ? `let ${w} go on` : `pause ${w}`),
  rest: (w) => `send ${w} to rest`, energy: (w, a) => `give ${w} ${a.percent}% more energy for today`, restart: (w) => `start ${w} again`, save: (w) => `save a version of ${w}`,
  story: (w) => `read the story and files of ${w} for a day`, thoughts: (w) => `read the thoughts of ${w} for a day`, talks: (w) => `read what you and ${w} said to each other, for a day`, stop: (w) => `stop ${w} at once`,
  limits: (w, a) => `let ${w} use ${Math.abs(a.percent!)}% ${a.percent! > 0 ? 'more' : 'less'} each day, from now on`, room: (w, a) => `give ${w} ${a.percent}% more room for its files`, model: (w, a) => `let ${w} think with ${a.named}`,
  computer: () => 'restart this computer. Everyone is saved first', join: (w, a) => `put ${w} in the room ${a.named}`, board: (_, a) => `close the board ${a.named}`, connection: (w, a) => `give ${w} the connection ${a.named}`,
  back: (w, a) => `take ${w} back to the version ${a.named}`, born: (_, a) => `wake someone new, who lives ${a.days} days${a.named ? ` and thinks with ${a.named}` : ''}. Its first words: “${a.words}”`,
  breed: (w, a) => `make a child of ${w} and ${a.named}, who lives ${a.days} days. Its first words: “${a.words}”`, copy: (w) => `make a copy of ${w}, with its whole mind`, end: (w) => `end the life of ${w}. This cannot be undone`,
}
/** What it asks, in one line. */
const GRANTS: Record<string, (named: string) => string> = { 'board:found': () => 'found a board', 'board:join': () => 'join a board it is not on', 'board:post': (n) => `write on the board ${n}`, 'board:invite': (n) => `invite others to the board ${n}`, 'board:change': (n) => `change what the board ${n} is called or is about`,
  'chat:write': (n) => `write in the room ${n}`, 'chat:files': () => 'send files in Talk',
  'whiteboard:found': (n) => `make a new whiteboard: ${n}`, 'whiteboard:write': (n) => `change the whiteboard ${n}`, 'whiteboard:comment': (n) => `comment on the whiteboard ${n}`, /** it says itself what: bring someone, or what one may do */ 'whiteboard:manage': (n) => n }
export const askText = (a: Ask, nameOf: (id: number) => string | null): string =>
  'work' in a ? a.work.text : 'grant' in a && a.grant.right ? `It wants to ${wantsTo(a.grant, nameOf)}.` : 'grant' in a ? `It wants to ${GRANTS[a.grant.act]?.(a.grant.named || 'it is on') ?? `do ${a.grant.act} with ${a.grant.named || a.grant.thing}`}. A yes holds for a day.` : 'call' in a ? `It wants to ${a.call.shown?.wants ?? `${DOES[a.call.does]} with ${a.call.connection.name}`}.` : `It wants to ${ACTS[a.act.tool](a.act.target === null ? 'nobody' : nameOf(a.act.target) ?? `number ${a.act.target}`, a.act)}.`
