import type { Proc } from './proc.ts'

/** A container runtime's scope: the container's own, or its monitor's (conmon). */
export const CONTAINER_UNIT = /^(libpod|docker)-(conmon-)?[0-9a-f]{12,}\.scope$/

/** The processes of one container creature, told apart by its container's cgroup scope, never by name or argv.
 *  They are named creature.service, as creature 1's are; its init is the runtime's and left out, and its engine
 *  is the init's first child. Anything else the creature leaves running is reparented to the init, and stays its own. */
export function ownProcs(procs: Proc[], containerId: string): { procs: Proc[]; enginePid: number | null } {
  if (!/^[0-9a-f]{12,}$/.test(containerId)) return { procs: [], enginePid: null }
  const scopes = new Set([`libpod-${containerId}.scope`, `docker-${containerId}.scope`])
  const mine = procs.filter((p) => p.unit !== null && scopes.has(p.unit))
  const pids = new Set(mine.map((p) => p.pid))
  const first = (xs: Proc[]) => xs.reduce<Proc | null>((a, b) => (a === null || b.startedAt < a.startedAt || (b.startedAt === a.startedAt && b.pid < a.pid) ? b : a), null)
  const init = first(mine.filter((p) => !pids.has(p.ppid)))
  const engine = init ? first(mine.filter((p) => p.ppid === init.pid)) : null
  return { procs: mine.filter((p) => p !== init).map((p) => ({ ...p, unit: 'creature.service' })), enginePid: engine?.pid ?? null }
}
