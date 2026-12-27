// Its person's words come first: what holds them back, for them to see, and how soon they are tried again.
const MIN = 60_000;

/** state: this engine wakes for its person's words at any hour. The page looks for it: an older one lets them wait in its hours for sleep. */
export const ANSWERS_KEY = "answersAlways";
/** state: why its person's words have to wait, as { why, until }; empty for nothing. */
export const HOLDS_KEY = "holds";
/** state: how many wakes in a row came to nothing, as its model gave no answer. */
export const STUMBLES_KEY = "stumbles";

/** usage: its plan is used up. busy: its model did not answer, and is asked again. signin: its model turned it away.
 *  model: it has none it can use. minutes, money: what it was given for the day is used up. */
export type Hold = "usage" | "busy" | "signin" | "model" | "minutes" | "money";

const TRIES = [1, 2, 4, 8, 15].map((m) => m * MIN);
/** When its person's words may start a wake again, after `stumbles` in a row that came to nothing; the last ended at `endedAt`. */
export const retryAfter = (endedAt: number, stumbles: number): number => (stumbles > 0 ? endedAt + TRIES[Math.min(stumbles, TRIES.length) - 1]! : 0);

/** Told in a wake that is only there to answer. */
export const briefLine = (night: boolean): string =>
  `You were woken only because your person wrote to you${night ? ", in your hours for sleep" : ", although your energy for now is used up"}. This wake is short: answer them first, do what is quick, and rest. For anything longer, tell them that you will do it when you are up again, and keep it as a goal.`;
