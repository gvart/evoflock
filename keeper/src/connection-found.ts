/** What a service says of a key when it is tried, in words for the person: whose it is, what is left, and whether it may do more than agents need. */
type Obj = Record<string, any>
export type Found = { say: string; warn?: string }
const word = (v: unknown) => (typeof v === 'string' ? v.replace(/[\p{C}\u2028\u2029]+/gu, ' ').trim().slice(0, 80) : ''), as = (v: unknown) => (word(v) ? `Signed in as ${word(v)}.` : '')
const count = (v: unknown) => (Number.isFinite(v) ? Math.round(v as number).toLocaleString('en-US') : null)
const OF: Record<string, (v: Obj) => { say: string; warn?: string | false }> = {
  elevenlabs: (v) => { const s = v.subscription ?? {}, all = count(s.character_limit), left = count(Math.max(0, s.character_limit - s.character_count)); return { say: all && left ? `${left} of ${all} credits are left this month.` : '' } },
  telegram: (v) => ({ say: word(v.result?.username) ? `The bot is @${word(v.result.username)}.` : '' }),
  replicate: (v) => ({ say: as(v.username) }), mastodon: (v) => ({ say: as(v.acct) }), github: (v) => ({ say: as(v.login) }), notion: (v) => ({ say: as(v.name) }),
  huggingface: (v) => ({ say: as(v.name), warn: v.auth?.accessToken?.role === 'write' && 'This key may also change and delete what is yours there. Agents don’t need that: a key that only reads is enough.' }),
}
export function foundIn(kind: string, body: string): Found {
  let r: { say: string; warn?: string | false } = { say: '' }
  try { const v: unknown = JSON.parse(body); if (Object.hasOwn(OF, kind) && typeof v === 'object' && v) r = OF[kind]!(v as Obj) } catch { /* that it works is enough */ }
  return { say: r.say ? `It works. ${r.say}` : 'It works.', ...(r.warn ? { warn: r.warn } : {}) }
}
/** A key that is right, but may not do what trying it needs. */
export const tooLittle = (kind: string, body: string): string | null => (kind === 'elevenlabs' && /missing_permissions/.test(body) ? 'ElevenLabs knows this key, but it may not read your account. Allow that for the key there, under “User”, or keep it anyway.' : null)
