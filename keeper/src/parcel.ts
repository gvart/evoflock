import { Invalid } from './settings.ts'

/** What comes with a message from the chat: its number for the creature, its files by their ids, what it is about, what it answers. */
export type Parcel = { n?: number; files?: { id: string; name: string; type: string; size: number }[]; about?: string; answers?: string }

export function parcel(o: Record<string, unknown>): Parcel {
  const isFile = (f: unknown) => { const v = (f ?? {}) as Record<string, unknown>; return typeof v.id === 'string' && /^[a-f0-9]{24}$/.test(v.id) && typeof v.name === 'string' && v.name.length <= 200 && typeof v.type === 'string' && v.type.length <= 60 && typeof v.size === 'number' }
  if (o.n !== undefined && !Number.isInteger(o.n)) throw new Invalid('n must be a number')
  if (o.files !== undefined && !(Array.isArray(o.files) && o.files.length <= 20 && o.files.every(isFile))) throw new Invalid('files must be files of the chat')
  for (const k of ['about', 'answers']) if (o[k] !== undefined && (typeof o[k] !== 'string' || (o[k] as string).length > 300)) throw new Invalid(`${k} must be up to 300 characters`)
  return Object.fromEntries(['n', 'files', 'about', 'answers'].filter((k) => o[k] !== undefined).map((k) => [k, o[k]]))
}
