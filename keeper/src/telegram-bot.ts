/** The few calls to Telegram that are needed (https://core.telegram.org/bots/api). It is always this side that calls, so no
 *  port is open to the outside. The key of a bot is part of each address: no error says an address. */

/** What went wrong, in words that can be shown. status 0: Telegram could not be reached. */
export class BotError extends Error {
  readonly status: number
  /** how long Telegram wants to be left alone */
  readonly waitMs: number
  constructor(message: string, status: number, waitMs = 0) { super(message); this.status = status; this.waitMs = waitMs }
}
export type BotUser = { id: number; is_bot?: boolean; first_name?: string; last_name?: string; username?: string }
export type BotMessage = { message_id: number; from?: BotUser; chat: { id: number; type: string }; text?: string; reply_to_message?: { message_id: number } }
export type BotUpdate = { update_id: number; message?: BotMessage; callback_query?: { id: string; from: BotUser; data?: string; message?: BotMessage } }
export type Button = { text: string; /** at most 64 bytes */ callback_data: string }
export type Say = { text: string; buttons?: Button[][]; /** opens the field for a reply to this message */ force?: boolean; /** it comes without a sound */ quiet?: boolean }

export const KEY = /^\d{5,15}:[A-Za-z0-9_-]{30,60}$/
/** Telegram takes 4096; the rest is for what is added after an answer. */
export const MAX_SAY = 3800
const CALL_MS = 20_000
export const API = 'https://api.telegram.org'

/** Cut to at most n characters, and never in the middle of one. */
export const cut = (s: string, n: number): string => (s.length <= n ? s : `${s.slice(0, n - 1).replace(/[\uD800-\uDBFF]$/, '')}…`)

export class Bot {
  private readonly at: string
  constructor(key: string, api: string = API) { this.at = `${api}/bot${key}/` }

  private async call<T>(method: string, body: Record<string, unknown>, ms = CALL_MS, signal?: AbortSignal): Promise<T> {
    let status = 0, v = null as { ok?: boolean; result?: T; error_code?: number; parameters?: { retry_after?: number } } | null
    try {
      const limit = AbortSignal.timeout(ms)
      const r = await fetch(this.at + method, { method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: signal ? AbortSignal.any([limit, signal]) : limit })
      status = r.status
      v = await r.json() as typeof v
    } catch { if (!status) throw new BotError('Telegram can’t be reached', 0) }
    if (v?.ok) return v.result as T
    const code = v?.error_code ?? status
    if (code === 429) throw new BotError('Telegram asks for a pause', 429, Math.min(3600, Math.max(1, v?.parameters?.retry_after ?? 5)) * 1000)
    throw new BotError(code === 401 || code === 404 ? 'Telegram does not know this key' : code === 403 ? 'you have blocked the bot in Telegram' : code === 409 ? 'another program uses this bot' : `Telegram refused it (${code})`, code)
  }

  me(): Promise<BotUser> { return this.call('getMe', {}) }
  /** So that what is written to it is asked for from here, whatever it was set up for before. */
  async begin(): Promise<void> {
    await this.call('deleteWebhook', {})
    await this.call('setMyCommands', { commands: [{ command: 'needs', description: 'What needs you now' }, { command: 'jobs', description: 'The jobs that are open' }, { command: 'help', description: 'What you can do here' }] })
  }
  /** Waits up to `seconds` for something new. `offset`: all before it is done with. */
  updates(offset: number, seconds: number, signal: AbortSignal): Promise<BotUpdate[]> {
    return this.call('getUpdates', { offset, timeout: seconds, limit: 50, allowed_updates: ['message', 'callback_query'] }, (seconds + 15) * 1000, signal)
  }
  private static keys(s: Say) { return s.buttons?.length ? { reply_markup: { inline_keyboard: s.buttons } } : s.force ? { reply_markup: { force_reply: true } } : {} }
  /** Plain text, and nothing in it is looked up: a link a creature wrote would else be opened by Telegram. */
  async say(chat: number, s: Say): Promise<number> {
    return (await this.call<BotMessage>('sendMessage', { chat_id: chat, text: cut(s.text, MAX_SAY + 200), link_preview_options: { is_disabled: true }, ...(s.quiet ? { disable_notification: true } : {}), ...Bot.keys(s) })).message_id
  }
  async edit(chat: number, message: number, s: Say): Promise<void> {
    await this.call('editMessageText', { chat_id: chat, message_id: message, text: cut(s.text, MAX_SAY + 200), link_preview_options: { is_disabled: true }, ...Bot.keys(s) })
  }
  /** Leaves the words and takes the buttons away. */
  async bare(chat: number, message: number): Promise<void> { await this.call('editMessageReplyMarkup', { chat_id: chat, message_id: message }) }
  /** The button stops turning. */
  async heard(query: string): Promise<void> { await this.call('answerCallbackQuery', { callback_query_id: query }) }
}
