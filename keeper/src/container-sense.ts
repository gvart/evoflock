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

/** An address from a /proc/net table: IPv4 as one little-endian word, IPv6 as four. */
function addr(hex: string): { host: string; port: number } | null {
  const [h, p] = hex.split(':')
  if (!h || !p) return null
  const port = parseInt(p, 16)
  const word = (w: string) => [6, 4, 2, 0].map((i) => parseInt(w.slice(i, i + 2), 16))
  if (h.length === 8) return { host: word(h).join('.'), port }
  if (h.length !== 32) return null
  const bytes = [0, 8, 16, 24].flatMap((i) => word(h.slice(i, i + 8)))
  if (bytes.slice(0, 10).every((b) => b === 0) && bytes[10] === 255 && bytes[11] === 255) return { host: bytes.slice(12).join('.'), port }
  const groups = Array.from({ length: 8 }, (_, i) => ((bytes[2 * i]! << 8) | bytes[2 * i + 1]!).toString(16))
  const host = groups.join(':').replace(/(^|:)0(:0)+(:|$)/, '::').replace(/:{3,}/, '::')
  return { host, port }
}
const loopback = (ip: string) => /^127\./.test(ip) || ip === '::1'

/** Listening ports and open connections in a network namespace, from its /proc/<pid>/net tables, in the keys the host's
 *  sensors use (from `ss`): ports `proto local uid:N`, connections `uid host:port`. */
export function netOf(read: (name: 'tcp' | 'tcp6' | 'udp' | 'udp6') => string): { ports: string[]; conns: string[] } {
  const ports: string[] = []
  const conns: string[] = []
  for (const name of ['tcp', 'tcp6', 'udp', 'udp6'] as const) {
    for (const line of read(name).split('\n').slice(1)) {
      const f = line.trim().split(/\s+/)
      if (f.length < 8) continue
      const local = addr(f[1]!)
      const remote = addr(f[2]!)
      const st = f[3]
      const uid = f[7]
      if (!local || !remote) continue
      const v6 = name.endsWith('6') && local.host.includes(':')
      const at = `${v6 ? `[${local.host}]` : local.host}:${local.port}`
      if ((name.startsWith('tcp') && st === '0A') || (name.startsWith('udp') && st === '07' && remote.port === 0)) ports.push(`${name.slice(0, 3)} ${at} uid:${uid}`)
      else if (name.startsWith('tcp') && st === '01' && !loopback(remote.host)) conns.push(`${uid} ${remote.host}:${remote.port}`)
    }
  }
  return { ports, conns }
}
