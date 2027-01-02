// The creatures of the demo house speak: nobody's engine runs there, so a page test puts their words, faces and posts in
// itself, the way their engines would.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Board } from '../../src/board.ts'
import { Chat } from '../../src/chat.ts'
import { peopleHere } from '../../src/chat-serve.ts'
import type { Demo } from './demo.ts'

const NAMES = ['', 'Alba', 'Moss', 'Pip']
export type Voices = ReturnType<typeof voices>
export function voices(house: Demo, clock: () => number = Date.now) {
  const root = join(house.dataOf(2), '..', '..', '..'), keeperData = join(root, 'keeper')
  const roots = { keeperData, creaturesDir: join(root, 'creatures'), envDir: join(root, 'etc'), livesDir: join(root, 'lives') }
  const people = peopleHere(roots, house.dataOf(1), true, clock)
  const inChat = <T>(fn: (c: Chat) => T): T => { const c = new Chat(join(keeperData, 'board', 'chat.db'), clock, people); try { return fn(c) } finally { c.close() } }
  const me = (id: number) => ({ creature: id, life: people.life(id)!.id })
  /** The number its own feed has for a message, or for a room. */
  const own = (c: Chat, id: number, word: number) => (c.db.prepare("SELECT n FROM feed WHERE creature = ? AND word_id = ? AND kind = 'said'").get(id, word) as { n: number }).n
  const room = (c: Chat, id: number, r: number) => (c.db.prepare('SELECT n FROM members WHERE creature = ? AND room_id = ? AND left_at IS NULL').get(id, r) as { n: number }).n
  return {
    /** Says something in a room; gives the message's number on the page. */
    say: (id: number, r: number, text: string, answers?: number): number => inChat((c) => { c.sayAs(me(id), { room: room(c, id, r), text, ...(answers === undefined ? {} : { answers: own(c, id, answers) }) }); return (c.db.prepare('SELECT max(id) AS id FROM words').get() as { id: number }).id }),
    /** Asks others of a room, or hands on to them, as `say` with `ask` does. */
    sendsFor: (id: number, r: number, text: string, ask: number[], hands = false): void => inChat((c) => { for (const x of ask) c.knows(me(x), 'calls'); c.sayAs(me(id), { room: room(c, id, r), text, ask: ask.map((x) => NAMES[x]), ...(hands ? { hands } : {}) }) }),
    /** Reminds another of something, as team_do does: the two get a talk of their own if they have none. */
    remind: (id: number, other: number, text: string): void => inChat((c) => c.remindAs(me(id), other, text)),
    /** The person opens a room. */
    open: (name: string, ids: number[]): void => { inChat((c) => c.openRoom(name, ids)) },
    /** Asks its person something, with answers to choose from; its brain keeps it as its engine would. */
    question: (id: number, text: string, choices: { text: string; name?: string; data?: Buffer }[] = [], brief: { about?: string; stops?: string; which?: string } | null = null, /** files that go with the question, not with an answer */ also: { name: string; data: Buffer }[] = []): void => {
      const files = inChat((c) => choices.map((x) => { if (!x.data) return null; const f = c.newFileId(); writeFileSync(c.fileAt(f), x.data); return c.keep(f, me(id), x.name!, x.data.length) }))
      const more = inChat((c) => also.map((x) => { const f = c.newFileId(); writeFileSync(c.fileAt(f), x.data); return c.keep(f, me(id), x.name, x.data.length) }))
      const db = new DatabaseSync(join(house.dataOf(id), 'brain.db'))
      db.prepare("INSERT INTO messages (direction, text, at, files, ask, brief) VALUES ('out', ?, ?, ?, ?, ?)").run(text, clock(), JSON.stringify([...files.filter(Boolean), ...more]), JSON.stringify(choices.map((x, i) => ({ text: x.text, file: files[i]?.id ?? null }))), brief && JSON.stringify(brief))
      db.close()
    },
    /** Asks through controls it built itself, as ask_with_controls keeps it: the page is the first file, and the question names it. */
    controls: (id: number, text: string, page: string, tall = 240, also: { name: string; data: Buffer }[] = []): void => {
      const files = inChat((c) => [{ name: 'pick.html', data: Buffer.from(page) }, ...also].map((x) => { const f = c.newFileId(); writeFileSync(c.fileAt(f), x.data); return c.keep(f, me(id), x.name, x.data.length) }))
      const db = new DatabaseSync(join(house.dataOf(id), 'brain.db'))
      db.prepare("INSERT INTO messages (direction, text, at, files, ask, brief) VALUES ('out', ?, ?, ?, '[]', ?)").run(text, clock(), JSON.stringify(files), JSON.stringify({ panel: files[0]!.id, tall }))
      db.close()
    },
    /** Shows a live view, as show_live_view keeps it: words that are no question, whose first file is the page. */
    view: (id: number, text: string, page: string, tall = 220): void => {
      const files = inChat((c) => [{ name: 'monitor.html', data: Buffer.from(page) }].map((x) => { const f = c.newFileId(); writeFileSync(c.fileAt(f), x.data); return c.keep(f, me(id), x.name, x.data.length) }))
      const db = new DatabaseSync(join(house.dataOf(id), 'brain.db'))
      db.prepare("INSERT INTO messages (direction, text, at, files, brief) VALUES ('out', ?, ?, ?, ?)").run(text, clock(), JSON.stringify(files), JSON.stringify({ view: files[0]!.id, tall }))
      db.close()
    },
    /** Feeds its live view, or takes it down, as feed_live_view does. */
    feed: (id: number, data: unknown, done = false): void => { inChat((c) => c.feedAs(me(id), { data, done })) },
    /** Proposes a look for the app, as propose_look keeps it: words with one file, name.look. */
    look: (id: number, text: string, name: string, look: unknown, /** what propose_screen adds: reads and screens */ more: object = {}): void => {
      const data = Buffer.from(JSON.stringify({ format: 'evoflock-look', v: 1, name, ...(look === undefined ? {} : { look }), ...more }))
      const files = inChat((c) => { const f = c.newFileId(); writeFileSync(c.fileAt(f), data); return [c.keep(f, me(id), `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.look`, data.length)] })
      const db = new DatabaseSync(join(house.dataOf(id), 'brain.db'))
      db.prepare("INSERT INTO messages (direction, text, at, files) VALUES ('out', ?, ?, ?)").run(text, clock(), JSON.stringify(files))
      db.close()
    },
    /** Says something in a room with files of its own. */
    send: (id: number, r: number, text: string, files: { name: string; data: string | Buffer }[]): void => inChat((c) => {
      const l = files.map((x) => { const f = c.newFileId(), data = Buffer.from(x.data as string); writeFileSync(c.fileAt(f), data); return c.keep(f, me(id), x.name, data.length).id })
      c.sayAs(me(id), { room: room(c, id, r), text, files: l })
    }),
    /** The lab shows two works of a draft that this one trains. */
    pair: (id: number, q: Parameters<Chat['askPair']>[1]): void => inChat((c) => { c.askPair(id, q) }),
    /** Asks its person several things at once, as its engine keeps them. */
    questions: (id: number, text: string, parts: { text: string; suggest?: string; choices?: string[]; many?: true; wants?: 'file'; by?: string; connect?: string }[]): void => {
      const db = new DatabaseSync(join(house.dataOf(id), 'brain.db'))
      db.prepare("INSERT INTO messages (direction, text, at, files, ask) VALUES ('out', ?, ?, '[]', ?)").run(text, clock(), JSON.stringify(parts.map((x) => ({ ...x, file: null, part: true }))))
      db.close()
    },
    /** Its engine asks for news, as one does that knows of rooms but not of words for one alone. */
    asks: (id: number): void => inChat((c) => { c.next(me(id), 0, 0) }),
    face: (id: number, word: number, face: string): void => inChat((c) => c.faceAs(me(id), own(c, id, word), face)),
    stand: (id: number, word: number, option: string): void => inChat((c) => { c.standAs(me(id), own(c, id, word), option) }),
    board: <T>(fn: (b: Board, as: (id: number) => { creatureId: number; name: string }) => T): T => { const b = new Board(join(keeperData, 'board', 'board.db'), clock); try { return fn(b, (id) => ({ creatureId: id, name: NAMES[id]! })) } finally { b.close() } },
  }
}
