import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { HOUSEKEEPER } from './roles.ts'
import type { Body } from './evolve.ts'

/** The one agent that looks after the home: it is there from the first start, finds who can do a piece of work, and says when
 *  one that is here for some work is worth keeping. It learns like the others, but its life can't be ended while it is that
 *  one: it is started over, or somebody else takes its place. Kept as home.json of the house. */

export type HomeCommand = { do: 'caretaker-get' } | { do: 'caretaker-set'; creature: number } | { do: 'caretaker-later' } | { do: 'caretaker-over' }
export type HomeAnswer = { /** null: nobody does */ creature: number | null; life: number | null; /** the person was asked who should, and said later */ later: boolean }
export type HomeFile = { creature?: number; life?: number; /** the role it got with that, which goes with it */ role?: string; later?: true; /** when it last suggested to keep one */ suggested?: number }

const file = (house: string) => join(house, 'home.json')
const whole = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0
export function readHome(house: string): HomeFile {
  let v: Record<string, unknown>
  try { v = JSON.parse(readFileSync(file(house), 'utf8')) as Record<string, unknown> } catch { return {} }
  if (typeof v !== 'object' || v === null) return {}
  return { ...(whole(v.creature) && whole(v.life) ? { creature: v.creature, life: v.life, ...(typeof v.role === 'string' ? { role: v.role } : {}) } : {}), ...(v.later === true ? { later: true } : {}), ...(whole(v.suggested) ? { suggested: v.suggested } : {}) }
}
export function keepHome(house: string, h: HomeFile): void {
  const f = file(house)
  writeFileSync(`${f}.tmp`, JSON.stringify(h), { mode: 0o640 })
  renameSync(`${f}.tmp`, f)
}
export const isHome = (h: HomeFile, creature: number, life: number | null | undefined) => h.creature === creature && h.life === life

/** What it may do for the others. What costs more, stops one, or can't be taken back asks first. */
export const HOME_ROLE = {
  name: 'Looks after the home', job: 'Find who can do what I want done, help one that is stuck, and tell me when a temporary one is worth keeping.',
  tools: { ...HOUSEKEEPER.tools, pause: 'asks', energy: 'asks', room: 'asks', born: 'asks', end: 'asks' }, most: HOUSEKEEPER.most, over: { all: true },
}
/** What it is told of that in every wake, after what its role is there for. */
export const HOME_WORDS = 'You are the one your person comes to first. When they want something done: do small things yourself. For more, see with find_agents who is there and propose_team: those who live here first, then one from evoflock.com, and for work that nobody here is made for someone new who is here only for it (from: new). Open a project, a talk or a whiteboard only once they said yes to who does it. When one that was here only for some work did it well and the same work will come again, say so with suggest_keep: at most once a week, and once for each. Your person may ask you to keep or train one at any time. If the model you think with is too small for what they want, say so plainly, say what you can do now, and that they can connect a stronger one under App settings, Models. Never say that something was done or that somebody was started when you do not see it.'
export const HOME_FIRST = 'You are the first one here, and you look after this home for your person. The app has greeted them in your name and asked what they want to get done. Read what they wrote to you and begin with that; if nothing is there yet, wait for them and do not write first. Learn how they like things done, and remember it.'
/** How it looks on its first day: like every other it changes with what it does. */
export const HOME_LOOK: { colours: string[]; body: Body } = { colours: ['#F7D35E'], body: { sign: 'friend', shape: 'friend2', second: null, glow: null } }
