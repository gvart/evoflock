// The shapes of who-answers.js, for the home, which decides by the same rule as the page shows.
type Id = number | string
/** Words in the room: who said them (null: the person), and whom they were for (null: everyone, or the person). */
export type Before = { creature: Id | null; to: Id[] | null; at: number }
export const GOES_ON: number
export function whoAnswers<T extends Id>(o: { text: string; members: { id: T; name: string | null }[]; lead: T | null; last?: Before | null; answers?: Before | null; poll?: boolean; off?: Id[]; now: number }): { ids: T[]; why: 'all' | 'answers' | 'named' | 'goes on' | 'lead' | 'for' }
