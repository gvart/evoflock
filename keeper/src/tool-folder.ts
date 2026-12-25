import { hub } from './doors.ts'
import type { Values } from './connection-kinds.ts'
import type { At, Input, Tool } from './tool-kit.ts'

/** The tools of a folder on a person's own computer. They are only named here: the Evoflock app on that computer does them,
 *  and checks every path and every size itself. */
const PATH: Input = { type: 'string', description: 'a path below the folder, with / between its parts, such as notes/plan.md', maxLength: 1000 }
const tool = (name: string, about: string, looks: boolean, input: Record<string, Input>, needs: string[], does?: Tool['does']): Tool => ({
  name, about, looks, input, needs, ...(does ? { does } : {}),
  run: (a, at) => hub.ask(at.values.secret, name, a, !looks, at.signal),
  shows: async (_a, at) => ({ folder: folderPlace(at.values) }),
})
export const FOLDER: Tool[] = [
  tool('list_folder', 'Shows what is in the folder, or in one below it: names, sizes and when each was changed.', true, { path: { ...PATH, description: 'a folder below it; leave it out for the top' } }, []),
  tool('read_file', 'Reads a file as text. A long one comes in parts: give from_line for the next part.', true, { path: PATH, from_line: { type: 'integer', description: 'the first line to read, counted from 1', minimum: 1, maximum: 10_000_000 } }, ['path']),
  tool('get_file', 'Gets a file as it is, up to 1 MB, such as a picture. Give save_as to keep it.', true, { path: PATH }, ['path']),
  tool('find_files', 'Finds files by a part of their name, by words in them, or both.', true, { name: { type: 'string', description: 'a part of the name', maxLength: 200 }, text: { type: 'string', description: 'words that stand in the file', maxLength: 200 }, path: { ...PATH, description: 'look only below this folder' } }, []),
  tool('write_file', 'Writes a text file. Over a file that is there only with replace: what was there goes to the bin of that computer.', false, { path: PATH, text: { type: 'string', description: 'all of what the file holds afterwards', maxLength: 1_000_000 }, replace: { type: 'boolean', description: 'true to write over a file that is there' } }, ['path', 'text']),
  tool('make_folder', 'Makes a folder.', false, { path: PATH }, ['path']),
  tool('move', 'Moves or renames a file or a folder, within this folder.', false, { from: PATH, to: PATH }, ['from', 'to']),
  tool('delete', 'Puts a file or a folder into the bin of that computer.', false, { path: PATH }, ['path'], 'deletes'),
]
/** Where it leads, in words: the full path stays on that computer. */
export const folderPlace = (v: Values): string => `${String(v.where ?? 'A folder')} on ${String(v.on ?? 'a computer')}`
export async function tryFolder(at: At): Promise<string> {
  const r = JSON.parse((await hub.ask(at.values.secret, 'list_folder', {}, false, at.signal)).body.toString('utf8')) as { entries?: unknown[] }
  const n = Array.isArray(r.entries) ? r.entries.length : 0
  return `It works. ${n === 0 ? 'The folder is empty.' : n === 1 ? 'One thing is in it.' : `${n} things are in it.`}`
}
