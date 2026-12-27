/** Work on a long log that nobody waits for: one piece at a time, with room between two for whoever asks something. */
export function calm(ms: number) {
  const todo = new Map<object, () => void>()
  // one timer, whatever is asked for while it runs or while a piece of work does
  let timer: NodeJS.Timeout | null = null
  const plan = () => { if (!timer && todo.size) timer = setTimeout(next, ms).unref() }
  const next = () => {
    timer = null
    for (const [key, work] of todo) {
      todo.delete(key)
      try { work() } catch (err) { console.error('web: a look at the log', err) }
      break
    }
    plan()
  }
  /** `key`: the same work asked for twice is done once. */
  return (key: object, work: () => void): void => { todo.set(key, work); plan() }
}
