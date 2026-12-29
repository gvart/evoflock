import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Chat } from './chat.ts'
import type { Result } from './helper.ts'
import type { AnyCommand } from './helper-client.ts'
import type { Purposes } from './purposes.ts'
import { settlePicks } from './training-news.ts'
import type { LineView } from './trainings.ts'

/** The drafts that agents train, for the person's pages: /api/training. The helper does and decides all of it (trainings.ts). */
export function trainingRoutes(c: { ask(cmd: AnyCommand): Promise<Result>; chat(): Chat | null; name(creature: number): string | null; purposes: Purposes
  readBody(req: IncomingMessage): Promise<unknown>; json(res: ServerResponse, status: number, v: unknown): void; log(payload: Record<string, unknown>): void }) {
  async function list(): Promise<Result> {
    const r = await c.ask({ do: 'training-list' }), chat = c.chat()
    // whoever has just chosen learns at once whose it was
    return r.ok && chat && await settlePicks(c.ask, chat, r) ? c.ask({ do: 'training-list' }) : r
  }
  // both works lie in Talk; they are shown on the page of the draft once one is chosen
  const withFiles = (l: LineView): LineView => (l.work ? { ...l, versions: l.versions.map((v) => (v.works ? { ...v, works: v.works.map((w) => { const files = w.chosen ? c.chat()?.pairOf(w.id) : null; return files ? { ...w, files } : w }) } : v)) } : l)
  return async (req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> => {
    const [, id, act] = /^\/api\/training(?:\/([0-9a-f]{12})\/(stop|go|again))?$/.exec(path) ?? [], method = req.method ?? 'GET'
    if (!/^\/api\/training(\/|$)/.test(path) || !(id ? method === 'POST' : path === '/api/training' && (method === 'GET' || method === 'PUT'))) return false
    if (method !== 'GET' && req.headers.origin === undefined) { c.json(res, 403, { ok: false, error: 'cross-origin request refused' }); return true }
    let r: Result
    if (id) r = await c.ask({ do: act === 'go' ? 'training-go' : act === 'again' ? 'training-again' : 'training-stop', id })
    else if (method === 'PUT') {
      let b: { limits?: unknown; paused?: unknown }
      try { b = (await c.readBody(req) ?? {}) as typeof b } catch (err) { c.json(res, 400, { ok: false, error: (err as Error).message }); return true }
      r = await c.ask({ do: 'training-set', ...(b.limits === undefined ? {} : { limits: b.limits }), ...(b.paused === undefined ? {} : { paused: b.paused }) })
    } else r = await list()
    if (method !== 'GET') c.log({ do: id ? `training-${act}` : 'training-set', ok: r.ok, ...(id ? { id } : {}), ...(r.error ? { error: r.error } : {}) })
    if (!r.ok || !r.training) { c.json(res, r.status ?? 502, { ok: false, error: r.error ?? 'the helper failed' }); return true }
    const { lines, news: _, ...rest } = r.training
    c.json(res, 200, { ok: true, ...rest, ...(lines ? { lines: lines.map((l) => ({ ...withFiles(l), trainer: c.name(l.by), category: c.purposes.ofDraft(l.name, null) })) } : {}) })
    return true
  }
}
