export type Now = () => number
export const systemNow: Now = () => Date.now()

/** UTC timestamp for file and branch names: yyyy-mm-ddTHH-MM-SS. */
export const utcStamp = (ms: number): string => new Date(ms).toISOString().slice(0, 19).replace(/:/g, '-')

/** So long a request may take to arrive whole at a server here: a film of 1 GB over a slow line. Node gives up after five minutes. */
export const SEND_MS = 30 * 60_000
