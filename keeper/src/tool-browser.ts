import { hub } from './doors.ts'
import type { Values } from './connection-kinds.ts'
import type { At, Input, Tool } from './tool-kit.ts'

/** The tools of the browser window that a person gave their creatures on their own computer. They are only named here: the
 *  Evoflock app on that computer does them, in a window that knows none of the person's logins, and it decides itself what
 *  is loaded. */
const PAGE: Input = { type: 'string', description: 'the address of the page you mean, as it was shown to you as "page"', maxLength: 2000 }
const NAMED: Input = { type: 'string', description: 'its name, as it was shown to you as "named"', maxLength: 200 }
const tool = (name: string, about: string, looks: boolean, input: Record<string, Input>, needs: string[], does?: Tool['does']): Tool => ({
  name, about, looks, input, needs, ...(does ? { does } : {}),
  run: (a, at) => hub.ask(at.values.secret, name, a, !looks, at.signal),
  shows: async (_a, at) => ({ window: browserPlace(at.values), ...(looks ? {} : { field: null, button: null }) }),
})
export const BROWSER: Tool[] = [
  tool('open_page', 'Opens a page of the web in the window and shows its text, its links, and the fields and buttons it has, each with a number.', true, { url: { type: 'string', description: 'the address, such as https://docs.blender.org/manual/', maxLength: 2000 } }, ['url']),
  tool('read_more', 'Reads on in the page that is open, where its text was too long for one answer. Without from, it shows the page as it is now.', true, { from: { type: 'integer', description: 'where to go on, as more_from said', minimum: 0, maximum: 2_000_000 } }, []),
  tool('follow_link', 'Opens a link of the page that is open, by its number.', true, { number: { type: 'integer', description: 'the number of the link', minimum: 1, maximum: 1000 } }, ['number']),
  tool('back', 'Goes back to the page before.', true, {}, []),
  tool('picture', 'A picture of the window as it looks now. Give save_as to keep it.', true, {}, []),
  tool('type', 'Types a text into a field of the page that is open. With enter, the form is sent off too.', false, { page: PAGE, field: { type: 'integer', description: 'the number of the field', minimum: 1, maximum: 1000 }, named: NAMED, text: { type: 'string', description: 'what stands in the field afterwards; for a list of choices, the choice', maxLength: 5000 }, enter: { type: 'boolean', description: 'true to press Enter after it, which sends off a search or a form' } }, ['page', 'field', 'named', 'text'], 'sends'),
  tool('press', 'Presses a button of the page that is open.', false, { page: PAGE, button: { type: 'integer', description: 'the number of the button', minimum: 1, maximum: 1000 }, named: NAMED }, ['page', 'button', 'named'], 'sends'),
]
export const browserPlace = (v: Values): string => `A browser window on ${String(v.on ?? 'a computer')}`
export async function tryBrowser(at: At): Promise<string> {
  // nothing is loaded for it: the app only says that it is there
  try { await hub.ask(at.values.secret, 'read_more', {}, false, at.signal) } catch (err) { if (!/no page is open/.test((err as Error).message)) throw err }
  return 'It works. The app on that computer answers.'
}
