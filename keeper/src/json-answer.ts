import type { ServerResponse } from 'node:http'
import { gzipSync } from 'node:zlib'

/** An answer shorter than this is sent as it is. */
const PACK_FROM = 4096

/** An answer of the app's page. Lists are asked for every few seconds and repeat themselves: packed they are a tenth of it, and the
 *  quickest way of packing costs next to nothing. Only for who can unpack it. */
export function jsonAnswer(res: ServerResponse, status: number, body: unknown): void {
  const head = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', vary: 'accept-encoding' }, text = JSON.stringify(body)
  if (text === undefined || text.length < PACK_FROM || !/\bgzip\b/.test(String(res.req?.headers['accept-encoding'] ?? ''))) { res.writeHead(status, head); res.end(text); return }
  res.writeHead(status, { ...head, 'content-encoding': 'gzip' })
  res.end(gzipSync(text, { level: 1 }))
}
