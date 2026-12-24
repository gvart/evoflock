import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ExperimentCommand } from './experiments.ts'
import type { Result } from './helper.ts'

/** The addresses for experiments. The helper keeps the record and makes the story from it; here it is only passed on. */
type Needs = {
  ask(c: ExperimentCommand): Promise<Result>
  json(res: ServerResponse, status: number, v: unknown): void
  readBody(req: IncomingMessage): Promise<unknown>
  log(payload: Record<string, unknown>): void
}
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

/** Whether it answered: GET and POST /api/experiments, GET and DELETE of one, GET .../table, and POST .../again, .../stop, .../compare and .../keep. */
export function experimentPages({ ask, json, readBody, log }: Needs) {
  return async function route(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
    const at = /^\/api\/experiments(?:\/(\d{1,9})(?:\/(table|again|stop|keep|compare))?)?$/.exec(path)
    if (!at) return false
    const method = req.method ?? 'GET', id = Number(at[1]), what = `${method} ${at[2] ?? (at[1] ? 'one' : 'all')}`
    const failed = (r: Result) => { json(res, r.status ?? 502, { ok: false, error: r.error ?? 'the helper failed', ...r.noMind }); return true }
    if (method === 'GET') {
      const c: ExperimentCommand | null = what === 'GET all' ? { do: 'experiment-list' } : what === 'GET one' ? { do: 'experiment-get', id } : what === 'GET table' ? { do: 'experiment-table', id } : null
      if (!c) return false
      const r = await ask(c), x = r.experiment
      if (!r.ok || !x) return failed(r)
      if (x.table === undefined) json(res, 200, x.one ?? x.task ?? { runs: x.runs, form: x.form })
      else {
        res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox", 'content-disposition': `attachment; filename="experiment-${id}.csv"` })
        res.end(x.table)
      }
      return true
    }
    if (!['POST all', 'DELETE one', 'POST again', 'POST stop', 'POST keep', 'POST compare'].includes(what)) return false
    if (req.headers.origin === undefined) { json(res, 403, { ok: false, error: 'cross-origin request refused' }); return true }
    let b: Record<string, unknown> = {}
    if (what !== 'DELETE one' && what !== 'POST stop') try { b = obj(await readBody(req)) } catch (err) { json(res, 400, { ok: false, error: (err as Error).message }); return true }
    const c: ExperimentCommand = what === 'POST all' ? { do: 'experiment-new', set: b.set, times: b.times, start: b.start, wait: b.wait, leaveOut: b.leaveOut } : what === 'POST again' ? { do: 'experiment-again', id, times: b.times, check: b.check, start: b.start, wait: b.wait }
      : what === 'POST keep' ? { do: 'experiment-keep', id, village: b.village ?? b.side, n: b.n, name: b.name } : what === 'POST compare' ? { do: 'experiment-compare', id, judge: b.judge } : { do: what === 'POST stop' ? 'experiment-stop' : 'experiment-remove', id }
    const r = await ask(c), x = r.experiment
    // asking what it would cost changes nothing
    if (!('start' in c) || c.start === true) log({ do: c.do, ok: r.ok, ...(x?.ids ? { runs: x.ids } : at[1] ? { runs: [id] } : {}), ...(x?.creature !== undefined ? { creature: x.creature } : {}), ...(r.error ? { error: r.error } : {}) })
    if (!r.ok) return failed(r)
    json(res, 200, { ok: true, ...(x?.ids ? { ids: x.ids } : {}), ...(x?.creature !== undefined ? { creature: x.creature } : {}), ...(r.estimate ? { estimate: r.estimate } : {}), ...(x?.plan ? { plan: x.plan, fair: x.fair } : {}), ...(x?.leftOut ? { leftOut: x.leftOut } : {}) })
    return true
  }
}
