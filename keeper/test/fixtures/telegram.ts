// A stand-in for Telegram, as far as a bot goes: it gives what was written to the bot to whoever asks, and keeps what the
// bot said as the person would see it.
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

export const BOT_KEY = '123456789:SENTINEL-abcdefghijklmnopqrstuvwxyz'
type Shown = { id: number; chat: number; text: string; buttons: { text: string; callback_data: string }[]; force: boolean }

export async function telegram() {
  const said: Shown[] = [], updates: Record<string, unknown>[] = [], calls: { method: string; body: Record<string, any> }[] = []
  /** how it answers now, by the name of the call */
  const how: Record<string, { status: number; more?: Record<string, unknown> }> = {}
  let n = 0, last = 100, waiting: (() => void) | null = null
  const s = createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const answer = (status: number, v: unknown) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)) }
    const [, key, method = ''] = /^\/bot([^/]+)\/(\w+)$/.exec(req.url ?? '') ?? [], body = JSON.parse(Buffer.concat(chunks).toString() || '{}') as Record<string, any>
    if (key !== BOT_KEY) return answer(401, { ok: false, error_code: 401, description: 'Unauthorized' })
    calls.push({ method, body })
    if (how[method]) return answer(how[method].status, { ok: false, error_code: how[method].status, description: `no, not at ${req.url}`, ...how[method].more })
    const ok = (result: unknown) => answer(200, { ok: true, result }), one = said.find((m) => m.id === body.message_id && m.chat === body.chat_id)
    const keys = () => (body.reply_markup?.inline_keyboard ?? []).flat()
    for (const b of keys()) if (Buffer.byteLength(b.callback_data) > 64 || !b.text) return answer(400, { ok: false, error_code: 400, description: 'BUTTON_DATA_INVALID' })
    if (typeof body.text === 'string' && (!body.text || body.text.length > 4096)) return answer(400, { ok: false, error_code: 400, description: 'message is too long' })
    switch (method) {
      case 'getMe': return ok({ id: 123456789, is_bot: true, first_name: 'My Evoflock', username: 'my_evoflock_bot' })
      case 'getUpdates': {
        while (updates.length && (updates[0]!.update_id as number) < body.offset) updates.shift()
        if (!updates.length) await new Promise<void>((done) => { const t = setTimeout(done, Math.min(500, body.timeout * 1000)); waiting = () => { clearTimeout(t); done() }; res.on('close', waiting) })
        return ok(updates.filter((u) => (u.update_id as number) >= body.offset))
      }
      case 'sendMessage': said.push({ id: ++last, chat: body.chat_id, text: body.text, buttons: keys(), force: body.reply_markup?.force_reply === true }); return ok({ message_id: last, chat: { id: body.chat_id, type: 'private' }, text: body.text })
      case 'editMessageText': if (!one) return answer(400, { ok: false, error_code: 400 }); one.text = body.text; one.buttons = keys(); return ok(true)
      case 'editMessageReplyMarkup': if (!one) return answer(400, { ok: false, error_code: 400 }); one.buttons = keys(); return ok(true)
      default: return ok(true)
    }
  })
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
  const push = (u: Record<string, unknown>) => { updates.push({ update_id: ++n, ...u }); waiting?.() }
  const user = (id: number) => ({ id, is_bot: false, first_name: id === 7 ? 'Vera' : 'Mallory', username: id === 7 ? 'vera' : 'mallory' })
  return {
    api: `http://127.0.0.1:${(s.address() as AddressInfo).port}`, said, calls, how,
    /** Somebody writes to the bot; 7 is the owner. `to`: as a reply to that message. */
    write(text: string | undefined, o: { from?: number; to?: number; group?: boolean } = {}) {
      const from = o.from ?? 7
      push({ message: { message_id: ++last, from: user(from), chat: o.group ? { id: -5, type: 'group' } : { id: from, type: 'private' }, ...(text === undefined ? {} : { text }), ...(o.to ? { reply_to_message: { message_id: o.to } } : {}) } })
    },
    /** Somebody presses a button; by its words, or with any data. */
    press(m: Shown, words: string, o: { from?: number; data?: string } = {}) {
      const b = m.buttons.find((x) => x.text === words), from = o.from ?? 7
      if (!b && !o.data) throw new Error(`no button ${words}, only ${m.buttons.map((x) => x.text).join(', ')}`)
      push({ callback_query: { id: String(++n), from: user(from), data: o.data ?? b!.callback_data, message: { message_id: m.id, chat: { id: m.chat, type: 'private' }, text: m.text } } })
    },
    /** The newest message with these words, once it is there. */
    async sees(words: string | RegExp, ms = 5000): Promise<Shown> {
      for (const until = Date.now() + ms; ;) {
        const m = said.findLast((x) => (typeof words === 'string' ? x.text.includes(words) : words.test(x.text)))
        if (m) return m
        if (Date.now() > until) throw new Error(`nobody said ${words}; only:\n${said.map((x) => x.text).join('\n---\n')}`)
        await new Promise((r) => setTimeout(r, 15))
      }
    },
    close: () => new Promise<void>((r) => { s.close(() => r()); s.closeAllConnections() }),
  }
}
