export type Now = () => number
export const systemNow: Now = () => Date.now()

/** UTC timestamp for file and branch names: yyyy-mm-ddTHH-MM-SS. */
export const utcStamp = (ms: number): string => new Date(ms).toISOString().slice(0, 19).replace(/:/g, '-')
