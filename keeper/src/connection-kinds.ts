/** What a connection can be: its icon, the guide a creature reads first, the form a person fills in, and how the relay uses
 *  it for a creature. Shared by the helper, which saves them, and the relay, which has only these files. */
export type FieldType = 'text' | 'web' | 'email' | 'secret' | 'key' | 'money' | 'number' | 'yesno' | 'choice'
export type Field = { id: string; name: string; type: FieldType; needed: boolean; hint?: string; /** what the form begins with */ start?: string; /** of a choice */ options?: string[] }
/** Where its calls go, and how the secret gets into them: in the authorization header, as user and password, in a header
 *  of its own, or in the path. The address is the field `address`, unless it is always the same one. */
export type Use = { how: 'bearer' | 'basic' | 'header' | 'path'; secret: string; user?: string; header?: string; address?: string; base?: string }
export type Kind = {
  id: string; name: string; icon: string; about: string; group: 'accounts' | 'make' | 'tools' | 'own'
  fields: Field[]; guide: string
  /** null: it can be kept here, but nothing can use it for a creature yet */
  use: Use | null
  /** a page that only answers whoever the secret lets in */
  test?: string
}
export type Value = string | number | boolean
export type Values = Record<string, Value>
/** `look`: only read. `ask`: whatever does more waits for a person's yes. `alone`: change things without asking. */
export type May = 'look' | 'ask' | 'alone'

export const isSecret = (f: Pick<Field, 'type'>) => f.type === 'secret' || f.type === 'key'

const text = (id: string, name: string, more: Partial<Field> = {}): Field => ({ id, name, type: 'text', needed: true, ...more })
const web = (start?: string, name = 'Address', more: Partial<Field> = {}): Field => ({ id: 'address', name, type: 'web', needed: true, ...(start ? { start } : {}), ...more })
const secret = (name: string, hint?: string, more: Partial<Field> = {}): Field => ({ id: 'secret', name, type: 'secret', needed: true, ...(hint ? { hint } : {}), ...more })
const user = text('user', 'User name')
const guide = (what: string, how: string[], good: string[]) => `# What it is\n${what}\n\n# How to use it\n${how.map((x) => `- ${x}`).join('\n')}\n\n# Good to know\n${good.map((x) => `- ${x}`).join('\n')}\n`
const bearer = (more: Partial<Use> = {}): Use => ({ how: 'bearer', secret: 'secret', address: 'address', ...more })
const SEEN = 'What you do there can be seen by other people.'
const NOT_YET = 'It is only kept here for now: there is no way yet to use it without its password.'
const later = (what: string) => guide(what, [NOT_YET], [SEEN])

export const KINDS: readonly Kind[] = [
  { id: 'mail', name: 'E-mail', icon: 'mail', about: 'Read and send mail', group: 'accounts', use: null, guide: later('A mailbox.'),
    fields: [{ id: 'email', name: 'Address', type: 'email', needed: true }, secret('Password', 'An app password, not the one of the account.'), text('server', 'Mail server')] },
  { id: 'github', name: 'GitHub', icon: 'github', about: 'Keep and share projects', group: 'accounts', use: bearer(), test: '/user',
    fields: [web('https://github.com'), user, secret('Key', 'An access token. GitHub takes no password here.')],
    guide: guide('An account on GitHub, where projects are kept and shared.', ['Its calls are those of the GitHub REST API, such as GET /user/repos.', 'To put a file into a project, use PUT /repos/{user}/{project}/contents/{path}, with the content in base64.'], ['git itself cannot use this connection, only these calls can.', SEEN]) },
  { id: 'mastodon', name: 'Mastodon', icon: 'mastodon', about: 'Post and answer', group: 'accounts', use: bearer(), test: '/api/v1/accounts/verify_credentials',
    fields: [web(undefined, 'Server'), user, secret('Access key', 'From Settings, Development, on your server. It is not the password.')],
    guide: guide('An account on a Mastodon server.', ['GET /api/v1/timelines/home shows what is new.', 'POST /api/v1/statuses with {"status": "..."} posts something.'], [SEEN]) },
  { id: 'bluesky', name: 'Bluesky', icon: 'bluesky', about: 'Post and answer', group: 'accounts', use: null, guide: later('An account on Bluesky.'), fields: [user, secret('Password', 'An app password.')] },
  { id: 'telegram', name: 'Telegram', icon: 'telegram', about: 'Write to people', group: 'accounts', use: { how: 'path', secret: 'secret', base: 'https://api.telegram.org' }, test: '/getMe',
    fields: [text('user', 'Bot name'), secret('Bot key', 'BotFather gives it to you.')],
    guide: guide('A bot on Telegram.', ['GET /getUpdates shows what people wrote to it.', 'POST /sendMessage with {"chat_id": ..., "text": "..."} answers.'], ['It can only write to people who wrote to it first.']) },
  { id: 'reddit', name: 'Reddit', icon: 'reddit', about: 'Read, post, answer', group: 'accounts', use: null, guide: later('An account on Reddit.'), fields: [user, secret('Password')] },
  { id: 'youtube', name: 'YouTube', icon: 'youtube', about: 'Watch and upload', group: 'accounts', use: null, guide: later('An account on YouTube.'), fields: [{ id: 'email', name: 'E-mail', type: 'email', needed: true }, secret('Password')] },
  { id: 'instagram', name: 'Instagram', icon: 'instagram', about: 'Show pictures', group: 'accounts', use: null, guide: later('An account on Instagram.'), fields: [user, secret('Password')] },
  { id: 'replicate', name: 'Replicate', icon: 'replicate', about: 'Films and pictures', group: 'make', use: bearer(), test: '/v1/account',
    fields: [web('https://api.replicate.com'), secret('API key', 'Set a limit for its money at Replicate too: here it is only counted by what you say one use costs.')],
    guide: guide('A service that runs models for pictures, films and sounds.', ['POST /v1/models/{owner}/{name}/predictions with {"input": {...}} starts one.', 'GET /v1/predictions/{id} says when it is ready, and where it is.'], ['Every run costs money.', 'Save what you made: it is gone there after a while.']) },
  { id: 'suno', name: 'Suno', icon: 'suno', about: 'Songs', group: 'make', use: null, guide: later('A service that makes songs.'), fields: [secret('API key')] },
  { id: 'elevenlabs', name: 'ElevenLabs', icon: 'elevenlabs', about: 'Voices and sounds', group: 'make', use: { how: 'header', header: 'xi-api-key', secret: 'secret', base: 'https://api.elevenlabs.io' }, test: '/v1/user',
    fields: [secret('API key', 'Set a limit for it at ElevenLabs too: here it is only counted by what you say one use costs.'), text('voice', 'Voice', { needed: false })],
    guide: guide('A service that speaks a text aloud.', ['GET /v1/voices shows the voices.', 'POST /v1/text-to-speech/{voice} with {"text": "..."} answers with a sound: give save_as.'], ['Every text costs a part of what the account may use.']) },
  { id: 'huggingface', name: 'Hugging Face', icon: 'huggingface', about: 'Many small models', group: 'make', use: bearer({ address: undefined, base: 'https://huggingface.co' }), test: '/api/whoami-v2',
    fields: [secret('API key')],
    guide: guide('A place where people share models and data.', ['GET /api/models?search=... finds models.'], ['Calls go to the site itself. To run a model there, a connection of its own is needed.']) },
  { id: 'mcp', name: 'Tool server (MCP)', icon: 'modelcontextprotocol', about: 'Any tools it offers', group: 'tools', use: bearer(),
    fields: [web(), secret('Key', undefined, { needed: false })],
    guide: guide('A server that offers tools.', ['Every call is a POST to its own address: leave path empty.', 'The body is JSON-RPC: {"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}} shows its tools, tools/call uses one.', 'Older servers want an "initialize" call first, and then its Mcp-Session-Id header in each call.'], ['It answers in JSON, or in lines that begin with "data:".']) },
  { id: 'homeassistant', name: 'Home Assistant', icon: 'homeassistant', about: 'Lights, heating, sensors', group: 'tools', use: bearer(), test: '/api/',
    fields: [web(), secret('Key', 'A long-lived access token, from your profile there.')],
    guide: guide('The lights, heating and sensors of a house.', ['GET /api/states shows everything it knows.', 'POST /api/services/light/turn_on with {"entity_id": "light...."} switches a light.'], ['People live there.']) },
  { id: 'key', name: 'Private key', icon: 'key', about: 'Open another computer', group: 'tools', use: null, guide: later('A key that opens another computer.'),
    fields: [text('computer', 'Computer'), user, { id: 'secret', name: 'Private key', type: 'key', needed: true }] },
  { id: 'website', name: 'Website', icon: 'web', about: 'Change your own site', group: 'tools', use: { how: 'basic', secret: 'secret', user: 'user', address: 'address' }, test: '',
    fields: [web(), user, secret('Password')], guide: guide('A website that asks for a name and a password.', ['Every path begins at its address.'], ['It works where the browser itself asks for the password, not with a form on the page.', SEEN]) },
  { id: 'spotify', name: 'Spotify', icon: 'spotify', about: 'Play music', group: 'tools', use: null, guide: later('An account on Spotify.'), fields: [user, secret('Password')] },
  { id: 'notion', name: 'Notion', icon: 'notion', about: 'Read and write notes', group: 'tools', use: bearer({ address: undefined, base: 'https://api.notion.com' }), test: '/v1/users/me',
    fields: [secret('Key', 'Of an integration. Share the pages it may use with it there.')],
    guide: guide('A place for notes and tables.', ['POST /v1/search with {"query": "..."} finds pages.', 'GET /v1/blocks/{page}/children reads one.'], ['You only find what was shared with this connection.']) },
]
export const kindOf = (id: unknown): Kind | undefined => KINDS.find((k) => k.id === id)

/** Headers a service wants in every call. A creature may name another value. */
export const HEADERS: Record<string, Record<string, string>> = { notion: { 'notion-version': '2026-03-11' } }

/** Where its calls begin: no call goes anywhere else. */
export function baseOf(kind: string, use: Use, values: Values): string {
  const at = use.base ?? String(values[use.address ?? 'address'] ?? '')
  if (kind === 'github') { const u = new URL(at); return u.hostname === 'github.com' || u.hostname === 'www.github.com' ? 'https://api.github.com' : `${at.replace(/\/+$/, '')}/api/v3` }
  if (use.how === 'path') return `${at}/bot${values[use.secret]}`
  return at
}

/** Where its calls go, in words that hold no secret. */
export const shownBase = (kind: string, use: Use, values: Values): string => (use.how === 'path' ? use.base! : baseOf(kind, use, values))

const TELEGRAM = /^\/(getMe|getUpdates|getChat|getChatMember|getChatMemberCount|getChatAdministrators|getFile|getMyCommands|getWebhookInfo)$/i
const NOTION = /^\/v1\/(search|(databases|data_sources)\/[0-9a-f-]{32,36}\/query)$/i
const MCP = /^(initialize|ping|server\/discover|notifications\/initialized|(tools|resources|prompts|resources\/templates)\/list|resources\/read|prompts\/get)$/
/** Whether a call only reads. `path` is without what follows a "?". For most services GET is what only reads; where it is
 *  not so, what reads is named here. */
export function onlyLooks(kind: string, method: string, path: string, rpc: unknown): boolean {
  if (kind === 'telegram') return (method === 'GET' || method === 'POST') && TELEGRAM.test(path)
  if (kind === 'mcp') return method === 'POST' && typeof rpc === 'string' && MCP.test(rpc)
  if (kind === 'notion' && (method === 'POST' || method === 'PATCH') && NOTION.test(path)) return true
  return method === 'GET' || method === 'HEAD'
}
