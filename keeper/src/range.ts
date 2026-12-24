import type { OutgoingHttpHeaders, ServerResponse } from 'node:http'

/** Sends a file, or the one part of it that was asked for: without parts nobody can jump within a sound. */
export function sendPart(res: ServerResponse, range: string | undefined, data: Buffer, headers: OutgoingHttpHeaders): void {
  const all = { ...headers, 'accept-ranges': 'bytes' }, m = /^bytes=(\d{0,15})-(\d{0,15})$/.exec(range ?? '')
  // several parts, or no sense: the whole file is a right answer to that too
  if (!m || (m[1] === '' && m[2] === '') || (m[1] !== '' && m[2] !== '' && Number(m[2]) < Number(m[1]))) {
    res.writeHead(200, { ...all, 'content-length': String(data.length) })
    return void res.end(data)
  }
  const from = m[1] === '' ? Math.max(0, data.length - Number(m[2])) : Number(m[1]), to = m[1] === '' || m[2] === '' ? data.length - 1 : Math.min(Number(m[2]), data.length - 1)
  if (from > to) {
    res.writeHead(416, { ...all, 'content-range': `bytes */${data.length}`, 'content-length': '0' })
    return void res.end()
  }
  res.writeHead(206, { ...all, 'content-range': `bytes ${from}-${to}/${data.length}`, 'content-length': String(to - from + 1) })
  res.end(data.subarray(from, to + 1))
}
