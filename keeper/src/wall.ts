import { execFileSync } from 'node:child_process'
import { renameSync, rmSync, writeFileSync } from 'node:fs'

/** The wall around those without the internet: firewall rules in a table of their own, so that neither the runtime's rules nor
 *  those for all creatures (firewall.nft) are touched. A creature is behind it by its network, whatever runs in its container,
 *  and by its account for what runs as that account on this computer itself. */
export type Behind = {
  /** the networks of those in containers, such as 10.90.4.0/24 */
  subnets: string[]
  /** accounts on this computer: of creature 1, and of the others for what is done here in their name */
  uids: number[]
  /** the ports of the board and the relay, which stay open to them */
  ports: number[]
}

/** One transaction: all of it holds, or what held before. It comes before every other rule here, and what it accepts still
 *  goes past those. */
export function wallRules(b: Behind): string {
  const none = !b.subnets.length && !b.uids.length
  const head = 'table inet creatures_limits\ndelete table inet creatures_limits\n'
  if (none) return head
  const chain = (hook: string, rules: string[]) => `  chain ${hook} {\n    type filter hook ${hook} priority -20; policy accept;\n${rules.map((r) => `    ${r}\n`).join('')}  }\n`
  const nets = b.subnets.length ? `{ ${b.subnets.join(', ')} }` : null
  return `${head}table inet creatures_limits {\n${nets ? chain('input', [`ip saddr ${nets} tcp dport { ${b.ports.join(', ')} } accept`, `ip saddr ${nets} drop`]) + chain('forward', [`ip saddr ${nets} drop`, `ip daddr ${nets} drop`]) : ''}${
    b.uids.length ? chain('output', [
      // names are asked for at a service on this computer too, which would carry anything outside
      `meta skuid { ${b.uids.join(', ')} } meta l4proto { tcp, udp } th dport { 53, 853, 5353, 5355 } drop`,
      `meta skuid { ${b.uids.join(', ')} } oifname != "lo" drop`]) : ''}}\n`
}

const NFT = '/usr/sbin/nft'
/** Puts the rules in place and keeps them in this file, from which creature 1 loads them before it starts. Throws when they
 *  do not hold; then all is as it was. */
export function raise(file: string, rules: string): void {
  const tmp = `${file}.new`
  writeFileSync(tmp, rules, { mode: 0o600 })
  try {
    execFileSync(NFT, ['-f', tmp], { stdio: ['ignore', 'ignore', 'pipe'], timeout: 10_000 })
    renameSync(tmp, file)
  } catch (err) {
    rmSync(tmp, { force: true })
    throw new Error(`the firewall did not take the rules: ${String((err as { stderr?: unknown }).stderr ?? (err as Error).message).slice(0, 300)}`)
  }
}
/** Whether this computer has a firewall that we may use. */
export function canRaise(file: string): boolean {
  const tmp = `${file}.try`
  try {
    writeFileSync(tmp, wallRules({ subnets: ['10.90.0.0/24'], uids: [65534], ports: [1] }), { mode: 0o600 })
    execFileSync(NFT, ['-c', '-f', tmp], { stdio: 'ignore', timeout: 10_000 })
    return true
  } catch { return false } finally { rmSync(tmp, { force: true }) }
}
